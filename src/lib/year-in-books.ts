/**
 * Year in Books: the yearly recap, Spotify Wrapped–style.
 *
 * Two recaps share one story player:
 *   - orgRecap: the business's year. Money figures are included; the page
 *     hides them for anyone without the "financials" permission.
 *   - personalRecap: one person's year in Zeno. The type has NO money fields
 *     at all, so nothing about pay or invoice values can leak into it.
 *
 * Both are cached in year_reviews (one heavy run per recap, not per page view).
 * See docs/YEAR-IN-BOOKS-PLAN.md.
 */
import { db, org, featureFlags, yearReviews } from "@/db";
import { and, eq, sql } from "drizzle-orm";
import type { Access } from "@/lib/access";
import { getUser } from "@/lib/supabase/server";

/* ------------------------------------------------------------------ types */

export type RankRow = { name: string; detail: string; amountCents?: number };

export type OrgRecap = {
  kind: "org";
  year: number;
  orgName: string;
  invoiceCount: number;
  invoicedCents: number;
  perDay: number;
  /** Invoiced per month, Jan..Dec. */
  monthlyCents: number[];
  bestMonth: number | null; // 0-11
  bestMonthCents: number;
  customerCount: number;
  topCustomers: { name: string; invoices: number; cents: number }[];
  daysToPaid: number | null;
  daysToPaidLastYear: number | null;
  fastestPayer: string | null;
  paymentsIn: number;
  mpesaShare: number | null; // 0..1 of money received
  bankShare: number | null;
  cashShare: number | null;
  busiestWeekday: number | null; // 0 = Monday
  bestSellers: { name: string; qty: number; cents: number }[];
  expenseCents: number;
  expenseTop: { name: string; share: number }[];
  etimsSigned: number;
  payrollRuns: number;
  peoplePaid: number;
  archetype: Archetype;
};

export type Archetype = { key: string; name: string; line: string };

export type PersonalRecap = {
  kind: "personal";
  year: number;
  orgName: string;
  firstName: string;
  fullName: string;
  activeDays: number;
  workingDayShare: number; // active days / weekdays in the year (so far)
  activeByMonth: number[];
  thingsDone: number;
  invoicesRaised: number;
  quotesRaised: number;
  billsRecorded: number;
  paymentsLogged: number;
  bankLinesMatched: number;
  topModules: { module: string; label: string; count: number; share: number }[];
  powerHour: number | null; // 0-23, Nairobi
  weekdayShares: number[]; // Mon..Sun, 0..1
  topWeekday: number | null;
  streak: { days: number; from: string; to: string } | null;
  customersServed: number;
  topCustomer: { name: string; invoices: number } | null;
  hoursClocked: number;
  earliestStart: { time: string; date: string } | null;
  questionsAsked: number;
  topQuestion: string | null;
  daysOff: number;
  longestBreak: { days: number; month: number } | null;
  workStyle: Archetype;
};

export type Recap = OrgRecap | PersonalRecap;

/* ------------------------------------------------------------- gatekeeping */

/** Minimums below which there's too little to tell a story. */
export const ORG_MIN_INVOICES = 10;
export const PERSONAL_MIN_ACTIVE_DAYS = 20;

/** On for everyone with YEAR_IN_BOOKS_ENABLED=true, else per org via the
 *  "year_in_books" feature flag (Admin → org → features). */
export async function yearInBooksEnabled(orgId: number): Promise<boolean> {
  if (process.env.YEAR_IN_BOOKS_ENABLED === "true") return true;
  const [row] = await db
    .select({ id: featureFlags.id })
    .from(featureFlags)
    .where(and(eq(featureFlags.orgId, orgId), eq(featureFlags.flag, "year_in_books")))
    .limit(1);
  return !!row;
}

/** The business recap is for the owner and admins. Everyone else gets their own year only. */
export function canSeeOrgRecap(access: Pick<Access, "isOwner" | "role">): boolean {
  return access.isOwner || access.role === "admin";
}

/** Which year a recap covers: the current year in December, otherwise last year. */
export function recapYear(todayISO: string): number {
  const y = Number(todayISO.slice(0, 4));
  return todayISO.slice(5, 7) === "12" ? y : y - 1;
}

/** The Home banner shows from 1 December to 31 January. */
export function inRecapSeason(todayISO: string): boolean {
  const m = todayISO.slice(5, 7);
  return m === "12" || m === "01";
}

/* ------------------------------------------------------------------ cache */

const STALE_MS = 12 * 60 * 60 * 1000;

async function cached<T extends Recap>(
  orgId: number, kind: "org" | "personal", subject: string, year: number,
  compute: () => Promise<T | null>,
): Promise<T | null> {
  const [row] = await db
    .select()
    .from(yearReviews)
    .where(and(eq(yearReviews.orgId, orgId), eq(yearReviews.kind, kind), eq(yearReviews.subject, subject), eq(yearReviews.year, year)))
    .limit(1);
  // A finished year computed after it ended never changes; the current one refreshes twice a day.
  const finished = row && row.computedAt.slice(0, 4) > String(year);
  if (row && (finished || Date.now() - Date.parse(row.computedAt) < STALE_MS)) {
    return row.recap === "null" ? null : (JSON.parse(row.recap) as T);
  }
  const recap = await compute();
  const values = { orgId, kind, subject, year, recap: JSON.stringify(recap), computedAt: new Date().toISOString() };
  await db
    .insert(yearReviews)
    .values(values)
    .onConflictDoUpdate({
      target: [yearReviews.orgId, yearReviews.kind, yearReviews.subject, yearReviews.year],
      set: { recap: values.recap, computedAt: values.computedAt },
    });
  return recap;
}

export function getOrgRecap(orgId: number, year: number) {
  return cached(orgId, "org", "org", year, () => computeOrgRecap(orgId, year));
}

/** The person's own name. For the owner, access.memberName is the business
 *  name, so use the name on their sign-in instead (empty if there is none). */
export async function personName(access: Access): Promise<string> {
  if (!access.isOwner) return access.memberName;
  const meta = (await getUser())?.user_metadata ?? {};
  const name = String(meta.full_name ?? meta.name ?? "").trim();
  return name && name.toLowerCase() !== access.orgRow.name?.toLowerCase() ? name : "";
}

/** memberId null = the org owner. */
export function getPersonalRecap(orgId: number, memberId: number | null, name: string, year: number) {
  return cached(orgId, "personal", memberId === null ? "owner" : String(memberId), year,
    () => computePersonalRecap(orgId, memberId, name, year));
}

/* ---------------------------------------------------------------- helpers */

type Row = Record<string, unknown>;
async function rows(q: ReturnType<typeof sql>): Promise<Row[]> {
  return (await db.execute(q)) as unknown as Row[];
}
const n = (v: unknown) => Number(v ?? 0);
const NAIROBI_MS = 3 * 60 * 60 * 1000; // UTC+3, no DST

/** Nairobi wall-clock parts of an ISO timestamp. */
function nairobi(iso: string) {
  const d = new Date(Date.parse(iso) + NAIROBI_MS);
  return {
    date: d.toISOString().slice(0, 10),
    month: d.getUTCMonth(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    weekday: (d.getUTCDay() + 6) % 7, // Mon=0
  };
}

function weekdaysBetween(from: string, to: string): number {
  let count = 0;
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86400000) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) count++;
  }
  return count;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/* -------------------------------------------------------------- org recap */

const POSTED = sql`status in ('open','partial','paid') and is_template = false`;

export async function computeOrgRecap(orgId: number, year: number): Promise<OrgRecap | null> {
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const prevFrom = `${year - 1}-01-01`, prevTo = `${year - 1}-12-31`;

  const [
    [orgRow], monthly, customers, paid, paidPrev, methods, weekdays, sellers, expenses, etims, payroll,
  ] = await Promise.all([
    db.select({ name: org.name }).from(org).where(eq(org.id, orgId)).limit(1),
    rows(sql`select substr(date, 6, 2)::int as m, count(*) as c, coalesce(sum(total_cents), 0) as cents
      from documents where org_id = ${orgId} and type = 'invoice' and ${POSTED} and date between ${from} and ${to}
      group by 1`),
    rows(sql`select d.contact_id, c.display_name as name, count(*) as invoices, coalesce(sum(d.total_cents), 0) as cents
      from documents d left join contacts c on c.id = d.contact_id
      where d.org_id = ${orgId} and d.type = 'invoice' and d.status in ('open','partial','paid') and d.is_template = false
        and d.date between ${from} and ${to} and d.contact_id is not null
      group by d.contact_id, c.display_name order by cents desc`),
    // Days from invoice date to the payment that settled it, for invoices paid in full.
    rows(sql`select c.display_name as name, (max(p.date)::date - d.date::date) as days
      from documents d join payments p on p.document_id = d.id and p.direction = 'in'
      left join contacts c on c.id = d.contact_id
      where d.org_id = ${orgId} and d.type = 'invoice' and d.status = 'paid' and d.date between ${from} and ${to}
      group by d.id, c.display_name, d.date`),
    rows(sql`select avg(days) as avg from (
      select (max(p.date)::date - d.date::date) as days
      from documents d join payments p on p.document_id = d.id and p.direction = 'in'
      where d.org_id = ${orgId} and d.type = 'invoice' and d.status = 'paid' and d.date between ${prevFrom} and ${prevTo}
      group by d.id, d.date) t`),
    rows(sql`select method, count(*) as c, coalesce(sum(amount_cents), 0) as cents
      from payments where org_id = ${orgId} and direction = 'in' and date between ${from} and ${to} group by method`),
    rows(sql`select extract(isodow from date::date)::int as wd, count(*) as c
      from payments where org_id = ${orgId} and direction = 'in' and method in ('mpesa','pochi') and date between ${from} and ${to} group by 1`),
    rows(sql`select coalesce(i.name, l.description) as name, sum(l.qty) as qty, coalesce(sum(l.net_cents), 0) as cents
      from document_lines l join documents d on d.id = l.document_id left join items i on i.id = l.item_id
      where d.org_id = ${orgId} and d.type = 'invoice' and d.status in ('open','partial','paid') and d.is_template = false
        and d.date between ${from} and ${to} and coalesce(l.is_heading, false) = false
      group by 1 order by cents desc limit 5`),
    rows(sql`select a.name, coalesce(sum(jl.debit_cents - jl.credit_cents), 0) as cents
      from journal_lines jl join journal_entries je on je.id = jl.entry_id join accounts a on a.id = jl.account_id
      where je.org_id = ${orgId} and je.date between ${from} and ${to}
        and a.type in ('expense', 'other_expense', 'cost_of_goods_sold')
      group by a.name having sum(jl.debit_cents - jl.credit_cents) > 0 order by cents desc`),
    rows(sql`select count(*) as c from documents
      where org_id = ${orgId} and type = 'invoice' and ${POSTED} and date between ${from} and ${to} and cu_invoice_number is not null`),
    rows(sql`select count(distinct r.id) as runs, count(distinct s.employee_id) as people
      from payroll_runs r left join payroll_run_line_items s on s.payroll_run_id = r.id
      where r.org_id = ${orgId} and r.status = 'posted' and r.month between ${`${year}-01`} and ${`${year}-12`}`),
  ]);

  const monthlyCents = Array(12).fill(0);
  let invoiceCount = 0;
  for (const r of monthly) { monthlyCents[n(r.m) - 1] = n(r.cents); invoiceCount += n(r.c); }
  if (invoiceCount < ORG_MIN_INVOICES) return null;
  const invoicedCents = monthlyCents.reduce((a, b) => a + b, 0);
  const best = monthlyCents.indexOf(Math.max(...monthlyCents));

  const daysList = paid.map((r) => n(r.days));
  const daysToPaid = daysList.length ? Math.round(daysList.reduce((a, b) => a + b, 0) / daysList.length) : null;
  const prevAvg = paidPrev[0]?.avg;
  // Fastest payer: lowest average among customers with at least 3 paid invoices.
  const perCustomer = new Map<string, number[]>();
  for (const r of paid) if (r.name) perCustomer.set(String(r.name), [...(perCustomer.get(String(r.name)) ?? []), n(r.days)]);
  let fastestPayer: string | null = null, fastest = Infinity;
  for (const [name, ds] of perCustomer) {
    const avg = ds.reduce((a, b) => a + b, 0) / ds.length;
    if (ds.length >= 3 && avg < fastest) { fastest = avg; fastestPayer = name; }
  }

  const methodCents = (ms: string[]) => methods.filter((r) => ms.includes(String(r.method))).reduce((a, r) => a + n(r.cents), 0);
  const inCents = methods.reduce((a, r) => a + n(r.cents), 0);
  const share = (ms: string[]) => (inCents > 0 ? methodCents(ms) / inCents : null);
  const wd = weekdays.length ? weekdays.reduce((a, r) => (n(r.c) > n(a.c) ? r : a)) : null;

  const expenseCents = expenses.reduce((a, r) => a + n(r.cents), 0);
  const expenseTop = expenses.slice(0, 4).map((r) => ({ name: String(r.name), share: expenseCents ? n(r.cents) / expenseCents : 0 }));
  const restShare = 1 - expenseTop.reduce((a, r) => a + r.share, 0);
  if (expenses.length > 4 && restShare > 0.005) expenseTop.push({ name: "Everything else", share: restShare });

  // Archetype: strongest signal wins.
  const top10 = Math.max(1, Math.round(invoiceCount * 0.1));
  const monthsUp = monthlyCents.slice(1).filter((c, i) => c > monthlyCents[i]).length;
  let archetype: Archetype = { key: "climber", name: "The Steady Climber", line: `Revenue rose in ${monthsUp} of 12 months. Slow and sure.` };
  if (daysToPaid !== null && daysToPaid < 14) {
    archetype = { key: "collector", name: "The Swift Collector", line: `You chase money fast: customers paid in ${daysToPaid} days on average.` };
  } else {
    const [big] = await rows(sql`select coalesce(sum(total_cents), 0) as cents from (
      select total_cents from documents where org_id = ${orgId} and type = 'invoice' and ${POSTED} and date between ${from} and ${to}
      order by total_cents desc limit ${top10}) t`);
    if (invoicedCents > 0 && n(big?.cents) / invoicedCents > 0.5) {
      archetype = { key: "closer", name: "The Big-Ticket Closer", line: `Your biggest ${top10} invoices brought in more than half the year.` };
    } else if (monthsUp < 8) {
      const [unc] = await rows(sql`select count(*) as c from bank_transactions where org_id = ${orgId} and status = 'uncategorized' and date <= ${to}`);
      if (n(unc?.c) === 0) archetype = { key: "tidy", name: "The Tidy Bookkeeper", line: "Every bank line categorised. Your accountant owes you one." };
    }
  }

  return {
    kind: "org",
    year,
    orgName: orgRow?.name ?? "",
    invoiceCount,
    invoicedCents,
    perDay: invoiceCount / 365,
    monthlyCents,
    bestMonth: invoicedCents > 0 ? best : null,
    bestMonthCents: monthlyCents[best] ?? 0,
    customerCount: customers.length,
    topCustomers: customers.slice(0, 5).map((r) => ({ name: String(r.name ?? "Customer"), invoices: n(r.invoices), cents: n(r.cents) })),
    daysToPaid,
    daysToPaidLastYear: prevAvg == null ? null : Math.round(n(prevAvg)),
    fastestPayer,
    paymentsIn: methods.reduce((a, r) => a + n(r.c), 0),
    mpesaShare: share(["mpesa", "pochi"]),
    bankShare: share(["bank", "cheque", "card"]),
    cashShare: share(["cash"]),
    busiestWeekday: wd ? n(wd.wd) - 1 : null,
    bestSellers: sellers.map((r) => ({ name: String(r.name), qty: n(r.qty), cents: n(r.cents) })),
    expenseCents,
    expenseTop,
    etimsSigned: n(etims[0]?.c),
    payrollRuns: n(payroll[0]?.runs),
    peoplePaid: n(payroll[0]?.people),
    archetype,
  };
}

/* --------------------------------------------------------- personal recap */

export const MODULE_LABELS: Record<string, string> = {
  invoices: "Invoices", quotes: "Quotes", credit_notes: "Credit notes", bills: "Bills",
  purchase_orders: "Purchase orders", expenses: "Expenses", payments: "Payments",
  banking: "Banking", items: "Items", payroll: "Payroll", staff: "Staff", settings: "Settings",
  accountant: "Accountant", accounting: "Accounting", reports: "Reports", contacts: "Customers",
  crm: "Pipeline", leave_requests: "Leave", expense_claims: "Expense claims", campaigns: "Campaigns", marketing: "Marketing",
  period_lock: "Period lock", loans: "Loans",
};

export async function computePersonalRecap(
  orgId: number, memberId: number | null, name: string, year: number,
): Promise<PersonalRecap | null> {
  const from = `${year}-01-01`, to = `${year}-12-31`;
  // Timestamps are UTC ISO; widen by a day so Nairobi-time edges aren't lost, then filter by Nairobi date.
  const tsFrom = `${year - 1}-12-31T00:00:00`, tsTo = `${year + 1}-01-01T23:59:59`;
  const me = memberId === null
    ? sql`actor_member_id is null and actor_role = 'owner'`
    : sql`actor_member_id = ${memberId}`;
  const mine = (col: string) => memberId === null ? sql`${sql.raw(col)} is null` : sql`${sql.raw(col)} = ${memberId}`;

  const [[orgRow], audit, asks, shifts, leave, served] = await Promise.all([
    db.select({ name: org.name }).from(org).where(eq(org.id, orgId)).limit(1),
    rows(sql`select module, action, created_at from org_audit_log
      where org_id = ${orgId} and ${me} and created_at between ${tsFrom} and ${tsTo}`),
    rows(sql`select content, created_at from ai_messages
      where org_id = ${orgId} and role = 'user' and ${mine("member_id")} and created_at between ${tsFrom} and ${tsTo}`),
    rows(sql`select clock_in_at, duration_seconds from time_shifts
      where org_id = ${orgId} and ${mine("member_id")} and clock_in_at between ${tsFrom} and ${tsTo}`),
    rows(sql`select start_date, end_date from leave_requests
      where org_id = ${orgId} and ${mine("member_id")} and status = 'approved' and start_date <= ${to} and end_date >= ${from}`),
    // Invoices you created: by member id where recorded, else by your "create" lines in the audit log.
    rows(sql`select c.display_name as name, count(*) as invoices
      from documents d left join contacts c on c.id = d.contact_id
      where d.org_id = ${orgId} and d.type = 'invoice' and d.is_template = false and d.status <> 'draft'
        and d.date between ${from} and ${to} and d.contact_id is not null
        and (${memberId === null ? sql`false` : sql`d.created_by_member_id = ${memberId}`}
          or d.id in (select record_id from org_audit_log where org_id = ${orgId} and ${me}
                      and module = 'invoices' and action in ('create', 'convert_from_quote') and record_id is not null))
      group by c.display_name order by invoices desc`),
  ]);

  const inYear = (iso: string) => nairobi(iso).date.slice(0, 4) === String(year);
  const acts = audit.filter((r) => inYear(String(r.created_at)));
  const questions = asks.filter((r) => inYear(String(r.created_at)));
  const shiftRows = shifts.filter((r) => inYear(String(r.clock_in_at)));

  // Active days: anything you did in Zeno that day.
  const days = new Set<string>();
  for (const iso of [...acts.map((r) => r.created_at), ...questions.map((r) => r.created_at), ...shiftRows.map((r) => r.clock_in_at)]) {
    days.add(nairobi(String(iso)).date);
  }
  if (days.size < PERSONAL_MIN_ACTIVE_DAYS) return null;

  const activeByMonth = Array(12).fill(0);
  for (const d of days) activeByMonth[Number(d.slice(5, 7)) - 1]++;
  const today = new Date(Date.now() + NAIROBI_MS).toISOString().slice(0, 10);
  const weekdaysSoFar = weekdaysBetween(from, today < to ? today : to);

  // What you did, by module and action.
  const byModule = new Map<string, number>();
  const count = (mod: string, actions?: string[]) =>
    acts.filter((r) => r.module === mod && (!actions || actions.includes(String(r.action)))).length;
  for (const r of acts) byModule.set(String(r.module), (byModule.get(String(r.module)) ?? 0) + 1);
  const thingsDone = acts.length;
  const topModules = [...byModule.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([module, c]) => ({ module, label: MODULE_LABELS[module] ?? module, count: c, share: thingsDone ? c / thingsDone : 0 }));

  // Rhythm from your actions (falls back to questions if you only used the assistant).
  const stamps = (acts.length ? acts : questions).map((r) => nairobi(String(r.created_at)));
  const hours = Array(24).fill(0), weekdays = Array(7).fill(0);
  for (const t of stamps) { hours[t.hour]++; weekdays[t.weekday]++; }
  const powerHour = stamps.length ? hours.indexOf(Math.max(...hours)) : null;
  const weekdayShares = weekdays.map((c) => (stamps.length ? c / stamps.length : 0));
  const topWeekday = stamps.length ? weekdays.indexOf(Math.max(...weekdays)) : null;

  // Longest run of working days in a row (weekends don't break it).
  const sorted = [...days].filter((d) => { const w = new Date(d).getUTCDay(); return w !== 0 && w !== 6; }).sort();
  let streak: PersonalRecap["streak"] = null;
  let runStart = sorted[0], prev = sorted[0], runLen = sorted.length ? 1 : 0;
  const nextWorkday = (d: string) => {
    let t = Date.parse(d) + 86400000;
    while ([0, 6].includes(new Date(t).getUTCDay())) t += 86400000;
    return new Date(t).toISOString().slice(0, 10);
  };
  for (let i = 1; i <= sorted.length; i++) {
    const d = sorted[i];
    if (d && d === nextWorkday(prev)) { runLen++; prev = d; continue; }
    if (!streak || runLen > streak.days) streak = { days: runLen, from: runStart, to: prev };
    runStart = d; prev = d; runLen = 1;
  }
  if (streak && streak.days < 2) streak = null;

  // On the clock.
  const hoursClocked = Math.round(shiftRows.reduce((a, r) => a + n(r.duration_seconds), 0) / 3600);
  let earliest: PersonalRecap["earliestStart"] = null, earliestMin = Infinity;
  for (const r of shiftRows) {
    const t = nairobi(String(r.clock_in_at)), mins = t.hour * 60 + t.minute;
    if (mins < earliestMin) { earliestMin = mins; earliest = { time: `${t.hour}:${String(t.minute).padStart(2, "0")}`, date: t.date }; }
  }

  // Most asked question: the same wording asked at least twice.
  const qCount = new Map<string, number>();
  for (const r of questions) {
    const q = String(r.content).trim().replace(/\s+/g, " ");
    if (q.length > 0 && q.length <= 60) qCount.set(q.toLowerCase(), (qCount.get(q.toLowerCase()) ?? 0) + 1);
  }
  const [topQ] = [...qCount.entries()].sort((a, b) => b[1] - a[1]);
  const topQuestion = topQ && topQ[1] >= 2
    ? questions.map((r) => String(r.content).trim().replace(/\s+/g, " ")).find((q) => q.toLowerCase() === topQ[0]) ?? null
    : null;

  // Time off: working days of approved leave inside the year.
  let daysOff = 0, longestBreak: PersonalRecap["longestBreak"] = null;
  for (const r of leave) {
    const s = String(r.start_date) < from ? from : String(r.start_date);
    const e = String(r.end_date) > to ? to : String(r.end_date);
    const d = weekdaysBetween(s, e);
    daysOff += d;
    if (!longestBreak || d > longestBreak.days) longestBreak = { days: d, month: Number(s.slice(5, 7)) - 1 };
  }

  // Work style: strongest signal wins.
  const total = stamps.length || 1;
  const early = stamps.filter((t) => t.hour < 9).length / total;
  const late = stamps.filter((t) => t.hour >= 18).length / total;
  const closer = (count("invoices") + count("quotes")) / (thingsDone || 1);
  const fixer = count("banking") / (thingsDone || 1);
  const steady = weekdaysSoFar ? days.size / weekdaysSoFar : 0;
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const styles: [number, Archetype][] = [
    [early >= 0.5 ? early : 0, { key: "early", name: "The Early Bird", line: `${pct(early)} of what you did happened before 9am. The day's books were done before most people's first chai.` }],
    [late >= 0.25 ? late : 0, { key: "owl", name: "The Night Owl", line: `${pct(late)} of your work happened after 6pm. The quiet hours were yours.` }],
    [closer >= 0.5 ? closer : 0, { key: "closer", name: "The Closer", line: `Invoices and quotes were ${pct(closer)} of everything you did. You kept the money moving.` }],
    [fixer >= 0.4 ? fixer : 0, { key: "fixer", name: "The Fixer", line: `Banking was ${pct(fixer)} of your work. Every line matched, every account tidy.` }],
  ];
  const [bestScore, bestStyle] = styles.sort((a, b) => b[0] - a[0])[0];
  const workStyle: Archetype = bestScore > 0 ? bestStyle
    : { key: "steady", name: "The Steady Hand", line: steady >= 0.6
      ? `You showed up on ${pct(Math.min(1, steady))} of working days. Reliable is a superpower.`
      : `No single habit stood out: a bit of everything, done steadily across ${days.size} days.` };

  return {
    kind: "personal",
    year,
    orgName: orgRow?.name ?? "",
    firstName: firstName(name),
    fullName: name,
    activeDays: days.size,
    workingDayShare: Math.min(1, steady),
    activeByMonth,
    thingsDone,
    invoicesRaised: count("invoices", ["create", "convert_from_quote"]),
    quotesRaised: count("quotes", ["create"]),
    billsRecorded: count("bills", ["create"]) + count("expenses", ["create"]),
    paymentsLogged: count("payments"),
    bankLinesMatched: count("banking"),
    topModules,
    powerHour,
    weekdayShares,
    topWeekday,
    streak,
    customersServed: served.length,
    topCustomer: served[0] ? { name: String(served[0].name ?? "Customer"), invoices: n(served[0].invoices) } : null,
    hoursClocked,
    earliestStart: earliest,
    questionsAsked: questions.length,
    topQuestion,
    daysOff,
    longestBreak,
    workStyle,
  };
}
