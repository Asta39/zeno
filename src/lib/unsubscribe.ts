/** Server-only: turn a signed unsubscribe token into an opt-out. */
import { db, contacts, org, sequenceEnrollments, activities } from "@/db";
import { and, eq } from "drizzle-orm";
import { verifyUnsubscribe } from "@/lib/unsubscribe-token";
import { unsubscribeSecret } from "@/lib/marketing-mailer";
import { nowISO, todayISO } from "@/lib/money";

export async function lookupUnsubscribe(token: string) {
  const ids = verifyUnsubscribe(token, unsubscribeSecret());
  if (!ids) return null;
  const [row] = await db.select({ contactId: contacts.id, consent: contacts.marketingConsent, email: contacts.email, orgName: org.name })
    .from(contacts).innerJoin(org, eq(org.id, contacts.orgId))
    .where(and(eq(contacts.orgId, ids.orgId), eq(contacts.id, ids.contactId)));
  return row ? { ...ids, ...row } : null;
}

/** Opt the contact out of all marketing (email and SMS) and stop their follow-ups. Idempotent. */
export async function applyUnsubscribe(token: string): Promise<{ ok: boolean; orgName?: string }> {
  const hit = await lookupUnsubscribe(token);
  if (!hit) return { ok: false };
  if (hit.consent !== "opted_out") {
    const now = nowISO();
    await db.update(contacts).set({ marketingConsent: "opted_out", marketingConsentAt: now })
      .where(and(eq(contacts.orgId, hit.orgId), eq(contacts.id, hit.contactId)));
    await db.update(sequenceEnrollments).set({ status: "stopped" })
      .where(and(eq(sequenceEnrollments.orgId, hit.orgId), eq(sequenceEnrollments.contactId, hit.contactId), eq(sequenceEnrollments.status, "active")));
    await db.insert(activities).values({ orgId: hit.orgId, contactId: hit.contactId, kind: "note", content: "Unsubscribed from marketing using the link in an email.", date: todayISO(), createdAt: now });
  }
  return { ok: true, orgName: hit.orgName };
}
