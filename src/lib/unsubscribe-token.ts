/** Signed unsubscribe tokens (server only: uses Node crypto). */
import { createHmac, timingSafeEqual } from "crypto";

const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** `<org>.<contact>.<signature>`: the link is the proof, so no login is needed to opt out. */
export function signUnsubscribe(orgId: number, contactId: number, secret: string): string {
  const payload = `${orgId}.${contactId}`;
  const sig = b64url(createHmac("sha256", `unsubscribe:${secret}`).update(payload).digest()).slice(0, 22);
  return `${payload}.${sig}`;
}

export function verifyUnsubscribe(token: string, secret: string): { orgId: number; contactId: number } | null {
  const m = /^(\d{1,9})\.(\d{1,10})\.([A-Za-z0-9_-]{22})$/.exec(token);
  if (!m) return null;
  const expected = signUnsubscribe(Number(m[1]), Number(m[2]), secret).split(".")[2];
  const a = Buffer.from(m[3]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return { orgId: Number(m[1]), contactId: Number(m[2]) };
}


/**
 * Short opt-out code for SMS links (`/s/<code>`): `<contact id in base 36>.<8-char signature>`,
 * about 30 characters as a full link. The contact id finds the org, so no table is needed.
 */
export function signShortOptOut(contactId: number, secret: string): string {
  const id = contactId.toString(36);
  const sig = b64url(createHmac("sha256", `optout:${secret}`).update(id).digest()).slice(0, 8);
  return `${id}.${sig}`;
}

/** The contact id, or null if the code is malformed or its signature doesn't match. */
export function verifyShortOptOut(code: string, secret: string): number | null {
  const m = /^([1-9a-z][0-9a-z]{0,9})\.([A-Za-z0-9_-]{8})$/.exec(code);
  if (!m) return null;
  const contactId = parseInt(m[1], 36);
  if (!Number.isSafeInteger(contactId) || contactId < 1) return null;
  const expected = signShortOptOut(contactId, secret).split(".")[1];
  const a = Buffer.from(m[2]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return contactId;
}
