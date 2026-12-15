import { db, prepaidSchedules, journalEntries, journalLines } from "@/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { postEntry } from "./posting";
import { currentOrgId } from "./org";

/**
 * Prepaid expense schedules. A schedule holds a cost paid up front in a
 * current-asset account (e.g. 1320 Prepaid Expenses & Deposits) and moves it
 * to an expense account one month at a time:
 *   DR expense · CR prepaid, dated the 1st of each month covered.
 * The daily cron calls runPrepaidAmortization, so the accountant records the
 * payment once and never posts the monthly journal by hand. Each month is
 * posted at most once (net of reversals), and the shares always add up to
 * the total exactly.
 */

export type PrepaidSchedule = typeof prepaidSchedules.$inferSelect;

export const AMORTIZATION = "prepaid_amortization";

/** YYYY-MM plus n months. */
export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Month i's share (0-based). Shares differ by at most a cent and sum to total. */
export function monthShare(totalCents: number, months: number, i: number): number {
  return Math.round((totalCents * (i + 1)) / months) - Math.round((totalCents * i) / months);
}

/** Net amount expensed per schedule per month (YYYY-MM), reversals netted. */
export async function postedByMonth(scheduleIds: number[]): Promise<Map<number, Map<string, number>>> {
  const out = new Map<number, Map<string, number>>();
  if (scheduleIds.length === 0) return out;
  const orgId = currentOrgId();
  const scheds = await db.select().from(prepaidSchedules)
    .where(and(eq(prepaidSchedules.orgId, orgId), inArray(prepaidSchedules.id, scheduleIds)));
  const rows = await db
    .select({
      scheduleId: journalEntries.sourceId,
      accountId: journalLines.accountId,
      month: sql<string>`substr(${journalEntries.date}, 1, 7)`,
      cents: sql<number>`coalesce(sum(${journalLines.creditCents} - ${journalLines.debitCents}), 0)`,
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalLines.entryId, journalEntries.id))
    .where(and(
      eq(journalEntries.orgId, orgId),
      inArray(journalEntries.sourceType, [AMORTIZATION, `${AMORTIZATION}_reversal`]),
      inArray(journalEntries.sourceId, scheduleIds),
    ))
    .groupBy(journalEntries.sourceId, journalLines.accountId, sql`substr(${journalEntries.date}, 1, 7)`);
  for (const s of scheds) {
    const m = new Map<string, number>();
    for (const r of rows) {
      if (r.scheduleId === s.id && r.accountId === s.prepaidAccountId) m.set(r.month, Number(r.cents));
    }
    out.set(s.id, m);
  }
  return out;
}

export interface ScheduleProgress {
  expensedCents: number;
  remainingCents: number;
  monthsPosted: number;
  /** YYYY-MM of the next month still to post, or null when finished / a deposit. */
  nextMonth: string | null;
}

export function progressOf(s: PrepaidSchedule, posted: Map<string, number> | undefined): ScheduleProgress {
  const p = posted ?? new Map<string, number>();
  const expensedCents = [...p.values()].reduce((a, b) => a + b, 0);
  let monthsPosted = 0;
  let nextMonth: string | null = null;
  for (let i = 0; i < s.months; i++) {
    const ym = addMonths(s.startMonth, i);
    if ((p.get(ym) ?? 0) > 0) monthsPosted++;
    else if (!nextMonth) nextMonth = ym;
  }
  return { expensedCents, remainingCents: s.totalCents - expensedCents, monthsPosted, nextMonth };
}

/**
 * Post every month that is due (its 1st is on or before `today`) and not yet
 * posted, for the current org's active schedules. Missed months catch up.
 * A month that fails (e.g. books locked) is reported and retried next run.
 */
export async function runPrepaidAmortization(today: string, onlyScheduleId?: number): Promise<{ posted: number; errors: string[] }> {
  const orgId = currentOrgId();
  const conds = [eq(prepaidSchedules.orgId, orgId), eq(prepaidSchedules.status, "active")];
  if (onlyScheduleId) conds.push(eq(prepaidSchedules.id, onlyScheduleId));
  const scheds = (await db.select().from(prepaidSchedules).where(and(...conds))).filter((s) => s.months > 0);
  if (scheds.length === 0) return { posted: 0, errors: [] };

  const postedMap = await postedByMonth(scheds.map((s) => s.id));
  const thisMonth = today.slice(0, 7);
  let posted = 0;
  const errors: string[] = [];

  for (const s of scheds) {
    const done = postedMap.get(s.id) ?? new Map<string, number>();
    let allPosted = true;
    for (let i = 0; i < s.months; i++) {
      const ym = addMonths(s.startMonth, i);
      if ((done.get(ym) ?? 0) > 0) continue;
      if (ym > thisMonth) { allPosted = false; continue; }
      const amount = monthShare(s.totalCents, s.months, i);
      try {
        await postEntry({
          date: `${ym}-01`,
          memo: `${s.name}: ${ym} (${i + 1} of ${s.months})`,
          sourceType: AMORTIZATION,
          sourceId: s.id,
          lines: [
            { accountId: s.expenseAccountId, debitCents: amount },
            { accountId: s.prepaidAccountId, creditCents: amount },
          ],
        });
        posted++;
      } catch (e: any) {
        allPosted = false;
        errors.push(`${s.name} ${ym}: ${e?.message ?? e}`);
      }
    }
    if (allPosted) {
      await db.update(prepaidSchedules).set({ status: "completed" })
        .where(and(eq(prepaidSchedules.orgId, orgId), eq(prepaidSchedules.id, s.id)));
    }
  }
  return { posted, errors };
}
