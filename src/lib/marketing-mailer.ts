/**
 * Server-only: sends marketing email through Resend from the org's own
 * verified domain, with one-click unsubscribe headers. Shared by email
 * campaigns and the daily follow-up sequences job.
 */
import { Resend } from "resend";
import { db, org, contacts, contactGroupMemberships } from "@/db";
import { and, eq, inArray } from "drizzle-orm";
import { renderEmail, applyMerge, isValidEmail, type MergeValues } from "@/lib/email-marketing";
import { signUnsubscribe } from "@/lib/unsubscribe-token";
import { loadMarketingData, segmentCustomers, WIN_BACK, type SegmentKey } from "@/lib/marketing-data";
import { todayISO } from "@/lib/money";

type OrgRow = typeof org.$inferSelect;

export function unsubscribeSecret(): string {
  const s = process.env.MARKETING_UNSUBSCRIBE_SECRET || process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!s) throw new Error("Email sending isn't set up on the server (no signing secret)");
  return s;
}

export function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "https://zenobooks.co.ke").replace(/\/$/, "");
}

/** Marketing email only goes out from a verified domain of the org's own. */
export function senderFor(o: OrgRow): { from: string; replyTo: string | undefined } | null {
  if (o.emailDomainStatus !== "verified" || !o.emailDomain) return null;
  const local = (o.emailFromLocal || "hello").replace(/[^a-z0-9._+-]/gi, "") || "hello";
  const name = (o.emailFromName || o.name || "").replace(/["<>\r\n]/g, "").trim();
  return { from: name ? `${name} <${local}@${o.emailDomain}>` : `${local}@${o.emailDomain}`, replyTo: o.emailReplyTo || undefined };
}

export interface Recipient { contactId: number; name: string; email: string }

export interface OutgoingEmail { recipient: Recipient; subject: string; body: string; promoCode: string | null }

export interface SendOutcome { contactId: number; to: string; ok: boolean; providerId: string | null; error: string | null }

let client: Resend | null = null;
const resend = () => {
  if (!process.env.RESEND_API_KEY) throw new Error("Email isn't configured on the server (RESEND_API_KEY)");
  return (client ??= new Resend(process.env.RESEND_API_KEY));
};

/** Send in batches of 100 (Resend's batch limit). Returns one outcome per email. */
export async function sendMarketingEmails(o: OrgRow, emails: OutgoingEmail[]): Promise<SendOutcome[]> {
  const sender = senderFor(o);
  if (!sender) throw new Error("Verify your email domain first (Marketing → Email → Sending domain)");
  const secret = unsubscribeSecret();
  const base = appUrl();
  const out: SendOutcome[] = [];
  for (let i = 0; i < emails.length; i += 100) {
    const chunk = emails.slice(i, i + 100);
    const payload = chunk.map((e) => {
      const token = signUnsubscribe(o.id, e.recipient.contactId, secret);
      const merge: MergeValues = { name: e.recipient.name, business: o.name, promoCode: e.promoCode };
      const { html, text } = renderEmail({ body: e.body, merge, businessName: o.name, logoUrl: o.logoUrl, unsubscribeUrl: `${base}/u/${token}`, footerAddress: o.address || null });
      return {
        from: sender.from,
        replyTo: sender.replyTo,
        to: e.recipient.email,
        subject: applyMerge(e.subject, merge).slice(0, 200),
        html,
        text,
        headers: {
          "List-Unsubscribe": `<${base}/api/unsubscribe/${token}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      };
    });
    try {
      const { data, error } = await resend().batch.send(payload);
      if (error) throw new Error(error.message);
      const ids = data?.data ?? [];
      chunk.forEach((e, k) => out.push({ contactId: e.recipient.contactId, to: e.recipient.email, ok: true, providerId: ids[k]?.id ?? null, error: null }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Send failed";
      chunk.forEach((e) => out.push({ contactId: e.recipient.contactId, to: e.recipient.email, ok: false, providerId: null, error: msg.slice(0, 300) }));
    }
  }
  return out;
}

export type AudienceType = "all" | "group" | "segment";

/**
 * The contact ids a group or segment audience narrows to, or null for
 * everyone. Shared by email and SMS; the caller still applies its own
 * customer, archive and consent rules. A segment reads the current org
 * (call inside withOrg).
 */
export async function audienceContactIds(orgId: number, type: AudienceType, key: string | null): Promise<number[] | null> {
  if (type === "group") {
    const gid = Number(key);
    if (!gid) throw new Error("Pick a customer group");
    return (await db.select({ id: contactGroupMemberships.contactId }).from(contactGroupMemberships)
      .where(and(eq(contactGroupMemberships.orgId, orgId), eq(contactGroupMemberships.groupId, gid)))).map((r) => r.id);
  }
  if (type === "segment") {
    const data = await loadMarketingData(todayISO());
    const segs = segmentCustomers(data, todayISO());
    const wanted: SegmentKey[] = key === "win_back" ? WIN_BACK : [key as SegmentKey];
    return segs.filter((m) => wanted.includes(m.segment)).map((m) => m.contact.id);
  }
  return null;
}

/**
 * Who an email campaign goes to: customers who agreed to marketing and have
 * a usable email, narrowed to a group or a segment. Never opted-out or unknown.
 */
export async function loadAudience(orgId: number, type: AudienceType, key: string | null): Promise<{ recipients: Recipient[]; excluded: { noConsent: number; noEmail: number } }> {
  const ids = await audienceContactIds(orgId, type, key);
  if (ids && ids.length === 0) return { recipients: [], excluded: { noConsent: 0, noEmail: 0 } };
  const rows = await db.select({ id: contacts.id, name: contacts.displayName, email: contacts.email, consent: contacts.marketingConsent })
    .from(contacts)
    .where(and(eq(contacts.orgId, orgId), eq(contacts.archived, false), inArray(contacts.kind, ["customer", "both"]), ids ? inArray(contacts.id, ids) : undefined));
  const seen = new Set<string>();
  const recipients: Recipient[] = [];
  let noConsent = 0, noEmail = 0;
  for (const r of rows) {
    if (r.consent !== "granted") { noConsent++; continue; }
    const email = (r.email ?? "").trim().toLowerCase();
    if (!email || !isValidEmail(email)) { noEmail++; continue; }
    if (seen.has(email)) continue; // one email per address, even if two contacts share it
    seen.add(email);
    recipients.push({ contactId: r.id, name: r.name, email });
  }
  return { recipients, excluded: { noConsent, noEmail } };
}
