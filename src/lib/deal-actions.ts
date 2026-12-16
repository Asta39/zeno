"use server";

import { cache } from "react";
import { db, documents, contacts, documentAssignments, marketingSends } from "@/db";
import { and, eq } from "drizzle-orm";
import { withOrg, currentOrgId, getOrg } from "@/lib/org";
import { getAccess, canViewAllData, type Access } from "@/lib/access";
import { assertNotDemoGuest } from "@/lib/demo";
import { logAudit } from "@/lib/audit";
import { nowISO } from "@/lib/money";
import { applyMerge } from "@/lib/email-marketing";
import { getOrgSmsConfig, sendSms, normalizeKePhone } from "@/lib/sms";

type Result<T = object> = ({ error?: undefined } & T) | { error: string };
const fail = (e: unknown, fallback: string) => ({ error: e instanceof Error ? e.message : fallback });

/** Longest follow-up text, after merge fields are filled (two SMS parts at most). */
const MAX_FOLLOW_UP = 320;
const DEFAULT_TEXT = "Hi {first_name}, just checking you got quote {quote_number} from {business}. Any questions, reply here or call us.";

// One lookup per request: the Deals page asks for the defaults of every nudged card.
const smsConfig = cache(getOrgSmsConfig);
const orgName = cache(async () => (await getOrg()).name);

function requirePipeline(access: Access | null): Access {
  if (!access) throw new Error("Not signed in");
  if (!access.perms.has("pipeline")) throw new Error("You don't have access to Deals");
  return access;
}

/** An open quote of this org the viewer may open (Data Segregation, as on the board), with its customer. */
async function openQuote(access: Access, quoteId: number) {
  if (!Number.isInteger(quoteId) || quoteId <= 0) throw new Error("Quote not found");
  const orgId = currentOrgId();
  const [q] = await db
    .select({
      id: documents.id, number: documents.number, status: documents.status, contactId: documents.contactId,
      name: contacts.displayName, phone: contacts.phone, consent: contacts.marketingConsent,
    })
    .from(documents)
    .leftJoin(contacts, and(eq(documents.contactId, contacts.id), eq(contacts.orgId, orgId)))
    .where(and(eq(documents.id, quoteId), eq(documents.orgId, orgId), eq(documents.type, "quote"), eq(documents.isTemplate, false)));
  if (!q) throw new Error("Quote not found");
  if (!canViewAllData(access)) {
    const [mine] = await db
      .select({ id: documentAssignments.documentId })
      .from(documentAssignments)
      .where(
        and(
          eq(documentAssignments.orgId, orgId),
          eq(documentAssignments.documentId, quoteId),
          eq(documentAssignments.memberId, access.memberId ?? -1)
        )
      )
      .limit(1);
    if (!mine) throw new Error("Quote not found");
  }
  if (q.status !== "open") throw new Error("This quote isn't waiting on the customer any more");
  return q;
}

type QuoteRow = Awaited<ReturnType<typeof openQuote>>;

/** Why the follow-up can't go, or null, and the normalised number to send to. */
async function checkSend(q: QuoteRow): Promise<{ to: string | null; reason: string | null }> {
  const to = q.phone ? normalizeKePhone(q.phone) : null;
  if (!(await smsConfig(currentOrgId()))) return { to, reason: "SMS isn't set up" };
  if (q.contactId === null || q.name === null || !to) return { to, reason: "No phone number" };
  if (q.consent === "opted_out") return { to, reason: "They opted out" };
  return { to, reason: null };
}

const merge = (text: string, q: QuoteRow, business: string) =>
  applyMerge(text.replace(/\{quote_number\}/g, q.number), { name: q.name ?? "", business, promoCode: null });

/** The follow-up text for a quote with no reply, filled in, and whether it can be sent. */
export async function quoteFollowUpDefaults(
  quoteId: number
): Promise<{ error?: undefined; text: string; to: string | null; reason: string | null } | { error: string }> {
  try {
    return await withOrg(async () => {
      const access = requirePipeline(await getAccess());
      const q = await openQuote(access, quoteId);
      const { to, reason } = await checkSend(q);
      return { text: merge(DEFAULT_TEXT, q, await orgName()), to, reason };
    });
  } catch (e) {
    return fail(e, "Could not load the follow-up");
  }
}

/**
 * Text the customer about an open quote. A service message about their own
 * quote, so it carries no opt-out link, but anyone who opted out is skipped.
 * Every attempt is logged in marketing_sends against the quote.
 */
export async function sendQuoteFollowUpAction(quoteId: number, text: string): Promise<Result<{ ok: true }>> {
  try {
    return await withOrg(async () => {
      const access = requirePipeline(await getAccess());
      await assertNotDemoGuest("sending follow-ups");
      const q = await openQuote(access, quoteId);
      const message = merge(String(text ?? ""), q, await orgName()).trim();
      if (!message) throw new Error("Write a message first");
      if (message.length > MAX_FOLLOW_UP) throw new Error(`Keep it to ${MAX_FOLLOW_UP} characters (two SMS). It's ${message.length} now.`);

      const { to, reason } = await checkSend(q);
      if (reason || !to) throw new Error(reason ?? "No phone number");
      const cfg = (await smsConfig(currentOrgId()))!;

      const r = await sendSms(cfg, to, message).catch((err) => ({ ok: false, error: String(err), providerRef: undefined }));
      const error = r.ok ? null : (r.error ?? "failed").slice(0, 300);
      await db.insert(marketingSends).values({
        orgId: currentOrgId(), channel: "sms", quoteId: q.id, contactId: q.contactId!, toAddress: to,
        status: r.ok ? "sent" : "failed", providerId: r.providerRef ?? null, error, sentAt: nowISO(),
      });
      await logAudit({
        action: "send", module: "quotes", recordId: q.id,
        recordLabel: `Follow-up SMS for quote ${q.number}`,
        detail: r.ok ? `To ${to}` : `To ${to}, failed: ${error}`,
      });
      if (!r.ok) throw new Error(`The SMS didn't go through: ${error}`);
      return { ok: true as const };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not send the follow-up");
  }
}
