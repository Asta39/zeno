/**
 * Marketing SMS: counting parts, the cost check and the opt-out line.
 * Pure and client-safe (no database, no crypto), so the composer can count
 * live and the server can check the same numbers.
 */
import { applyMerge } from "@/lib/email-marketing";
import { normalizeKePhone } from "@/lib/sms/phone";
import type { SmsResult } from "@/lib/sms";
import { followedUpRecently, quoteColumn } from "@/lib/deals-board";

/** GSM 03.38 default alphabet (one septet each). ESC itself isn't typeable, so it's left out. */
const GSM_BASIC = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?" +
    "¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
);
/** GSM 03.38 extension table: sent as ESC + char, so two septets each. */
const GSM_EXTENDED = new Set("\f^{}\\[~]|€");

/** True when every character fits the GSM-7 alphabet (basic or extension table). */
export function isGsm7(text: string): boolean {
  for (const ch of text) if (!GSM_BASIC.has(ch) && !GSM_EXTENDED.has(ch)) return false;
  return true;
}

/**
 * Pack characters into parts. A character never straddles two parts: an
 * extension pair (ESC + char) or a UTF-16 surrogate pair moves whole to the next.
 */
function pack(widths: number[], single: number, multi: number): number {
  const total = widths.reduce((s, w) => s + w, 0);
  if (total === 0) return 0;
  if (total <= single) return 1;
  let parts = 1;
  let used = 0;
  for (const w of widths) {
    if (used + w > multi) { parts++; used = 0; }
    used += w;
  }
  return parts;
}

/**
 * How many SMS one text costs. GSM-7: 160 in one part, 153 per part after
 * that (extension characters such as € { } [ ] count as two). Anything else
 * (curly quotes, emoji…) is UCS-2: 70 in one part, 67 per part, counting
 * UTF-16 units, so an emoji counts as two. "" → 0.
 */
export function smsParts(text: string): number {
  const chars = Array.from(text);
  if (isGsm7(text)) return pack(chars.map((c) => (GSM_EXTENDED.has(c) ? 2 : 1)), 160, 153);
  return pack(chars.map((c) => c.length), 70, 67);
}

/** A long but ordinary name: {first_name} → "Christopher" (11), {name} → 19 characters. */
const WORST_NAME = "Christopher Kariuki";

/** The text with merge fields at their longest likely length, for counting before sending. */
export function worstCase(body: string, v: { business: string; promoCode: string | null }): string {
  return applyMerge(body, { name: WORST_NAME, business: v.business, promoCode: v.promoCode });
}

/** Every marketing SMS ends with its opt-out link on its own line. */
export function withOptOut(text: string, link: string): string {
  return `${text}\nOpt out: ${link}`;
}

/** A link as long as a real `/s/<code>` one on this host (5-character contact id), for counting parts. */
export const sampleOptOutLink = (host: string) => `${host}/s/zzzzz.AAAAAAAA`;

/** As long as a real `/s/<code>` link (5-character id), for counting before links exist. */
export const OPT_OUT_PLACEHOLDER = sampleOptOutLink("zenobooks.co.ke");

/** "412 people × 2 parts = 824 SMS", plus the cost when a price per SMS is set. */
export function costLine(people: number, parts: number, pricePerSmsCents: number | null): { sms: number; cents: number | null } {
  const sms = people * parts;
  return { sms, cents: pricePerSmsCents == null ? null : sms * pricePerSmsCents };
}

/** One person a marketing SMS goes to. `phone` is normalised: 2547… or 2541… */
export interface SmsRecipient { contactId: number; name: string; phone: string }

export interface TextableResult {
  recipients: SmsRecipient[];
  /** Contacts who opted out of marketing (whatever their phone), plus contacts
   *  whose number an opted-out contact also holds. */
  optedOut: number;
  /** Contacts with no valid Kenyan mobile: blank, landline or malformed. */
  noPhone: number;
  /** Textable contacts left out because a lower-id contact has the same number. */
  duplicatePhone: number;
}

/**
 * Who of these contacts can get a marketing SMS. Only `opted_out` is skipped
 * (`unknown` and `granted` are both texted), along with any contact whose
 * number an opted-out contact holds (one in these rows, or in
 * `blockedPhones`: normalised numbers of opted-out contacts anywhere in the
 * org), then anyone without a valid Kenyan mobile. One text per number: when contacts share a number, the one
 * with the lowest id gets it and the rest count as `duplicatePhone`.
 * Each contact lands in exactly one of the four buckets.
 */
export function textable(
  rows: { id: number; name: string; phone: string | null; consent: string }[],
  blockedPhones?: ReadonlySet<string>,
): TextableResult {
  const out: TextableResult = { recipients: [], optedOut: 0, noPhone: 0, duplicatePhone: 0 };
  const norm = (p: string | null) => (p ? normalizeKePhone(p) : null);
  // A number any opted-out contact holds is never texted, even through
  // another contact record that shares it, inside these rows or not.
  const blocked = new Set<string>(blockedPhones);
  for (const r of rows) {
    const phone = r.consent === "opted_out" ? norm(r.phone) : null;
    if (phone) blocked.add(phone);
  }
  const seen = new Set<string>();
  for (const r of [...rows].sort((a, b) => a.id - b.id)) {
    if (r.consent === "opted_out") { out.optedOut++; continue; }
    const phone = norm(r.phone);
    if (!phone) { out.noPhone++; continue; }
    if (blocked.has(phone)) { out.optedOut++; continue; }
    if (seen.has(phone)) { out.duplicatePhone++; continue; }
    seen.add(phone);
    out.recipients.push({ contactId: r.id, name: r.name, phone });
  }
  return out;
}

/**
 * How to record one send. A timeout means the provider may already have the
 * text, so it's `unknown`: never `failed`, which would let it be sent again.
 */
export function sendStatus(r: SmsResult): "sent" | "failed" | "unknown" {
  return r.ok ? "sent" : r.uncertain ? "unknown" : "failed";
}

/**
 * Who the "open quote" audience reaches: customers with a quote in the Deals
 * board's Quote sent column today (open, not past its valid-until date),
 * minus anyone followed up about one of those quotes in the last NUDGE_DAYS
 * (manually or by a sequence), so a promo doesn't land on top of a follow-up.
 * `lastFollowUpOn` maps quote id → Nairobi date of its last follow-up.
 */
export function openQuoteContacts(
  quotes: { id: number; contactId: number; date: string; status: string; validUntil: string | null }[],
  lastFollowUpOn: ReadonlyMap<number, string>,
  today: string,
): number[] {
  const waiting = new Set<number>();
  const nudged = new Set<number>();
  for (const q of quotes) {
    // Only status and validUntil decide an open quote's column; the rest is filler.
    const placed = quoteColumn({
      id: q.id, number: "", contactId: q.contactId, contactName: "", date: q.date, validUntil: q.validUntil,
      status: q.status, decidedAt: null, netCents: 0, campaignId: null, ownerIds: [], invoice: null,
    }, today);
    if (placed?.column !== "sent") continue;
    waiting.add(q.contactId);
    if (followedUpRecently(lastFollowUpOn.get(q.id) ?? null, today)) nudged.add(q.contactId);
  }
  return [...waiting].filter((id) => !nudged.has(id));
}

/** Recipients one `sendSmsBatchAction` call claims and texts. */
export const SMS_BATCH = 20;
/** Longest marketing text, in parts, with merge fields at their longest and the opt-out line. */
export const MAX_SMS_PARTS = 3;

export type SmsRecipientCounts = { pending: number; sending: number; sent: number; failed: number; unknown: number };

/**
 * A campaign's status from its recipient rows. Still `sending` while any row
 * is pending or being sent. Then `failed` only when nothing was sent and
 * something failed; `unknown` rows (a send that stalled mid-call) may have
 * been delivered, so they don't make it a failure.
 */
export function campaignStatusAfterBatch(c: SmsRecipientCounts): "sending" | "sent" | "failed" {
  if (c.pending > 0 || c.sending > 0) return "sending";
  if (c.sent === 0 && c.failed > 0) return "failed";
  return "sent";
}

/** Stands in for a name that would make one person's text too long or UCS-2. */
const FALLBACK_NAME = "there";

/**
 * One person's text: the template merged with their name, plus their opt-out
 * line. If their name pushes it past MAX_SMS_PARTS, or turns a GSM-7 text
 * into UCS-2 (O’Brien, Zoë: each part then holds far fewer characters), the
 * name becomes "there". Still too long after that → an error, never a send.
 */
export function renderForRecipient(
  template: string,
  v: { name: string; business: string; promoCode: string | null; link: string },
): { text: string } | { error: string } {
  const render = (name: string) => withOptOut(applyMerge(template, { name, business: v.business, promoCode: v.promoCode }), v.link);
  const templateGsm = isGsm7(withOptOut(worstCase(template, v), v.link));
  const fits = (text: string) => smsParts(text) <= MAX_SMS_PARTS && (!templateGsm || isGsm7(text));
  const text = render(v.name);
  if (fits(text)) return { text };
  const plain = render(FALLBACK_NAME);
  if (smsParts(plain) <= MAX_SMS_PARTS) return { text: plain };
  return { error: "Message too long for this contact" };
}
