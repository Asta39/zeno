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

