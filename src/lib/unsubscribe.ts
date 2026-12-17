/** Server-only: turn a signed unsubscribe token (email `/u/`) or short code (SMS `/s/`) into an opt-out. */
import { db, contacts, org, sequenceEnrollments, activities } from "@/db";
import { and, eq } from "drizzle-orm";
import { verifyUnsubscribe, verifyShortOptOut } from "@/lib/unsubscribe-token";
import { unsubscribeSecret } from "@/lib/marketing-mailer";
import { nowISO, todayISO } from "@/lib/money";

interface OptOutHit { orgId: number; contactId: number; consent: string | null; orgName: string }

export async function lookupUnsubscribe(token: string) {
  const ids = verifyUnsubscribe(token, unsubscribeSecret());
  if (!ids) return null;
  const [row] = await db.select({ contactId: contacts.id, consent: contacts.marketingConsent, email: contacts.email, orgName: org.name })
    .from(contacts).innerJoin(org, eq(org.id, contacts.orgId))
    .where(and(eq(contacts.orgId, ids.orgId), eq(contacts.id, ids.contactId)));
  return row ? { ...ids, ...row } : null;
}

/** The short SMS code carries only the contact id: the org comes from the contact row, never the request. */
export async function lookupShortOptOut(code: string): Promise<OptOutHit | null> {
  const contactId = verifyShortOptOut(code, unsubscribeSecret());
  if (contactId == null) return null;
  const [row] = await db.select({ orgId: contacts.orgId, contactId: contacts.id, consent: contacts.marketingConsent, orgName: org.name })
    .from(contacts).innerJoin(org, eq(org.id, contacts.orgId))
    .where(eq(contacts.id, contactId));
  return row ?? null;
}

/** Opt the contact out of all marketing (email and SMS) and stop their follow-ups. Idempotent. */
async function optOut(hit: OptOutHit, note: string): Promise<void> {
  if (hit.consent === "opted_out") return;
  const now = nowISO();
  await db.update(contacts).set({ marketingConsent: "opted_out", marketingConsentAt: now })
    .where(and(eq(contacts.orgId, hit.orgId), eq(contacts.id, hit.contactId)));
  await db.update(sequenceEnrollments).set({ status: "stopped" })
    .where(and(eq(sequenceEnrollments.orgId, hit.orgId), eq(sequenceEnrollments.contactId, hit.contactId), eq(sequenceEnrollments.status, "active")));
  await db.insert(activities).values({ orgId: hit.orgId, contactId: hit.contactId, kind: "note", content: note, date: todayISO(), createdAt: now });
}

export async function applyUnsubscribe(token: string): Promise<{ ok: boolean; orgName?: string }> {
  const hit = await lookupUnsubscribe(token);
  if (!hit) return { ok: false };
  await optOut(hit, "Unsubscribed from marketing using the link in an email.");
  return { ok: true, orgName: hit.orgName };
}

export async function applyShortOptOut(code: string): Promise<{ ok: boolean; orgName?: string }> {
  const hit = await lookupShortOptOut(code);
  if (!hit) return { ok: false };
  await optOut(hit, "Opted out of marketing using the link in a text.");
  return { ok: true, orgName: hit.orgName };
}
