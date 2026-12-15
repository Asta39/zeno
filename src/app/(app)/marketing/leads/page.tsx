import Link from "next/link";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, leadForms, leadFormSubmissions } from "@/db";
import { desc, eq } from "drizzle-orm";
import { todayISO } from "@/lib/money";
import { appOrigin } from "@/lib/receipts/tokens";
import { marketingAccess } from "../shared";
import { primaryBtn } from "../social/shared";
import { LeadsNav, daysAgo } from "./shared";
import { ActiveToggle, CopyUrl } from "./LeadForms";

export const dynamic = "force-dynamic";

export default async function LeadFormsPage() {
  const { access } = await marketingAccess();
  const today = todayISO();
  const since = daysAgo(today, 30);
  const origin = await appOrigin();
  const { forms, subs } = await withOrg(async () => ({
    forms: await db.select().from(leadForms).where(eq(leadForms.orgId, access.orgId)).orderBy(desc(leadForms.active), desc(leadForms.id)),
    subs: await db.select({ formId: leadFormSubmissions.formId, newContact: leadFormSubmissions.newContact, createdAt: leadFormSubmissions.createdAt })
      .from(leadFormSubmissions).where(eq(leadFormSubmissions.orgId, access.orgId)),
  }));
  const slug = access.orgRow.portalSlug;
  const stat = (id: number) => {
    const mine = subs.filter((s) => s.formId === id);
    return { total: mine.length, recent: mine.filter((s) => s.createdAt.slice(0, 10) >= since).length, newLeads: mine.filter((s) => s.newContact).length };
  };

  return (
    <>
      <PageHeader title="Leads" subtitle="Sign-up forms, tracked links and your link-in-bio page. Every sign-up becomes a contact with its source filled in." action={<Link href="/marketing/leads/forms/new" className={primaryBtn}>New form</Link>} />
      <LeadsNav active="/marketing/leads" />
      {forms.length === 0 ? (
        <div className="card p-8 text-center">
          <div className="text-[15px] font-semibold">No forms yet</div>
          <p className="text-[13px] text-[var(--color-ink-500)] mt-1 max-w-md mx-auto">A form is a public page people fill in from your bio, a post, a QR code or an ad. Each sign-up lands in Contacts with where they came from, ready for a follow-up.</p>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead>
              <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                <th className="text-left font-semibold px-4 py-3">Form</th>
                <th className="text-right font-semibold px-4 py-3">Sign-ups, 30 days</th>
                <th className="text-right font-semibold px-4 py-3">All time</th>
                <th className="text-right font-semibold px-4 py-3">New contacts</th>
                <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {forms.map((f) => {
                const s = stat(f.id);
                const url = slug ? `${origin}/p/${slug}/f/${f.slug}` : null;
                return (
                  <tr key={f.id} className={`hairline-t ${f.active ? "" : "text-[var(--color-ink-400)]"}`}>
                    <td className="px-4 py-3">
                      <Link href={`/marketing/leads/forms/${f.id}`} className="font-medium hover:underline">{f.title}</Link>
                      {!f.active && <span className="ml-2 text-[11px]">off</span>}
                      {url && <div className="text-[11.5px] text-[var(--color-ink-400)] break-all">{url.replace(/^https?:\/\//, "")}</div>}
                    </td>
                    <td className="px-4 py-3 text-right tnum">{s.recent}</td>
                    <td className="px-4 py-3 text-right tnum">{s.total}</td>
                    <td className="px-4 py-3 text-right tnum">{s.newLeads}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-3">
                      {url && f.active && <a href={url} target="_blank" rel="noopener noreferrer" className="text-[12px] text-[var(--color-ink-500)] hover:underline">Open</a>}
                      {url && <CopyUrl url={url} />}
                      <ActiveToggle id={f.id} active={f.active} kind="form" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[11.5px] text-[var(--color-ink-400)] mt-3">Share a form through a tracked link to see which post, poster or bio sent each sign-up.</p>
    </>
  );
}
