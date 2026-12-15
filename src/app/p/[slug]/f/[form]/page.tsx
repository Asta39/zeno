import type { Metadata } from "next";
import { db, leadForms } from "@/db";
import { and, eq } from "drizzle-orm";
import { getOrgBySlug } from "@/lib/portal";
import { PublicShell, NotAvailable } from "../../PublicShell";
import { LeadFormClient } from "../../LeadFormClient";

export const dynamic = "force-dynamic";

async function load(slug: string, formSlug: string) {
  const o = await getOrgBySlug(slug);
  if (!o) return null;
  const [form] = await db.select().from(leadForms).where(and(eq(leadForms.orgId, o.id), eq(leadForms.slug, formSlug), eq(leadForms.active, true)));
  return form ? { o, form } : null;
}

export async function generateMetadata(props: { params: Promise<{ slug: string; form: string }> }): Promise<Metadata> {
  const { slug, form } = await props.params;
  const hit = await load(slug, form);
  return hit ? { title: `${hit.form.title} · ${hit.o.name}`, description: hit.form.intro ?? undefined, robots: { index: false } } : { title: "Form" };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

export default async function LeadFormPage(props: { params: Promise<{ slug: string; form: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug, form: formSlug } = await props.params;
  const sp = await props.searchParams;
  const hit = await load(slug, formSlug);
  if (!hit) return <NotAvailable what="This form" />;
  const { o, form } = hit;
  return (
    <PublicShell name={o.name} logoUrl={o.logoUrl}>
      <div className="rounded-3xl bg-white shadow-sm border border-gray-100 p-6">
        <LeadFormClient
          orgSlug={slug}
          orgName={o.name}
          form={form}
          tracking={{ ref: one(sp.ref), utmSource: one(sp.utm_source), utmMedium: one(sp.utm_medium), utmCampaign: one(sp.utm_campaign) }}
        />
      </div>
    </PublicShell>
  );
}
