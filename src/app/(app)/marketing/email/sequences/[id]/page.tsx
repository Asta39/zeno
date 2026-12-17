import Link from "next/link";
import { notFound } from "next/navigation";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, marketingSequences, sequenceSteps, sequenceEnrollments, marketingSends, contacts } from "@/db";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { triggerOf } from "@/lib/sequences";
import { marketingAccess, Tile } from "../../../shared";
import { EmailNav, DomainBanner } from "../../shared";
import { loadEmailOptions } from "../../load";
import { sampleOptOutLink } from "@/lib/sms-marketing";
import { optOutHost } from "@/lib/sms-opt-out";
import { SequenceEditor, SequenceControls, StopEnrollment } from "../SequenceForms";

export const dynamic = "force-dynamic";

export default async function SequencePage(props: { params: Promise<{ id: string }> }) {
  const id = Number((await props.params).id);
  if (!Number.isInteger(id)) notFound();
  const { access } = await marketingAccess();
  const data = await withOrg(async () => {
    const [s] = await db.select().from(marketingSequences).where(and(eq(marketingSequences.orgId, access.orgId), eq(marketingSequences.id, id)));
    if (!s) return null;
    const steps = await db.select().from(sequenceSteps).where(and(eq(sequenceSteps.orgId, access.orgId), eq(sequenceSteps.sequenceId, id))).orderBy(asc(sequenceSteps.stepOrder));
    const [sends, people, opts] = await Promise.all([
      steps.length
        ? db.select({ stepId: marketingSends.sequenceStepId, status: marketingSends.status, n: sql<number>`count(*)::int` }).from(marketingSends)
            .where(and(eq(marketingSends.orgId, access.orgId), inArray(marketingSends.sequenceStepId, steps.map((x) => x.id)))).groupBy(marketingSends.sequenceStepId, marketingSends.status)
        : Promise.resolve([]),
      db.select({ id: sequenceEnrollments.id, contactId: contacts.id, name: contacts.displayName, enrolledAt: sequenceEnrollments.enrolledAt, nextStep: sequenceEnrollments.nextStep, nextDue: sequenceEnrollments.nextDue, status: sequenceEnrollments.status })
        .from(sequenceEnrollments).innerJoin(contacts, eq(contacts.id, sequenceEnrollments.contactId))
        .where(and(eq(sequenceEnrollments.orgId, access.orgId), eq(sequenceEnrollments.sequenceId, id))).orderBy(desc(sequenceEnrollments.id)).limit(100),
      loadEmailOptions(access.orgId),
    ]);
    return { s, steps, sends, people, opts };
  });
  if (!data) notFound();
  const { s, steps, sends, people, opts } = data;
  // SMS steps are counted with an opt-out link as long as the real ones on this host.
  const optOutSample = sampleOptOutLink(await optOutHost());
  const n = (stepId: number, status: string) => sends.find((x) => x.stepId === stepId && x.status === status)?.n ?? 0;
  const usesEmail = steps.some((x) => x.channel === "email");
  const inNow = people.filter((p) => p.status === "active").length;

  return (
    <>
      <PageHeader title={s.name} subtitle={`${triggerOf(s.trigger)?.label ?? s.trigger} · ${s.active ? `On since ${s.activatedAt?.slice(0, 10)}` : "Off"}`} action={<SequenceControls id={s.id} active={s.active} />} />
      <EmailNav active="/marketing/email/sequences" />
      {usesEmail && <DomainBanner status={access.orgRow.emailDomainStatus} domain={access.orgRow.emailDomain} />}
      {steps.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
          <Tile label="In it now" value={String(inNow)} />
          {steps.map((x, i) => (
            <Tile key={x.id} label={`Message ${i + 1} · Day ${x.delayDays} ${x.channel === "sms" ? "SMS" : "email"}`} value={n(x.id, "sent").toLocaleString("en-KE")}
              sub={(n(x.id, "failed") || n(x.id, "unknown") || n(x.id, "skipped")) ? <span className="text-[12px] text-[var(--color-ink-500)]">{[n(x.id, "failed") && `${n(x.id, "failed")} failed`, n(x.id, "unknown") && `${n(x.id, "unknown")} no answer`, n(x.id, "skipped") && `${n(x.id, "skipped")} skipped`].filter(Boolean).join(", ")}</span> : <span className="text-[12px] text-[var(--color-ink-500)]">sent</span>} />
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-5 items-start">
        <SequenceEditor
          business={access.orgRow.name}
          optOutSample={optOutSample}
          locked={s.active}
          campaigns={opts.campaigns.filter((c) => c.status !== "done" || c.id === s.marketingCampaignId)}
          promos={opts.promos}
          initial={{ id: s.id, name: s.name, trigger: s.trigger, marketingCampaignId: s.marketingCampaignId, promoCodeId: s.promoCodeId, steps: steps.map((x) => ({ channel: x.channel as "email" | "sms", delayDays: x.delayDays, subject: x.subject, body: x.body })) }}
        />
        <div className="card">
          <div className="px-4 py-3 text-[13px] font-semibold">People</div>
          {people.length === 0 ? (
            <p className="px-4 pb-4 text-[12.5px] text-[var(--color-ink-500)]">{s.active ? "Nobody yet. People join in the daily run." : "Turn it on to start."}</p>
          ) : (
            <ul className="divide-y divide-[var(--color-ink-100)] text-[13px] max-h-[520px] overflow-auto">
              {people.map((p) => (
                <li key={p.id} className="px-4 py-2.5 flex items-start gap-2">
                  <div className="flex-1 min-w-0">
                    <Link href={`/contacts/${p.contactId}`} className="font-medium hover:underline">{p.name}</Link>
                    <div className="text-[11.5px] text-[var(--color-ink-400)]">
                      Joined {p.enrolledAt} · {p.status === "active" ? `next: message ${p.nextStep + 1} on ${p.nextDue}` : p.status === "done" ? "got every message" : "left early"}
                    </div>
                  </div>
                  {p.status === "active" && <StopEnrollment id={p.id} />}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {s.active && <p className="text-[11.5px] text-[var(--color-ink-400)] mt-3">While it's on, you can edit messages but not the trigger. Edits apply to the next messages people get.</p>}
    </>
  );
}
