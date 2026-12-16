"use server";

/**
 * Marketing SMS campaigns: save, count, test, then send in resumable batches.
 *
 * Start claims the draft (draft → sending) and writes one `pending`
 * recipient row per person. The page then calls `sendSmsBatchAction` until
 * the campaign leaves `sending`. Each call claims up to SMS_BATCH pending rows
 * by moving them to `sending` in one UPDATE … RETURNING (FOR UPDATE SKIP
 * LOCKED), so two tabs pressing Send or Resume never text anyone twice. A row
 * is marked `sending` before the provider is called, so a retried batch can't
 * send it again: a row stuck in `sending` for 5 minutes becomes `unknown`
 * and is never retried.
 */
import { db, campaigns, campaignRecipients, contacts, customerGroups, marketingCampaigns, marketingSends, promoCodes, smsSettings } from "@/db";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { withOrg, currentOrgId, getOrg } from "@/lib/org";
import { getAccess, type Access } from "@/lib/access";
import { assertNotDemoGuest } from "@/lib/demo";
import { logAudit } from "@/lib/audit";
import { nowISO } from "@/lib/money";
import { getUser } from "@/lib/supabase/server";
import { unfilledFields } from "@/lib/email-marketing";
import { SEGMENTS } from "@/lib/marketing-data";
import { unsubscribeSecret } from "@/lib/marketing-mailer";
import { appOrigin } from "@/lib/receipts/tokens";
import { getOrgSmsConfig, sendSms, normalizeKePhone, type SmsResult } from "@/lib/sms";
import { loadSmsAudience, optedOutPhones, type SmsAudienceType } from "@/lib/sms-audience";
import { signShortOptOut } from "@/lib/unsubscribe-token";
import {
  smsParts, worstCase, withOptOut, campaignStatusAfterBatch, renderForRecipient,
  SMS_BATCH, MAX_SMS_PARTS, type SmsRecipientCounts,
} from "@/lib/sms-marketing";

type Result<T = object> = ({ error?: undefined } & T) | { error: string };
const fail = (e: unknown, fallback: string) => ({ error: e instanceof Error ? e.message : fallback });

const AUDIENCE_TYPES: SmsAudienceType[] = ["all", "group", "segment", "open_quote"];
/** A row left in `sending` this long was cut off mid-call; it becomes `unknown`. */
const STALE_SENDING_MS = 5 * 60 * 1000;
/** Recipient rows per insert at start. */
const INSERT_CHUNK = 500;
const NOT_SET_UP = "SMS isn't set up. Add your Advanta details under Settings → SMS first.";

async function access(): Promise<Access> {
  const a = await getAccess();
  if (!a?.perms.has("campaigns")) throw new Error("You don't have access to SMS campaigns");
  return a;
}
async function guard(what: string): Promise<Access> {
  const a = await access();
  await assertNotDemoGuest(what);
  return a;
}
const done = () => {
  revalidatePath("/marketing", "layout");
  revalidatePath("/marketing/sms");
};

/** The host opt-out links use, without the scheme, e.g. `zenobooks.co.ke`. */
async function optOutHost(): Promise<string> {
  const origin = await appOrigin();
  return origin.replace(/^https?:\/\//, "") || "zenobooks.co.ke";
}
/** A link as long as a real one on this host (5-character contact id), for counting parts. */
const sampleLink = (host: string) => `${host}/s/zzzzz.AAAAAAAA`;

/** The price per SMS is a money figure: only people who may see money get it. */
const seesMoney = (a: Access) => a.perms.has("financials") || a.perms.has("marketing_financials");

async function smsPrice(orgId: number): Promise<number | null> {
  const [row] = await db.select({ price: smsSettings.pricePerSmsCents }).from(smsSettings).where(eq(smsSettings.orgId, orgId));
  return row?.price ?? null;
}

// ── Validation ──────────────────────────────────────────────────────────────

export interface SmsCampaignInput {
  name: string;
  message: string;
  audienceType: SmsAudienceType;
  audienceKey: string | null;
  marketingCampaignId: number | null;
  promoCodeId: number | null;
}

async function validate(input: SmsCampaignInput) {
  const orgId = currentOrgId();
  const name = input.name.trim();
  if (!name) throw new Error("Give the campaign a name");
  const message = input.message.trim();
  if (!message) throw new Error("Write the message to send");
  if (!AUDIENCE_TYPES.includes(input.audienceType)) throw new Error("Pick who it goes to");
  let groupId: number | null = null;
  if (input.audienceType === "group") {
    const [g] = await db.select({ id: customerGroups.id }).from(customerGroups)
      .where(and(eq(customerGroups.orgId, orgId), eq(customerGroups.id, Number(input.audienceKey) || 0)));
    if (!g) throw new Error("Pick a customer group");
    groupId = g.id;
  }
  if (input.audienceType === "segment" && input.audienceKey !== "win_back" && !SEGMENTS.some((s) => s.key === input.audienceKey)) throw new Error("Pick a segment");
  if (input.marketingCampaignId) {
    const [c] = await db.select({ id: marketingCampaigns.id }).from(marketingCampaigns)
      .where(and(eq(marketingCampaigns.orgId, orgId), eq(marketingCampaigns.id, input.marketingCampaignId)));
    if (!c) throw new Error("Campaign not found");
  }
  let promoCode: string | null = null;
  if (input.promoCodeId) {
    const [p] = await db.select({ code: promoCodes.code }).from(promoCodes)
      .where(and(eq(promoCodes.orgId, orgId), eq(promoCodes.id, input.promoCodeId)));
    if (!p) throw new Error("Promo code not found");
    promoCode = p.code;
  }
  const missing = unfilledFields(message, { promoCode });
  if (missing.length) throw new Error(`The text uses ${missing.join(", ")} but no promo code is picked`);
  const business = (await getOrg()).name;
  const parts = smsParts(withOptOut(worstCase(message, { business, promoCode }), sampleLink(await optOutHost())));
  if (parts > MAX_SMS_PARTS) throw new Error(`With the opt-out link this text can run to ${parts} SMS. Keep it to ${MAX_SMS_PARTS}.`);
  return {
    values: {
      name: name.slice(0, 120), message,
      audienceType: input.audienceType,
      audienceKey: groupId ? String(groupId) : input.audienceType === "segment" ? input.audienceKey : null,
      // Old reports read group_id, so keep it filled for group audiences.
      groupId,
      marketingCampaignId: input.marketingCampaignId || null,
      promoCodeId: input.promoCodeId || null,
    },
    promoCode, business,
  };
}

// ── Drafts ──────────────────────────────────────────────────────────────────

export async function saveSmsCampaignAction(input: SmsCampaignInput, id?: number): Promise<Result<{ id: number }>> {
  try {
    return await withOrg(async () => {
      const a = await guard("save an SMS campaign");
      const orgId = currentOrgId();
      const { values } = await validate(input);
      if (id) {
        const res = await db.update(campaigns).set(values)
          .where(and(eq(campaigns.orgId, orgId), eq(campaigns.id, id), eq(campaigns.status, "draft"))).returning({ id: campaigns.id });
        if (!res.length) throw new Error("Only drafts can be edited");
      } else {
        [{ id }] = await db.insert(campaigns).values({ orgId, ...values, status: "draft", createdByMemberId: a.memberId, createdAt: nowISO() })
          .returning({ id: campaigns.id });
        await logAudit({ action: "create", module: "campaigns", recordId: id, recordLabel: values.name });
      }
      done();
      return { id: id! };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not save the SMS campaign");
  }
}

export async function deleteSmsDraftAction(id: number): Promise<Result> {
  try {
    return await withOrg(async () => {
      await guard("delete an SMS draft");
      const res = await db.delete(campaigns)
        .where(and(eq(campaigns.orgId, currentOrgId()), eq(campaigns.id, id), eq(campaigns.status, "draft"))).returning({ id: campaigns.id });
      if (!res.length) throw new Error("Only drafts can be deleted");
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not delete the draft");
  }
}

/**
 * How many people an audience reaches and why the rest are left out, the
 * price per SMS, and a sample opt-out link as long as the real ones on this
 * host so the composer counts parts exactly as the server checks them.
 */
export async function smsAudienceCountAction(type: SmsAudienceType, key: string | null): Promise<Result<{
  count: number; optedOut: number; noPhone: number; duplicatePhone: number; pricePerSmsCents: number | null; optOutSample: string;
}>> {
  try {
    return await withOrg(async () => {
      const a = await access();
      if (!AUDIENCE_TYPES.includes(type)) throw new Error("Pick who it goes to");
      const orgId = currentOrgId();
      const { recipients, optedOut, noPhone, duplicatePhone } = await loadSmsAudience(orgId, type, key);
      return {
        count: recipients.length, optedOut, noPhone, duplicatePhone,
        pricePerSmsCents: seesMoney(a) ? await smsPrice(orgId) : null,
        optOutSample: sampleLink(await optOutHost()),
      };
    });
  } catch (e) {
    return fail(e, "Could not count the audience");
  }
}

/**
 * What the composer needs before any audience is picked, without counting
 * one: a sample opt-out link as long as the real ones on this host (so parts
 * are counted as the server checks them), the price per SMS (null unless
 * this person may see money), and the number to prefill for "Send a test":
 * the phone on their sign-in account, if it's a Kenyan mobile. Members have
 * no phone of their own in Zeno, so that is often null.
 */
export async function smsComposerDefaultsAction(): Promise<Result<{ optOutSample: string; pricePerSmsCents: number | null; testPhone: string | null }>> {
  try {
    return await withOrg(async () => {
      const a = await access();
      const [host, price, user] = await Promise.all([optOutHost(), seesMoney(a) ? smsPrice(currentOrgId()) : null, getUser()]);
      return { optOutSample: sampleLink(host), pricePerSmsCents: price, testPhone: user?.phone ? normalizeKePhone(user.phone) : null };
    });
  } catch (e) {
    return fail(e, "Could not load the SMS composer");
  }
}

/**
 * Text the draft to a number the person types. No send limit: a test costs
 * the org's own SMS credit and needs the campaigns permission. The opt-out
 * link is a same-length sample that opts nobody out.
 */
export async function sendTestSmsAction(input: SmsCampaignInput, to: string): Promise<Result<{ to: string }>> {
  try {
    return await withOrg(async () => {
      const a = await guard("send a test SMS");
      const phone = normalizeKePhone(to ?? "");
      if (!phone) throw new Error("Enter a Kenyan mobile number like 0712 345 678");
      const cfg = await getOrgSmsConfig(currentOrgId());
      if (!cfg) throw new Error(NOT_SET_UP);
      const { values, promoCode, business } = await validate(input);
      // Rendered exactly as a real recipient's text would be.
      const rendered = renderForRecipient(values.message, { name: a.memberName || "Test", business, promoCode, link: sampleLink(await optOutHost()) });
      if ("error" in rendered) throw new Error(rendered.error);
      const res = await sendSms(cfg, phone, rendered.text);
      if (!res.ok) throw new Error(`The test didn't send: ${res.error ?? "unknown error"}`);
      return { to: phone };
    });
  } catch (e) {
    return fail(e, "Could not send the test");
  }
}

// ── Sending ─────────────────────────────────────────────────────────────────

/** Claim the draft, snapshot the price and fix the recipients as `pending` rows. */
export async function startSmsCampaignAction(id: number): Promise<Result<{ total: number }>> {
  try {
    return await withOrg(async () => {
      const a = await guard("send an SMS campaign");
      const orgId = currentOrgId();
      if (!(await getOrgSmsConfig(orgId))) throw new Error(NOT_SET_UP);
      const [c] = await db.select().from(campaigns).where(and(eq(campaigns.orgId, orgId), eq(campaigns.id, id)));
      if (!c) throw new Error("Campaign not found");
      if (c.status !== "draft") throw new Error("This campaign has already been sent");
      // Drafts from the old SMS page kept the group only in group_id.
      const audienceKey = c.audienceKey ?? (c.audienceType === "group" && c.groupId ? String(c.groupId) : null);
      const { values } = await validate({ ...c, audienceType: c.audienceType as SmsAudienceType, audienceKey });
      const { recipients, optedOut } = await loadSmsAudience(orgId, values.audienceType, values.audienceKey);
      if (recipients.length === 0) throw new Error("Nobody in this audience can be texted");
      const price = await smsPrice(orgId);

      await db.transaction(async (tx) => {
        // Claim first so a double click (or a second tab) can't start it twice.
        const claimed = await tx.update(campaigns)
          .set({ status: "sending", pricePerSmsCents: price, recipientCount: recipients.length, optedOutCount: optedOut, successCount: 0, failureCount: 0 })
          .where(and(eq(campaigns.orgId, orgId), eq(campaigns.id, id), eq(campaigns.status, "draft")))
          .returning({ id: campaigns.id });
        if (!claimed.length) throw new Error("This campaign is already being sent");
        for (let i = 0; i < recipients.length; i += INSERT_CHUNK) {
          await tx.insert(campaignRecipients).values(recipients.slice(i, i + INSERT_CHUNK).map((r) => ({
            campaignId: id, contactId: r.contactId, contactName: r.name, phone: r.phone, status: "pending",
          }))).onConflictDoNothing();
        }
      });
      await logAudit({ action: "update", module: "campaigns", recordId: id, recordLabel: c.name, detail: `Sending to ${recipients.length} (by ${a.memberName})` });
      done();
      return { total: recipients.length };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not start the send");
  }
}

async function recipientCounts(campaignId: number): Promise<SmsRecipientCounts> {
  const rows = await db.select({ status: campaignRecipients.status, n: sql<number>`count(*)::int` })
    .from(campaignRecipients).where(eq(campaignRecipients.campaignId, campaignId)).groupBy(campaignRecipients.status);
  const c: SmsRecipientCounts = { pending: 0, sending: 0, sent: 0, failed: 0, unknown: 0 };
  for (const r of rows) if (r.status in c) c[r.status as keyof SmsRecipientCounts] = Number(r.n);
  return c;
}

/**
 * Send the next batch of a campaign that's sending, and report progress.
 * The page keeps calling while `status` is "sending"; `claimed: 0` with
 * `sending > 0` means another tab is mid-batch, so wait a moment and ask again.
 */
export async function sendSmsBatchAction(id: number): Promise<Result<{
  sent: number; failed: number; pending: number; sending: number; unknown: number; claimed: number; status: string;
}>> {
  try {
    return await withOrg(async () => {
      const a = await guard("send an SMS campaign");
      const orgId = currentOrgId();
      const [c] = await db.select().from(campaigns).where(and(eq(campaigns.orgId, orgId), eq(campaigns.id, id)));
      if (!c) throw new Error("Campaign not found");
      if (c.status === "draft") throw new Error("This campaign hasn't been started");
      let claimed = 0;

      if (c.status === "sending") {
        const cfg = await getOrgSmsConfig(orgId);
        if (!cfg) throw new Error(NOT_SET_UP);
        let promoCode: string | null = null;
        if (c.promoCodeId) {
          const [p] = await db.select({ code: promoCodes.code }).from(promoCodes).where(and(eq(promoCodes.orgId, orgId), eq(promoCodes.id, c.promoCodeId)));
          if (!p) throw new Error("This campaign's promo code was deleted, so the rest can't be sent");
          promoCode = p.code;
        }
        const business = (await getOrg()).name;
        const host = await optOutHost();
        const secret = unsubscribeSecret();

        // 1. A row left `sending` for 5 minutes was cut off mid-call. It may
        //    have been delivered, so it becomes `unknown` and is never retried.
        //    sent_at holds the claim time while a row is `sending`.
        const stale = new Date(Date.now() - STALE_SENDING_MS).toISOString();
        await db.update(campaignRecipients).set({ status: "unknown", error: "Stopped mid-send; it may have been delivered" })
          .where(and(eq(campaignRecipients.campaignId, id), eq(campaignRecipients.status, "sending"), lt(campaignRecipients.sentAt, stale)));

        // 2. Claim the next pending rows. SKIP LOCKED plus the status recheck
        //    means a row another tab is claiming is never claimed here too.
        const claimedAt = nowISO();
        const rows = (await db.execute(sql`
          UPDATE campaign_recipients SET status = 'sending', sent_at = ${claimedAt}
          WHERE status = 'pending' AND id IN (
            SELECT id FROM campaign_recipients
            WHERE campaign_id = ${id} AND status = 'pending'
            ORDER BY id LIMIT ${SMS_BATCH}
            FOR UPDATE SKIP LOCKED
          )
          RETURNING id, contact_id, contact_name, phone
        `)) as unknown as { id: number; contact_id: number; contact_name: string | null; phone: string }[];
        claimed = rows.length;

        if (rows.length) {
          // 3. Recheck consent now: someone may have opted out (or been
          //    archived) since the send started. Their rows fail unsent.
          const [current, blocked] = await Promise.all([
            db.select({ id: contacts.id, consent: contacts.marketingConsent, archived: contacts.archived }).from(contacts)
              .where(and(eq(contacts.orgId, orgId), inArray(contacts.id, rows.map((r) => r.contact_id)))),
            optedOutPhones(orgId),
          ]);
          const byId = new Map(current.map((x) => [x.id, x]));

          // 4. Render each text (falling back to "there" when a name would
          //    make it too long or UCS-2), then send in parallel.
          type Outcome = { status: "sent" | "failed" | "unknown"; error: string | null; providerId: string | null; attempted: boolean };
          const outcomes = await Promise.all(rows.map(async (r): Promise<Outcome> => {
            const now = byId.get(r.contact_id);
            if (!now || now.archived) return { status: "failed", error: "Contact removed before sending", providerId: null, attempted: false };
            if (now.consent === "opted_out" || blocked.has(r.phone)) return { status: "failed", error: "Opted out before sending", providerId: null, attempted: false };
            const rendered = renderForRecipient(c.message, {
              name: r.contact_name ?? "", business, promoCode, link: `${host}/s/${signShortOptOut(r.contact_id, secret)}`,
            });
            if ("error" in rendered) return { status: "failed", error: rendered.error, providerId: null, attempted: false };
            let res: SmsResult;
            try {
              res = await sendSms(cfg, r.phone, rendered.text);
            } catch (err) {
              res = { ok: false, error: err instanceof Error ? err.message : "Send failed" };
            }
            if (res.ok) return { status: "sent", error: null, providerId: res.providerRef ?? null, attempted: true };
            if (res.uncertain) return { status: "unknown", error: `No answer from the SMS provider; it may have been delivered (${res.error ?? "timed out"})`, providerId: null, attempted: true };
            return { status: "failed", error: res.error ?? "Send failed", providerId: null, attempted: true };
          }));

          // 5. Record every outcome in one transaction: the recipient rows,
          //    plus a marketing_sends row for each text that went to the
          //    provider and got an answer (sent or failed). Skipped rows and
          //    unknowns get none.
          const now = nowISO();
          await db.transaction(async (tx) => {
            for (let i = 0; i < rows.length; i++) {
              await tx.update(campaignRecipients)
                .set({ status: outcomes[i].status, sentAt: now, error: outcomes[i].error })
                .where(and(eq(campaignRecipients.id, rows[i].id), inArray(campaignRecipients.status, ["sending", "unknown"])));
            }
            const logged = rows.flatMap((r, i) => {
              const o = outcomes[i];
              if (!o.attempted || o.status === "unknown") return [];
              return [{
                orgId, channel: "sms", smsCampaignId: id, contactId: r.contact_id, toAddress: r.phone,
                status: o.status, providerId: o.providerId, error: o.error, sentAt: now,
              }];
            });
            if (logged.length) await tx.insert(marketingSends).values(logged);
          });
        }
      }

      // 6. Update the counts; finish once nothing is pending or being sent.
      const counts = await recipientCounts(id);
      let status = c.status;
      if (c.status === "sending") {
        const next = campaignStatusAfterBatch(counts);
        const patch: Partial<typeof campaigns.$inferInsert> = { successCount: counts.sent, failureCount: counts.failed };
        if (next !== "sending") {
          // Only the call that moves it out of `sending` finishes it.
          const fin = await db.update(campaigns).set({ ...patch, status: next, sentAt: nowISO() })
            .where(and(eq(campaigns.orgId, orgId), eq(campaigns.id, id), eq(campaigns.status, "sending"))).returning({ id: campaigns.id });
          if (fin.length) {
            await logAudit({
              action: "update", module: "campaigns", recordId: id, recordLabel: c.name,
              detail: `Sent to ${counts.sent}${counts.failed ? `, ${counts.failed} failed` : ""}${counts.unknown ? `, ${counts.unknown} unknown` : ""} (by ${a.memberName})`,
            });
            done();
          }
          status = next;
        } else {
          await db.update(campaigns).set(patch).where(and(eq(campaigns.orgId, orgId), eq(campaigns.id, id), eq(campaigns.status, "sending")));
        }
      }
      return { sent: counts.sent, failed: counts.failed, pending: counts.pending, sending: counts.sending, unknown: counts.unknown, claimed, status };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not send the next batch");
  }
}
