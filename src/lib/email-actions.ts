"use server";

import { Resend } from "resend";
import { db, org, emailCampaigns, marketingSends, marketingCampaigns, promoCodes, customerGroups } from "@/db";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { withOrg, currentOrgId, getOrg } from "@/lib/org";
import { getAccess, type Access } from "@/lib/access";
import { assertNotDemoGuest } from "@/lib/demo";
import { logAudit } from "@/lib/audit";
import { nowISO } from "@/lib/money";
import { getUser } from "@/lib/supabase/server";
import { cleanDomain, FREE_MAIL_DOMAINS, isValidEmail, abSplit, unfilledFields } from "@/lib/email-marketing";
import { loadAudience, sendMarketingEmails, senderFor, type AudienceType } from "@/lib/marketing-mailer";
import { SEGMENTS } from "@/lib/marketing-data";

type Result<T = object> = ({ error?: undefined } & T) | { error: string };
const fail = (e: unknown, fallback: string) => ({ error: e instanceof Error ? e.message : fallback });

/** Most a single campaign sends in one go (keeps a send inside the request time limit). */
const MAX_RECIPIENTS = 3000;

async function guard(what: string): Promise<Access> {
  const access = await getAccess();
  if (!access?.perms.has("marketing")) throw new Error("You don't have access to Marketing");
  await assertNotDemoGuest(what);
  return access;
}
const done = () => revalidatePath("/marketing", "layout");
const resend = () => {
  if (!process.env.RESEND_API_KEY) throw new Error("Email isn't configured on the server yet. Ask Zeno support.");
  return new Resend(process.env.RESEND_API_KEY);
};

type DomainRecord = { record: string; name: string; type: string; value: string; status: string; priority?: number; ttl?: string };
const keepRecords = (records: DomainRecord[] | undefined) =>
  JSON.stringify((records ?? []).map((r) => ({ record: r.record, name: r.name, type: r.type, value: r.value, status: r.status, priority: r.priority ?? null })));

// ── Sending domain ──────────────────────────────────────────────────────────

/** Set or change the sending domain and the "from" details. Owner or Settings only. */
export async function saveSendingDomainAction(input: { domain: string; fromName: string; fromLocal: string; replyTo: string | null }): Promise<Result> {
  try {
    return await withOrg(async () => {
      const access = await guard("set up email sending");
      if (!access.isOwner && !access.perms.has("settings")) throw new Error("Only the owner or someone with Settings access can set up the sending domain");
      const o = await getOrg();
      const domain = cleanDomain(input.domain);
      if (!domain) throw new Error("Enter your website's domain, like lunagraphics.co.ke");
      if (FREE_MAIL_DOMAINS.includes(domain)) throw new Error("You can't send from Gmail, Yahoo or similar. Use your own domain, like yourbusiness.co.ke");
      const fromLocal = input.fromLocal.trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9._+-]{0,40}$/.test(fromLocal)) throw new Error("The part before @ can use letters, numbers, dots and dashes");
      const fromName = input.fromName.trim().slice(0, 60) || o.name;
      const replyTo = input.replyTo?.trim().toLowerCase() || null;
      if (replyTo && !isValidEmail(replyTo)) throw new Error("The reply-to address doesn't look right");

      const patch: Partial<typeof org.$inferInsert> = { emailFromName: fromName, emailFromLocal: fromLocal, emailReplyTo: replyTo };
      if (domain !== o.emailDomain) {
        const r = resend();
        if (o.emailDomainId) await r.domains.remove(o.emailDomainId).catch(() => undefined);
        const { data, error } = await r.domains.create({ name: domain });
        if (error || !data) {
          const msg = error?.message ?? "";
          throw new Error(/already|exists|registered/i.test(msg) ? "That domain is already set up for sending elsewhere. Contact Zeno support." : `Couldn't add the domain: ${msg || "unknown error"}`);
        }
        Object.assign(patch, { emailDomain: domain, emailDomainId: data.id, emailDomainStatus: data.status, emailDomainRecords: keepRecords(data.records as DomainRecord[]) });
      }
      await db.update(org).set(patch).where(eq(org.id, o.id));
      await logAudit({ action: "update", module: "marketing", recordId: o.id, recordLabel: `Email sending domain ${domain}` });
      revalidatePath("/marketing/email", "layout");
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not save the sending domain");
  }
}

/** Ask Resend to check the DNS records now, then store what it found. */
export async function checkSendingDomainAction(): Promise<Result<{ status: string }>> {
  try {
    return await withOrg(async () => {
      await guard("check the sending domain");
      const o = await getOrg();
      if (!o.emailDomainId) throw new Error("Add your domain first");
      const r = resend();
      await r.domains.verify(o.emailDomainId).catch(() => undefined);
      const { data, error } = await r.domains.get(o.emailDomainId);
      if (error || !data) throw new Error(`Couldn't check the domain: ${error?.message ?? "unknown error"}`);
      await db.update(org).set({ emailDomainStatus: data.status, emailDomainRecords: keepRecords(data.records as DomainRecord[]) }).where(eq(org.id, o.id));
      revalidatePath("/marketing/email", "layout");
      return { status: data.status };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not check the domain");
  }
}

export async function removeSendingDomainAction(): Promise<Result> {
  try {
    return await withOrg(async () => {
      const access = await guard("remove the sending domain");
      if (!access.isOwner && !access.perms.has("settings")) throw new Error("Only the owner or someone with Settings access can change this");
      const o = await getOrg();
      if (o.emailDomainId) await resend().domains.remove(o.emailDomainId).catch(() => undefined);
      await db.update(org).set({ emailDomain: null, emailDomainId: null, emailDomainStatus: null, emailDomainRecords: null }).where(eq(org.id, o.id));
      await logAudit({ action: "update", module: "marketing", recordId: o.id, recordLabel: "Email sending domain removed" });
      revalidatePath("/marketing/email", "layout");
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not remove the domain");
  }
}

// ── Campaigns ───────────────────────────────────────────────────────────────

export interface EmailCampaignInput {
  id?: number;
  name: string;
  subject: string;
  subjectB: string | null;
  body: string;
  audienceType: AudienceType;
  audienceKey: string | null;
  marketingCampaignId: number | null;
  promoCodeId: number | null;
}

async function validate(input: EmailCampaignInput) {
  const orgId = currentOrgId();
  const name = input.name.trim() || input.subject.trim();
  const subject = input.subject.trim();
  if (!subject) throw new Error("Add a subject line");
  if (subject.length > 150) throw new Error("Keep the subject under 150 characters (under 50 reads best on phones)");
  const subjectB = input.subjectB?.trim() || null;
  if (subjectB && subjectB === subject) throw new Error("Subject B is the same as subject A");
  const body = input.body.trim();
  if (body.length < 20) throw new Error("Write the email (at least a couple of sentences)");
  if (body.length > 20000) throw new Error("That email is very long. Keep it under 20,000 characters.");
  if (!["all", "group", "segment"].includes(input.audienceType)) throw new Error("Pick who it goes to");
  if (input.audienceType === "group") {
    const [g] = await db.select({ id: customerGroups.id }).from(customerGroups).where(and(eq(customerGroups.orgId, orgId), eq(customerGroups.id, Number(input.audienceKey))));
    if (!g) throw new Error("Pick a customer group");
  }
  if (input.audienceType === "segment" && input.audienceKey !== "win_back" && !SEGMENTS.some((s) => s.key === input.audienceKey)) throw new Error("Pick a segment");
  if (input.marketingCampaignId) {
    const [c] = await db.select({ id: marketingCampaigns.id }).from(marketingCampaigns).where(and(eq(marketingCampaigns.orgId, orgId), eq(marketingCampaigns.id, input.marketingCampaignId)));
    if (!c) throw new Error("Campaign not found");
  }
  let promoCode: string | null = null;
  if (input.promoCodeId) {
    const [p] = await db.select({ code: promoCodes.code }).from(promoCodes).where(and(eq(promoCodes.orgId, orgId), eq(promoCodes.id, input.promoCodeId)));
    if (!p) throw new Error("Promo code not found");
    promoCode = p.code;
  }
  const missing = unfilledFields(`${subject} ${subjectB ?? ""} ${body}`, { promoCode });
  if (missing.length) throw new Error(`The email uses ${missing.join(", ")} but no promo code is picked`);
  return {
    name: name.slice(0, 120), subject, subjectB, body,
    audienceType: input.audienceType, audienceKey: input.audienceType === "all" ? null : input.audienceKey,
    marketingCampaignId: input.marketingCampaignId || null, promoCodeId: input.promoCodeId || null, promoCode,
  };
}

export async function saveEmailCampaignAction(input: EmailCampaignInput): Promise<Result<{ id: number }>> {
  try {
    return await withOrg(async () => {
      const access = await guard("save an email");
      const orgId = currentOrgId();
      const { promoCode: _unused, ...values } = await validate(input);
      void _unused;
      let id = input.id;
      if (id) {
        const res = await db.update(emailCampaigns).set(values).where(and(eq(emailCampaigns.orgId, orgId), eq(emailCampaigns.id, id), eq(emailCampaigns.status, "draft"))).returning({ id: emailCampaigns.id });
        if (!res.length) throw new Error("Only drafts can be edited");
      } else {
        [{ id }] = await db.insert(emailCampaigns).values({ orgId, ...values, createdByMemberId: access.memberId, createdAt: nowISO() }).returning({ id: emailCampaigns.id });
      }
      done();
      return { id: id! };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not save the email");
  }
}

export async function deleteEmailDraftAction(id: number): Promise<Result> {
  try {
    return await withOrg(async () => {
      await guard("delete an email draft");
      const res = await db.delete(emailCampaigns).where(and(eq(emailCampaigns.orgId, currentOrgId()), eq(emailCampaigns.id, id), eq(emailCampaigns.status, "draft"))).returning({ id: emailCampaigns.id });
      if (!res.length) throw new Error("Only drafts can be deleted");
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not delete the draft");
  }
}

/** How many people an audience reaches, and why the rest are left out. */
export async function audienceCountAction(type: AudienceType, key: string | null): Promise<Result<{ count: number; noConsent: number; noEmail: number }>> {
  try {
    return await withOrg(async () => {
      await guard("count an audience");
      const { recipients, excluded } = await loadAudience(currentOrgId(), type, key);
      return { count: recipients.length, ...excluded };
    });
  } catch (e) {
    return fail(e, "Could not count the audience");
  }
}

/** Send the draft to yourself (both subjects if it's an A/B test). */
export async function sendTestEmailAction(input: EmailCampaignInput): Promise<Result<{ to: string }>> {
  try {
    return await withOrg(async () => {
      const access = await guard("send a test email");
      const o = await getOrg();
      if (!senderFor(o)) throw new Error("Verify your sending domain first");
      const v = await validate(input);
      const user = await getUser();
      const to = user?.email;
      if (!to) throw new Error("Couldn't find your email address");
      const recipient = { contactId: 0, name: access.memberName || "Test", email: to };
      const emails = [{ recipient, subject: `[Test] ${v.subject}`, body: v.body, promoCode: v.promoCode }];
      if (v.subjectB) emails.push({ recipient, subject: `[Test B] ${v.subjectB}`, body: v.body, promoCode: v.promoCode });
      const res = await sendMarketingEmails(o, emails);
      const bad = res.find((r) => !r.ok);
      if (bad) throw new Error(`The test didn't send: ${bad.error}`);
      return { to };
    });
  } catch (e) {
    return fail(e, "Could not send the test");
  }
}

export async function sendEmailCampaignAction(id: number): Promise<Result<{ sent: number; failed: number }>> {
  try {
    return await withOrg(async () => {
      const access = await guard("send an email campaign");
      const orgId = currentOrgId();
      const o = await getOrg();
      if (!senderFor(o)) throw new Error("Verify your sending domain first");
      const [c] = await db.select().from(emailCampaigns).where(and(eq(emailCampaigns.orgId, orgId), eq(emailCampaigns.id, id)));
      if (!c) throw new Error("Email not found");
      if (c.status !== "draft") throw new Error("This email has already been sent");
      const v = await validate({ ...c, audienceType: c.audienceType as AudienceType });
      const { recipients } = await loadAudience(orgId, v.audienceType, v.audienceKey);
      if (recipients.length === 0) throw new Error("Nobody in this audience has agreed to marketing and has an email address");
      if (recipients.length > MAX_RECIPIENTS) throw new Error(`This audience has ${recipients.length.toLocaleString("en-KE")} people; one send can reach up to ${MAX_RECIPIENTS.toLocaleString("en-KE")}. Pick a smaller group or segment.`);

      // Claim the draft first so a double-click can't send twice.
      const claimed = await db.update(emailCampaigns).set({ status: "sending", recipients: recipients.length })
        .where(and(eq(emailCampaigns.orgId, orgId), eq(emailCampaigns.id, id), eq(emailCampaigns.status, "draft"))).returning({ id: emailCampaigns.id });
      if (!claimed.length) throw new Error("This email is already being sent");

      const split = v.subjectB ? abSplit(recipients, id * 7919 + recipients.length) : recipients.map((item) => ({ item, variant: "A" as const }));
      let outcomes;
      try {
        outcomes = await sendMarketingEmails(o, split.map((s) => ({ recipient: s.item, subject: s.variant === "B" ? v.subjectB! : v.subject, body: v.body, promoCode: v.promoCode })));
      } catch (err) {
        // Nothing went out: put it back to draft so it can be fixed and sent.
        await db.update(emailCampaigns).set({ status: "draft" }).where(and(eq(emailCampaigns.orgId, orgId), eq(emailCampaigns.id, id)));
        throw err;
      }
      const variantOf = new Map(split.map((s) => [s.item.contactId, s.variant]));
      const now = nowISO();
      for (let i = 0; i < outcomes.length; i += 500) {
        await db.insert(marketingSends).values(outcomes.slice(i, i + 500).map((r) => ({
          orgId, channel: "email", emailCampaignId: id, contactId: r.contactId, toAddress: r.to,
          variant: v.subjectB ? variantOf.get(r.contactId) ?? "A" : null, status: r.ok ? "sent" : "failed",
          providerId: r.providerId, error: r.error, sentAt: now,
        })));
      }
      const sent = outcomes.filter((r) => r.ok).length;
      const failed = outcomes.length - sent;
      await db.update(emailCampaigns).set({ status: "sent", sentCount: sent, failedCount: failed, sentAt: now }).where(and(eq(emailCampaigns.orgId, orgId), eq(emailCampaigns.id, id)));
      await logAudit({ action: "update", module: "marketing", recordId: id, recordLabel: `Email "${c.name}" sent to ${sent}${failed ? `, ${failed} failed` : ""} (by ${access.memberName})` });
      done();
      return { sent, failed };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not send the email");
  }
}
