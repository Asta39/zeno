"use server";

import { db, marketingSequences, sequenceSteps, sequenceEnrollments, marketingSends, marketingCampaigns, promoCodes } from "@/db";
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { withOrg, currentOrgId, getOrg } from "@/lib/org";
import { getAccess } from "@/lib/access";
import { assertNotDemoGuest } from "@/lib/demo";
import { logAudit } from "@/lib/audit";
import { nowISO } from "@/lib/money";
import { getOrgSmsConfig } from "@/lib/sms";
import { senderFor } from "@/lib/marketing-mailer";
import { triggerOf, validateSteps, quoteFieldMisused, type StepInput } from "@/lib/sequences";
import { unfilledFields } from "@/lib/email-marketing";
import { sampleOptOutLink } from "@/lib/sms-marketing";
import { optOutHost } from "@/lib/sms-opt-out";

type Result<T = object> = ({ error?: undefined } & T) | { error: string };
const fail = (e: unknown, fallback: string) => ({ error: e instanceof Error ? e.message : fallback });

async function guard(what: string) {
  const access = await getAccess();
  if (!access?.perms.has("marketing")) throw new Error("You don't have access to Marketing");
  await assertNotDemoGuest(what);
  return access;
}
const done = () => revalidatePath("/marketing/email/sequences", "layout");

export interface SequenceInput {
  id?: number;
  name: string;
  trigger: string;
  marketingCampaignId: number | null;
  promoCodeId: number | null;
  steps: StepInput[];
}

export async function saveSequenceAction(input: SequenceInput): Promise<Result<{ id: number }>> {
  try {
    return await withOrg(async () => {
      await guard("save a follow-up");
      const orgId = currentOrgId();
      const name = input.name.trim();
      if (!name) throw new Error("Give it a name");
      if (!triggerOf(input.trigger)) throw new Error("Pick what starts it");
      const steps = input.steps.map((s) => ({ ...s, delayDays: Math.round(Number(s.delayDays)), subject: s.channel === "email" ? s.subject?.trim() || null : null, body: s.body.trim() }));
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
      // SMS steps are counted as they'll go out: merge fields at their longest, plus the opt-out link.
      const sms = { business: (await getOrg()).name, promoCode, link: sampleOptOutLink(await optOutHost()) };
      const bad = validateSteps(steps, sms) ?? quoteFieldMisused(input.trigger, steps);
      if (bad) throw new Error(bad);
      const missing = unfilledFields(steps.map((s) => `${s.subject ?? ""} ${s.body}`).join(" "), { promoCode });
      if (missing.length) throw new Error(`A message uses ${missing.join(", ")} but no promo code is picked`);

      return await db.transaction(async (tx) => {
        const values = { name: name.slice(0, 120), trigger: input.trigger, marketingCampaignId: input.marketingCampaignId || null, promoCodeId: input.promoCodeId || null };
        let id = input.id;
        if (id) {
          // Enrolments were made under the old trigger (quote follow-ups carry a quote): don't change what started them.
          const [cur] = await tx.select({ trigger: marketingSequences.trigger }).from(marketingSequences).where(and(eq(marketingSequences.orgId, orgId), eq(marketingSequences.id, id)));
          if (cur && cur.trigger !== input.trigger) {
            const [someone] = await tx.select({ id: sequenceEnrollments.id }).from(sequenceEnrollments).where(and(eq(sequenceEnrollments.orgId, orgId), eq(sequenceEnrollments.sequenceId, id))).limit(1);
            if (someone) throw new Error("This sequence already has people in it. Make a new one to use a different trigger.");
          }
          const res = await tx.update(marketingSequences).set(values).where(and(eq(marketingSequences.orgId, orgId), eq(marketingSequences.id, id))).returning({ id: marketingSequences.id, active: marketingSequences.active });
          if (!res.length) throw new Error("Follow-up not found");
          // Existing steps keep their ids (and their send history) in order; extras are added or removed.
          const old = await tx.select({ id: sequenceSteps.id }).from(sequenceSteps).where(and(eq(sequenceSteps.orgId, orgId), eq(sequenceSteps.sequenceId, id))).orderBy(sequenceSteps.stepOrder);
          for (const [i, s] of steps.entries()) {
            if (old[i]) await tx.update(sequenceSteps).set({ stepOrder: i, delayDays: s.delayDays, channel: s.channel, subject: s.subject, body: s.body }).where(eq(sequenceSteps.id, old[i].id));
            else await tx.insert(sequenceSteps).values({ orgId, sequenceId: id, stepOrder: i, delayDays: s.delayDays, channel: s.channel, subject: s.subject, body: s.body });
          }
          const extra = old.slice(steps.length).map((s) => s.id);
          if (extra.length) await tx.delete(sequenceSteps).where(inArray(sequenceSteps.id, extra));
          if (res[0].active) await checkCanRun(steps);
        } else {
          [{ id }] = await tx.insert(marketingSequences).values({ orgId, ...values, active: false, createdAt: nowISO() }).returning({ id: marketingSequences.id });
          await tx.insert(sequenceSteps).values(steps.map((s, i) => ({ orgId, sequenceId: id!, stepOrder: i, delayDays: s.delayDays, channel: s.channel, subject: s.subject, body: s.body })));
        }
        done();
        return { id: id! };
      });
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not save the follow-up");
  }
}

/** A follow-up can only run if every channel it uses is set up. */
async function checkCanRun(steps: { channel: string }[]) {
  const o = await getOrg();
  if (steps.some((s) => s.channel === "email") && !senderFor(o)) throw new Error("It has email messages, so verify your sending domain first (Email → Sending domain)");
  if (steps.some((s) => s.channel === "sms") && !(await getOrgSmsConfig(o.id))) throw new Error("It has SMS messages, so set up SMS first (Settings → SMS)");
}

export async function setSequenceActiveAction(id: number, active: boolean): Promise<Result> {
  try {
    return await withOrg(async () => {
      const access = await guard(active ? "turn on a follow-up" : "turn off a follow-up");
      const orgId = currentOrgId();
      const [s] = await db.select().from(marketingSequences).where(and(eq(marketingSequences.orgId, orgId), eq(marketingSequences.id, id)));
      if (!s) throw new Error("Follow-up not found");
      if (active) {
        const steps = await db.select({ channel: sequenceSteps.channel }).from(sequenceSteps).where(and(eq(sequenceSteps.orgId, orgId), eq(sequenceSteps.sequenceId, id)));
        if (!steps.length) throw new Error("Add at least one message first");
        await checkCanRun(steps);
      }
      // Turning on (again) starts counting from now: nobody from the gap gets caught up in a burst.
      await db.update(marketingSequences).set(active ? { active: true, activatedAt: nowISO() } : { active: false }).where(eq(marketingSequences.id, id));
      await logAudit({ action: "update", module: "marketing", recordId: id, recordLabel: `Follow-up "${s.name}" turned ${active ? "on" : "off"} (by ${access.memberName})` });
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not change the follow-up");
  }
}

/** Remove someone from a follow-up by hand (e.g. they asked to be left alone). */
export async function stopEnrollmentAction(enrollmentId: number): Promise<Result> {
  try {
    return await withOrg(async () => {
      await guard("stop a follow-up");
      const res = await db.update(sequenceEnrollments).set({ status: "stopped", nextDue: null })
        .where(and(eq(sequenceEnrollments.orgId, currentOrgId()), eq(sequenceEnrollments.id, enrollmentId), eq(sequenceEnrollments.status, "active"))).returning({ id: sequenceEnrollments.id });
      if (!res.length) throw new Error("They're no longer in this follow-up");
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not stop it");
  }
}

/** Delete only a follow-up that never sent anything; otherwise turn it off and keep its history. */
export async function deleteSequenceAction(id: number): Promise<Result> {
  try {
    return await withOrg(async () => {
      await guard("delete a follow-up");
      const orgId = currentOrgId();
      const steps = await db.select({ id: sequenceSteps.id }).from(sequenceSteps).where(and(eq(sequenceSteps.orgId, orgId), eq(sequenceSteps.sequenceId, id)));
      if (steps.length) {
        const [sent] = await db.select({ id: marketingSends.id }).from(marketingSends).where(and(eq(marketingSends.orgId, orgId), inArray(marketingSends.sequenceStepId, steps.map((s) => s.id)))).limit(1);
        if (sent) throw new Error("This follow-up has sent messages. Turn it off instead, so its history stays.");
      }
      await db.transaction(async (tx) => {
        await tx.delete(sequenceEnrollments).where(and(eq(sequenceEnrollments.orgId, orgId), eq(sequenceEnrollments.sequenceId, id)));
        await tx.delete(sequenceSteps).where(and(eq(sequenceSteps.orgId, orgId), eq(sequenceSteps.sequenceId, id)));
        await tx.delete(marketingSequences).where(and(eq(marketingSequences.orgId, orgId), eq(marketingSequences.id, id)));
      });
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not delete the follow-up");
  }
}
