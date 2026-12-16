/**
 * Marketing SMS: counting parts, the cost check and the opt-out line.
 * Pure and client-safe (no database, no crypto), so the composer can count
 * live and the server can check the same numbers.
 */
import { applyMerge } from "@/lib/email-marketing";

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

/** As long as a real `/s/<code>` link (5-character id), for counting before links exist. */
export const OPT_OUT_PLACEHOLDER = "zenobooks.co.ke/s/zzzzz.AAAAAAAA";

/** "412 people × 2 parts = 824 SMS", plus the cost when a price per SMS is set. */
export function costLine(people: number, parts: number, pricePerSmsCents: number | null): { sms: number; cents: number | null } {
  const sms = people * parts;
  return { sms, cents: pricePerSmsCents == null ? null : sms * pricePerSmsCents };
}
