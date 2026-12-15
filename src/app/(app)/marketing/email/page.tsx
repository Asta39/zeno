import Link from "next/link";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, emailCampaigns, customerGroups } from "@/db";
import { desc, eq } from "drizzle-orm";
import { SEGMENTS } from "@/lib/marketing-data";
import { marketingAccess } from "../shared";
import { primaryBtn } from "../social/shared";
import { EmailNav, DomainBanner, audienceLabel } from "./shared";

export const dynamic = "force-dynamic";

export default async function EmailPage() {
  const { access } = await marketingAccess();
  const { rows, groups } = await withOrg(async () => ({
    rows: await db.select().from(emailCampaigns).where(eq(emailCampaigns.orgId, access.orgId)).orderBy(desc(emailCampaigns.id)),
    groups: await db.select({ id: customerGroups.id, name: customerGroups.name }).from(customerGroups).where(eq(customerGroups.orgId, access.orgId)),
  }));
  const o = access.orgRow;
  return (
    <>
      <PageHeader title="Email" subtitle="Offers and news to customers who agreed to hear from you, from your own address." action={<Link href="/marketing/email/new" className={primaryBtn}>New email</Link>} />
      <EmailNav active="/marketing/email" />
      <DomainBanner status={o.emailDomainStatus} domain={o.emailDomain} />
      {rows.length === 0 ? (
        <div className="card p-8 text-center">
          <div className="text-[15px] font-semibold">No emails yet</div>
          <p className="text-[13px] text-[var(--color-ink-500)] mt-1 max-w-md mx-auto">Write one offer, send it to a segment like Win-back, and see who bought within 14 days. Only people who ticked “send me offers” get marketing email.</p>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[720px] text-[13px]">
            <thead>
              <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                <th className="text-left font-semibold px-4 py-3">Email</th>
                <th className="text-left font-semibold px-4 py-3">Audience</th>
                <th className="text-left font-semibold px-4 py-3">Status</th>
                <th className="text-right font-semibold px-4 py-3">Sent</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="hairline-t">
                  <td className="px-4 py-3">
                    <Link href={`/marketing/email/${r.id}`} className="font-medium hover:underline">{r.name}</Link>
                    {r.subjectB && <span className="ml-2 text-[11px] rounded-full bg-[var(--color-ink-100)] px-1.5 py-0.5">A/B</span>}
                    {r.name !== r.subject && <div className="text-[11.5px] text-[var(--color-ink-400)] truncate max-w-[360px]">{r.subject}</div>}
                  </td>
                  <td className="px-4 py-3 text-[var(--color-ink-600)]">{audienceLabel(r.audienceType, r.audienceKey, groups, SEGMENTS)}</td>
                  <td className="px-4 py-3">{r.status === "sent" ? `Sent ${r.sentAt?.slice(0, 10)}` : r.status === "sending" ? "Sending…" : "Draft"}</td>
                  <td className="px-4 py-3 text-right tnum">{r.status === "draft" ? "—" : `${r.sentCount.toLocaleString("en-KE")}${r.failedCount ? ` (${r.failedCount} failed)` : ""}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
