/**
 * Kenyan phone numbers. Pure and client-safe (no database), so pure modules
 * such as sms-marketing.ts can use it.
 */

/** Kenyan MSISDN → 2547XXXXXXXX / 2541XXXXXXXX. Returns null if not a valid KE mobile. */
export function normalizeKePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  let n = digits;
  if (n.startsWith("0")) n = "254" + n.slice(1);
  else if (n.startsWith("7") || n.startsWith("1")) n = "254" + n;
  if (!/^254(7|1)\d{8}$/.test(n)) return null;
  return n;
}
