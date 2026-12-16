import Link from "next/link";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, marketingSequences, sequenceSteps, sequenceEnrollments } from "@/db";
import { desc, eq, sql } from "drizzle-orm";
import { triggerOf, SEQUENCE_TEMPLATES } from "@/lib/sequences";
import { marketingAccess } from "../../shared";
import { primaryBtn } from "../../social/shared";
import { EmailNav } from "../shared";

export const dynamic = "force-dynamic";

export default async function SequencesPage() {
  const { access } = await marketingAccess();
  const { seqs, steps, counts } = await withOrg(async () => ({
    seqs: await db.select().from(marketingSequences).where(eq(marketingSequences.orgId, access.orgId)).orderBy(desc(marketingSequences.active), desc(marketingSequences.id)),
    steps: await db.select({ sequenceId: sequenceSteps.sequenceId, channel: sequenceSteps.channel, delayDays: sequenceSteps.delayDays }).from(sequenceSteps).where(eq(sequenceSteps.orgId, access.orgId)).orderBy(sequenceSteps.stepOrder),
    counts: await db.select({ sequenceId: sequenceEnrollments.sequenceId, status: sequenceEnrollments.status, n: sql<number>`count(*)::int` })
      .from(sequenceEnrollments).where(eq(sequenceEnrollments.orgId, access.orgId)).groupBy(sequenceEnrollments.sequenceId, sequenceEnrollments.status),
  }));
  const count = (id: number, status: string) => counts.find((c) => c.sequenceId === id && c.status === status)?.n ?? 0;

  return (
    <>
      <PageHeader title="Automatic follow-ups" subtitle="Messages that go out by themselves when something happens: a new lead, a first order, a customer going quiet." action={<Link href="/marketing/email/sequences/new" className={primaryBtn}>New follow-up</Link>} />
      <EmailNav active="/marketing/email/sequences" />
      {seqs.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {SEQUENCE_TEMPLATES.map((t) => (
            <Link key={t.key} href={`/marketing/email/sequences/new?template=${t.key}`} className="card p-5 hover:border-[var(--color-ink-400)] transition-colors">
              <div className="text-[14px] font-semibold">{t.name}</div>
              <div className="text-[12px] text-[var(--color-ink-500)] mt-1">{triggerOf(t.trigger)?.label}</div>
              <div className="text-[12px] text-[var(--color-ink-600)] mt-3">{t.steps.map((s) => `Day ${s.delayDays} ${s.channel === "sms" ? "SMS" : "email"}`).join(" → ")}</div>
              <div className="text-[12px] font-medium mt-3">Start from this →</div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead>
              <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                <th className="text-left font-semibold px-4 py-3">Follow-up</th>
                <th className="text-left font-semibold px-4 py-3">Messages</th>
                <th className="text-right font-semibold px-4 py-3">In it now</th>
                <th className="text-right font-semibold px-4 py-3">Finished</th>
                <th className="text-right font-semibold px-4 py-3">Left early</th>
              </tr>
            </thead>
            <tbody>
              {seqs.map((s) => (
                <tr key={s.id} className="hairline-t">
                  <td className="px-4 py-3">
                    <Link href={`/marketing/email/sequences/${s.id}`} className="font-medium hover:underline">{s.name}</Link>
                    <span className={`ml-2 text-[11px] rounded-full px-1.5 py-0.5 ${s.active ? "bg-[color-mix(in_srgb,var(--color-good)_15%,transparent)] text-[var(--color-good)]" : "bg-[var(--color-ink-100)] text-[var(--color-ink-500)]"}`}>{s.active ? "On" : "Off"}</span>
                    <div className="text-[11.5px] text-[var(--color-ink-400)]">{triggerOf(s.trigger)?.label}</div>
                  </td>
                  <td className="px-4 py-3 text-[12px] text-[var(--color-ink-600)]">{steps.filter((x) => x.sequenceId === s.id).map((x) => `Day ${x.delayDays} ${x.channel === "sms" ? "SMS" : "email"}`).join(" → ")}</td>
                  <td className="px-4 py-3 text-right tnum">{count(s.id, "active")}</td>
                  <td className="px-4 py-3 text-right tnum">{count(s.id, "done")}</td>
                  <td className="px-4 py-3 text-right tnum">{count(s.id, "stopped")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[11.5px] text-[var(--color-ink-400)] mt-3">Follow-ups run once a day, in the morning. “Left early” includes people who bought (the goal) and people who opted out.</p>
    </>
  );
}
