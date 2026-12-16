import Link from "next/link";
import { notFound } from "next/navigation";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, leadForms, leadFormSubmissions, contacts, trackedLinks } from "@/db";
import { and, desc, eq } from "drizzle-orm";
import { appOrigin } from "@/lib/receipts/tokens";
import { loadSocialOptions } from "../../../social/shared";
import { marketingAccess } from "../../../shared";
import { LeadsNav } from "../../shared";
import { LeadFormEditor, CopyUrl } from "../../LeadForms";

export const dynamic = "force-dynamic";

export default async function LeadFormDetailPage(props: { params: Promise<{ id: string }> }) {
  const id = Number((await props.params).id);
  if (!Number.isInteger(id)) notFound();
  const { access } = await marketingAccess();
  const origin = await appOrigin();
  const data = await withOrg(async () => {
    const [form] = await db.select().from(leadForms).where(and(eq(leadForms.orgId, access.orgId), eq(leadForms.id, id)));
    if (!form) return null;
    const opts = await loadSocialOptions(access.orgId);
    const recent = await db.select({
      at: leadFormSubmissions.createdAt, newContact: leadFormSubmissions.newContact, contactId: contacts.id, name: contacts.displayName,
      source: contacts.source, link: trackedLinks.label,
    }).from(leadFormSubmissions)
      .innerJoin(contacts, eq(contacts.id, leadFormSubmissions.contactId))
      .leftJoin(trackedLinks, eq(trackedLinks.id, leadFormSubmissions.linkId))
      .where(and(eq(leadFormSubmissions.orgId, access.orgId), eq(leadFormSubmissions.formId, id)))
      .orderBy(desc(leadFormSubmissions.id)).limit(50);
    return { form, opts, recent };
  });
  if (!data) notFound();
  const { form, opts, recent } = data;
  const url = access.orgRow.portalSlug ? `${origin}/p/${access.orgRow.portalSlug}/f/${form.slug}` : null;

  return (
    <>
      <PageHeader title={form.title} subtitle={form.active ? "Live" : "Turned off: people see “not available”"} />
      <LeadsNav active="/marketing/leads" />
      {url && (
        <div className="card p-4 mb-5 flex flex-wrap items-center gap-3 text-[13px]">
          <span className="text-[var(--color-ink-500)]">Public address</span>
          <a href={url} target="_blank" rel="noopener noreferrer" className="font-medium underline break-all">{url}</a>
          <CopyUrl url={url} />
          <Link href={`/marketing/leads/links?dest=${encodeURIComponent(`/p/${access.orgRow.portalSlug}/f/${form.slug}`)}`} className="text-[12px] text-[var(--color-ink-500)] hover:underline">Make a tracked link to it</Link>
        </div>
      )}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
        <LeadFormEditor
          campaigns={opts.campaigns.filter((c) => c.status !== "done" || c.id === form.marketingCampaignId).map((c) => ({ id: c.id, name: c.name }))}
          team={opts.team}
          initial={{
            id: form.id, title: form.title, slug: form.slug, intro: form.intro, askEmail: form.askEmail, requireEmail: form.requireEmail,
            askCompany: form.askCompany, askMessage: form.askMessage, askSource: form.askSource, consentText: form.consentText,
            thankYou: form.thankYou, marketingCampaignId: form.marketingCampaignId, assignMemberId: form.assignMemberId,
          }}
        />
        <div className="card">
          <div className="px-4 py-3 text-[13px] font-semibold">Latest sign-ups</div>
          {recent.length === 0 ? (
            <p className="px-4 pb-4 text-[12.5px] text-[var(--color-ink-500)]">None yet.</p>
          ) : (
            <ul className="divide-y divide-[var(--color-ink-100)] text-[13px]">
              {recent.map((r, i) => (
                <li key={i} className="px-4 py-2.5">
                  <Link href={`/contacts/${r.contactId}`} className="font-medium hover:underline">{r.name}</Link>
                  {!r.newContact && <span className="ml-1.5 text-[11px] text-[var(--color-ink-400)]">existing contact</span>}
                  <div className="text-[11.5px] text-[var(--color-ink-400)]">{r.at.slice(0, 10)} · {r.source ?? "source not known"}{r.link ? ` · via ${r.link}` : ""}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}
