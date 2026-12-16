/**
 * Server-only: who a marketing SMS campaign goes to. Customers (not archived)
 * narrowed to everyone, a group, a segment or those with an open quote, then
 * `textable` drops opted-out contacts (and any number an opted-out contact
 * anywhere in the org holds), invalid phones and repeated numbers.
 *
 * Campaigns are org-wide, like email: Data Segregation doesn't narrow the
 * audience. Call inside withOrg (segments read the current org).
 */
import "server-only";
import { db, contacts, documents } from "@/db";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { audienceContactIds } from "@/lib/marketing-mailer";
import { quoteColumn, type BoardQuote } from "@/lib/deals-board";
import { nairobiDateISO } from "@/lib/timezone";
import { textable, type TextableResult } from "@/lib/sms-marketing";
import { normalizeKePhone } from "@/lib/sms/phone";

export type SmsAudienceType = "all" | "group" | "segment" | "open_quote";
export type { SmsRecipient } from "@/lib/sms-marketing";

/**
 * Customers with at least one quote in the Deals board's "Quote sent" column
 * today: open and not past its valid-until date (Nairobi calendar day).
 */
async function openQuoteContactIds(orgId: number): Promise<number[]> {
  const today = nairobiDateISO();
  const rows = await db
    .select({ id: documents.id, contactId: documents.contactId, date: documents.date, validUntil: documents.dueDate, status: documents.status })
    .from(documents)
    .where(and(
      eq(documents.orgId, orgId), eq(documents.type, "quote"), eq(documents.isTemplate, false),
      eq(documents.status, "open"), isNotNull(documents.contactId),
    ));
  const ids = new Set<number>();
  for (const r of rows) {
    // Only status and validUntil decide an open quote's column; the rest is filler.
    const q: BoardQuote = {
      id: r.id, number: "", contactId: r.contactId!, contactName: "", date: r.date, validUntil: r.validUntil,
      status: r.status, decidedAt: null, netCents: 0, campaignId: null, ownerIds: [], invoice: null,
    };
    if (quoteColumn(q, today)?.column === "sent") ids.add(r.contactId!);
  }
  return [...ids];
}

/**
 * Normalised phones of every contact in the org who opted out, whatever their
 * kind, archived or not. No SMS of any kind goes to these numbers, whichever
 * contact record holds them.
 */
export async function optedOutPhones(orgId: number): Promise<Set<string>> {
  const rows = await db
    .select({ phone: contacts.phone })
    .from(contacts)
    .where(and(eq(contacts.orgId, orgId), eq(contacts.marketingConsent, "opted_out"), isNotNull(contacts.phone)));
  const out = new Set<string>();
  for (const r of rows) {
    const phone = r.phone ? normalizeKePhone(r.phone) : null;
    if (phone) out.add(phone);
  }
  return out;
}

export async function loadSmsAudience(orgId: number, type: SmsAudienceType, key: string | null): Promise<TextableResult> {
  const ids = type === "open_quote" ? await openQuoteContactIds(orgId) : await audienceContactIds(orgId, type, key);
  if (ids && ids.length === 0) return { recipients: [], optedOut: 0, noPhone: 0, duplicatePhone: 0 };
  const [rows, blocked] = await Promise.all([
    db
      .select({ id: contacts.id, name: contacts.displayName, phone: contacts.phone, consent: contacts.marketingConsent })
      .from(contacts)
      .where(and(
        eq(contacts.orgId, orgId), eq(contacts.archived, false), inArray(contacts.kind, ["customer", "both"]),
        ids ? inArray(contacts.id, ids) : undefined,
      ))
      .orderBy(contacts.id),
    optedOutPhones(orgId),
  ]);
  return textable(rows, blocked);
}
