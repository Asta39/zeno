import type { Metadata } from "next";
import { db, leadForms, bioLinks, trackedLinks } from "@/db";
import { and, asc, eq } from "drizzle-orm";
import { getOrgBySlug } from "@/lib/portal";
import { PublicShell, NotAvailable } from "../PublicShell";
import { LeadFormClient } from "../LeadFormClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await props.params;
  const o = await getOrgBySlug(slug);
  return o?.bioEnabled ? { title: o.name, description: o.bioHeadline ?? undefined } : { title: "Page" };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

export default async function LinkInBioPage(props: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await props.params;
  const sp = await props.searchParams;
  const o = await getOrgBySlug(slug);
  if (!o || !o.bioEnabled) return <NotAvailable what="This page" />;
  const buttons = await db.select({ id: bioLinks.id, label: bioLinks.label, code: trackedLinks.code })
    .from(bioLinks).innerJoin(trackedLinks, eq(trackedLinks.id, bioLinks.trackedLinkId))
    .where(and(eq(bioLinks.orgId, o.id), eq(bioLinks.active, true), eq(trackedLinks.active, true)))
    .orderBy(asc(bioLinks.sortOrder), asc(bioLinks.id));
  const [form] = o.bioFormId
    ? await db.select().from(leadForms).where(and(eq(leadForms.orgId, o.id), eq(leadForms.id, o.bioFormId), eq(leadForms.active, true)))
    : [];

  return (
    <PublicShell name={o.name} logoUrl={o.logoUrl}>
      {(o.bioHeadline || o.bioText) && (
        <div className="text-center mb-6 -mt-3">
          {o.bioHeadline && <p className="text-[15px] font-medium">{o.bioHeadline}</p>}
          {o.bioText && <p className="text-sm text-gray-600 mt-1 whitespace-pre-wrap">{o.bioText}</p>}
        </div>
      )}
      <div className="space-y-3">
        {buttons.map((b) => (
          <a key={b.id} href={`/l/${b.code}`} className="block w-full rounded-2xl bg-white border border-gray-200 shadow-sm px-4 py-3.5 text-center text-[15px] font-medium hover:border-gray-900 transition-colors">
            {b.label}
          </a>
        ))}
      </div>
      {form && (
        <div className="rounded-3xl bg-white shadow-sm border border-gray-100 p-6 mt-6">
          <LeadFormClient
            orgSlug={slug}
            orgName={o.name}
            form={form}
            tracking={{ ref: one(sp.ref), utmSource: one(sp.utm_source), utmMedium: one(sp.utm_medium), utmCampaign: one(sp.utm_campaign) }}
          />
        </div>
      )}
    </PublicShell>
  );
}
