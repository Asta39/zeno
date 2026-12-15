import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, bioLinks, trackedLinks, trackedLinkClicks, leadForms } from "@/db";
import { asc, eq, sql } from "drizzle-orm";
import { todayISO } from "@/lib/money";
import { appOrigin } from "@/lib/receipts/tokens";
import { marketingAccess } from "../../shared";
import { loadSocialOptions } from "../../social/shared";
import { LeadsNav, daysAgo } from "../shared";
import { BioSettings, BioButtonAdd, BioButtonControls, CopyUrl } from "../LeadForms";

export const dynamic = "force-dynamic";

export default async function BioPage() {
  const { access } = await marketingAccess();
  const since = daysAgo(todayISO(), 30);
  const origin = await appOrigin();
  const { buttons, forms, opts, clicks } = await withOrg(async () => ({
    buttons: await db.select({ id: bioLinks.id, label: bioLinks.label, active: bioLinks.active, linkId: trackedLinks.id, destination: trackedLinks.destination, code: trackedLinks.code })
      .from(bioLinks).innerJoin(trackedLinks, eq(trackedLinks.id, bioLinks.trackedLinkId))
      .where(eq(bioLinks.orgId, access.orgId)).orderBy(asc(bioLinks.sortOrder), asc(bioLinks.id)),
    forms: await db.select({ id: leadForms.id, name: leadForms.title }).from(leadForms).where(eq(leadForms.orgId, access.orgId)),
    opts: await loadSocialOptions(access.orgId),
    clicks: await db.select({ linkId: trackedLinkClicks.linkId, n: sql<number>`count(*)::int` }).from(trackedLinkClicks)
      .where(sql`${trackedLinkClicks.orgId} = ${access.orgId} and ${trackedLinkClicks.at} >= ${since}`).groupBy(trackedLinkClicks.linkId),
  }));
  const clickBy = new Map(clicks.map((c) => [c.linkId, c.n]));
  const o = access.orgRow;
  const url = o.portalSlug ? `${origin}/p/${o.portalSlug}/join` : null;

  return (
    <>
      <PageHeader title="Link-in-bio page" subtitle="One page for your Instagram or TikTok bio: buttons to where you want people to go, and a sign-up form." />
      <LeadsNav active="/marketing/leads/bio" />
      {url && (
        <div className="card p-4 mb-5 flex flex-wrap items-center gap-3 text-[13px]">
          <span className="text-[var(--color-ink-500)]">Your page</span>
          {o.bioEnabled ? <a href={url} target="_blank" rel="noopener noreferrer" className="font-medium underline break-all">{url}</a> : <span className="break-all text-[var(--color-ink-400)]">{url} (not live)</span>}
          <CopyUrl url={url} />
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <BioSettings initial={{ enabled: o.bioEnabled, headline: o.bioHeadline, text: o.bioText, formId: o.bioFormId }} forms={forms} />
        <div>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[14px] font-semibold">Buttons</h2>
            <BioButtonAdd campaigns={opts.campaigns.filter((c) => c.status !== "done").map((c) => ({ id: c.id, name: c.name }))} defaultDestination="https://" />
          </div>
          {buttons.length === 0 ? (
            <div className="card p-5 text-[13px] text-[var(--color-ink-500)]">No buttons yet. Common ones: WhatsApp us, see prices, visit the shop (Google Maps), latest offer.</div>
          ) : (
            <div className="card divide-y divide-[var(--color-ink-100)]">
              {buttons.map((b, i) => (
                <div key={b.id} className={`px-4 py-3 flex flex-wrap items-center gap-3 text-[13px] ${b.active ? "" : "text-[var(--color-ink-400)]"}`}>
                  <div className="flex-1 min-w-[160px]">
                    <div className="font-medium">{b.label}{!b.active && <span className="ml-2 text-[11px]">hidden</span>}</div>
                    <div className="text-[11.5px] text-[var(--color-ink-400)] break-all">{b.destination}</div>
                  </div>
                  <span className="text-[12px] tnum text-[var(--color-ink-500)]">{clickBy.get(b.linkId) ?? 0} clicks, 30 days</span>
                  <BioButtonControls id={b.id} active={b.active} first={i === 0} last={i === buttons.length - 1} />
                </div>
              ))}
            </div>
          )}
          <p className="text-[11.5px] text-[var(--color-ink-400)] mt-2">Each button is a tracked link, so its clicks also show under Tracked links.</p>
        </div>
      </div>
    </>
  );
}
