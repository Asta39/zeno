"use server";

import { cache } from "react";
import { db, documents, contacts, documentAssignments, marketingSends } from "@/db";
import { and, desc, eq, exists, gte, inArray, sql } from "drizzle-orm";
import { withOrg, currentOrgId, getOrg } from "@/lib/org";
import { getAccess, canViewAllData, type Access } from "@/lib/access";
import { assertNotDemoGuest } from "@/lib/demo";
import { logAudit } from "@/lib/audit";
import { nowISO } from "@/lib/money";
import { nairobiDateISO } from "@/lib/timezone";
import { applyMerge } from "@/lib/email-marketing";
import { getOrgSmsConfig, sendSms, normalizeKePhone, type SmsResult } from "@/lib/sms";
import { NUDGE_DAYS, FOLLOWED_UP_STATUSES, quoteColumn } from "@/lib/deals-board";
import { smsParts, sendStatus } from "@/lib/sms-marketing";
import { optedOutPhones } from "@/lib/sms-audience";

type Result<T = object> = ({ error?: undefined } & T) | { error: string };
const fail = (e: unknown, fallback: string) => ({ error: e instanceof Error ? e.message : fallback });

/** Longest follow-up, in SMS parts, after merge fields are filled. */
const MAX_FOLLOW_UP_PARTS = 3;
const DEFAULT_TEXT = "Hi {first_name}, just checking you got quote {quote_number} from {business}. Any questions, reply here or call us.";
/** Most quotes one batch call looks up (the Deals page asks once for every nudged card). */
const MAX_BATCH = 500;

export type FollowUpDefaults = { text: string; to: string | null; reason: string | null };

// One lookup per request.
const smsConfig = cache(getOrgSmsConfig);
const orgName = cache(async () => (await getOrg()).name);
const blockedPhones = cache(optedOutPhones);

function requirePipeline(access: Access | null): Access {
  if (!access) throw new Error("Not signed in");
  if (!access.perms.has("pipeline")) throw new Error("You don't have access to Deals");
  return access;
}

/** Quotes of this org the viewer may open (Data Segregation, as on the board), with their customer. */
async function loadQuotes(access: Access, quoteIds: number[]) {
  const ids = [...new Set(quoteIds)].filter((id) => Number.isInteger(id) && id > 0).slice(0, MAX_BATCH);
  if (!ids.length) return [];
  const orgId = currentOrgId();
  return db
    .select({
      id: documents.id, number: documents.number, status: documents.status, date: documents.date, validUntil: documents.dueDate,
      contactId: documents.contactId, name: contacts.displayName, phone: contacts.phone, consent: contacts.marketingConsent, archived: contacts.archived,
    })
    .from(documents)
    .leftJoin(contacts, and(eq(documents.contactId, contacts.id), eq(contacts.orgId, orgId)))
    .where(
      and(
        inArray(documents.id, ids), eq(documents.orgId, orgId), eq(documents.type, "quote"), eq(documents.isTemplate, false),
        canViewAllData(access)
          ? undefined
          : exists(
              db.select().from(documentAssignments).where(
                and(
                  eq(documentAssignments.orgId, orgId),
                  eq(documentAssignments.documentId, documents.id),
                  eq(documentAssignments.memberId, access.memberId ?? -1)
                )
              )
            )
      )
    );
}

type QuoteRow = Awaited<ReturnType<typeof loadQuotes>>[number];

/** Why this quote can't be followed up at all (not in Quote sent), or null. */
function notWaiting(q: QuoteRow, today: string): string | null {
  if (q.status !== "open") return "This quote isn't waiting on the customer any more";
  const placed = quoteColumn(
    {
      id: q.id, number: q.number, contactId: q.contactId ?? 0, contactName: q.name ?? "", date: q.date, validUntil: q.validUntil,
      status: q.status, decidedAt: null, netCents: 0, campaignId: null, ownerIds: [], invoice: null,
    },
    today
  );
  return placed?.column === "sent" ? null : "This quote has expired";
}

/** Why the SMS can't go, or null, and the normalised number to send to. */
function canText(q: QuoteRow, smsReady: boolean, blocked: ReadonlySet<string>): { to: string | null; reason: string | null } {
  const to = q.phone ? normalizeKePhone(q.phone) : null;
  if (!smsReady) return { to, reason: "SMS isn't set up" };
  if (q.contactId === null || q.name === null) return { to, reason: "No phone number" };
  if (q.archived) return { to, reason: "This customer is archived" };
  if (!to) return { to, reason: "No phone number" };
  if (q.consent === "opted_out") return { to, reason: "They opted out" };
  // Another contact with this number opted out: the person behind it said no.
  if (blocked.has(to)) return { to, reason: "This number opted out" };
  return { to, reason: null };
}

const merge = (text: string, q: QuoteRow, business: string) =>
  applyMerge(text.replace(/\{quote_number\}/g, q.number), { name: q.name ?? "", business, promoCode: null });

async function defaultsFor(access: Access, quoteIds: number[]): Promise<Record<number, FollowUpDefaults>> {
  const rows = await loadQuotes(access, quoteIds);
  if (!rows.length) return {};
  const today = nairobiDateISO();
  const orgId = currentOrgId();
  const [cfg, business, blocked] = await Promise.all([smsConfig(orgId), orgName(), blockedPhones(orgId)]);
  const out: Record<number, FollowUpDefaults> = {};
  for (const q of rows) {
    const { to, reason } = canText(q, !!cfg, blocked);
    out[q.id] = { text: merge(DEFAULT_TEXT, q, business), to, reason: notWaiting(q, today) ?? reason };
  }
  return out;
}

/**
 * Follow-up defaults for many quotes in one go, keyed by quote id. Quotes the
 * viewer can't open are left out; a quote no longer in Quote sent gets a reason.
 */
export async function quoteFollowUpDefaultsMany(
  quoteIds: number[]
): Promise<{ error?: undefined; byId: Record<number, FollowUpDefaults> } | { error: string }> {
  try {
    return await withOrg(async () => ({ byId: await defaultsFor(requirePipeline(await getAccess()), quoteIds) }));
  } catch (e) {
    return fail(e, "Could not load the follow-ups");
  }
}

/** The follow-up text for a quote with no reply, filled in, and whether it can be sent. */
export async function quoteFollowUpDefaults(
  quoteId: number
): Promise<{ error?: undefined; text: string; to: string | null; reason: string | null } | { error: string }> {
  try {
    return await withOrg(async () => {
      const access = requirePipeline(await getAccess());
      const d = (await defaultsFor(access, [quoteId]))[quoteId];
      if (!d) throw new Error("Quote not found");
      return d;
    });
  } catch (e) {
    return fail(e, "Could not load the follow-up");
  }
}

const shortDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const daysFrom = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/**
 * Text the customer about an open quote. A service message about their own
 * quote, so it carries no opt-out link, but anyone who opted out is skipped.
 *
 * At most once per NUDGE_DAYS per quote, even from two tabs: under an advisory
 * lock on the quote, a recent `sent`, `sending` or `unknown` row refuses the
 * send; otherwise a `sending` row is claimed and committed before the provider
 * is called, then marked sent, failed, or unknown when the provider never
 * answered (the text may have been delivered). A row stuck in `sending`
 * (crash mid-send) or `unknown` keeps blocking for the window: at most once
 * beats twice.
 */
export async function sendQuoteFollowUpAction(quoteId: number, text: string): Promise<Result<{ ok: true }>> {
  try {
    return await withOrg(async () => {
      const access = requirePipeline(await getAccess());
      await assertNotDemoGuest("sending follow-ups");
      const [q] = await loadQuotes(access, [quoteId]);
      if (!q) throw new Error("Quote not found");
      const today = nairobiDateISO();
      const stale = notWaiting(q, today);
      if (stale) throw new Error(stale);

      const message = merge(String(text ?? ""), q, await orgName()).trim();
      if (!message) throw new Error("Write a message first");
      if (smsParts(message) > MAX_FOLLOW_UP_PARTS) throw new Error("Keep it to 3 SMS or fewer");

      const orgId = currentOrgId();
      const [cfg, blocked] = await Promise.all([smsConfig(orgId), optedOutPhones(orgId)]);
      const { to, reason } = canText(q, !!cfg, blocked);
      if (reason || !to || !cfg) throw new Error(reason ?? "No phone number");

      // Claim the send. One extra day on the query: the cut is made on Nairobi calendar days below.
      const since = new Date(Date.now() - (NUDGE_DAYS + 1) * 86_400_000).toISOString();
      const sendId = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`quote-followup:${q.id}`}))`);
        const [last] = await tx
          .select({ sentAt: marketingSends.sentAt })
          .from(marketingSends)
          .where(
            and(
              eq(marketingSends.orgId, orgId), eq(marketingSends.quoteId, q.id),
              inArray(marketingSends.status, [...FOLLOWED_UP_STATUSES]), gte(marketingSends.sentAt, since)
            )
          )
          .orderBy(desc(marketingSends.sentAt))
          .limit(1);
        if (last) {
          const sentOn = nairobiDateISO(new Date(last.sentAt));
          const wait = NUDGE_DAYS - daysFrom(sentOn, today);
          if (wait > 0) throw new Error(`A follow-up went out on ${shortDate(sentOn)}. Wait ${wait} more ${wait === 1 ? "day" : "days"}.`);
        }
        const [row] = await tx
          .insert(marketingSends)
          .values({ orgId, channel: "sms", quoteId: q.id, contactId: q.contactId!, toAddress: to, status: "sending", sentAt: nowISO() })
          .returning({ id: marketingSends.id });
        return row.id;
      });

      // No opt-out link: a 1:1 follow-up about the customer's own quote, not marketing (sequence texts carry one).
      const r = await sendSms(cfg, to, message).catch((err): SmsResult => ({ ok: false, error: String(err) }));
      const status = sendStatus(r);
      const error = r.ok ? null : (r.error ?? "failed").slice(0, 300);
      await db
        .update(marketingSends)
        .set({ status, providerId: r.providerRef ?? null, error })
        .where(eq(marketingSends.id, sendId));
      await logAudit({
        action: "send", module: "quotes", recordId: q.id,
        recordLabel: `Follow-up SMS for quote ${q.number}`,
        detail: status === "sent" ? `To ${to}` : status === "unknown" ? `To ${to}, no answer from the provider: ${error}` : `To ${to}, failed: ${error}`,
      });
      if (status === "unknown") throw new Error("No answer from the SMS provider. The text may have been delivered, so it won't be resent.");
      if (status === "failed") throw new Error(`The SMS didn't go through: ${error}`);
      return { ok: true as const };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not send the follow-up");
  }
}
