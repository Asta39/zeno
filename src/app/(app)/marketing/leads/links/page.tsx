import Link from "next/link";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, trackedLinks, trackedLinkClicks, leadFormSubmissions } from "@/db";
import { desc, eq, sql } from "drizzle-orm";
import { todayISO } from "@/lib/money";
import { appOrigin } from "@/lib/receipts/tokens";
import { mediumLabel } from "@/lib/leads";
import { marketingAccess } from "../../shared";
import { loadSocialOptions } from "../../social/shared";
import { LeadsNav, daysAgo } from "../shared";
import { TrackedLinkForm, ActiveToggle, CopyUrl } from "../LeadForms";

export const dynamic = "force-dynamic";

export default async function TrackedLinksPage(props: { searchParams: Promise<{ dest?: string }> }) {
  const sp = await props.searchParams;
  const { access } = await marketingAccess();
  const since = daysAgo(todayISO(), 30);
  const origin = await appOrigin();
  const { links, clicks, signups, opts } = await withOrg(async () => ({
    links: await db.select().from(trackedLinks).where(eq(trackedLinks.orgId, access.orgId)).orderBy(desc(trackedLinks.active), desc(trackedLinks.id)),
    clicks: await db.select({
      linkId: trackedLinkClicks.linkId,
      total: sql<number>`count(*)::int`,
      recent: sql<number>`count(*) filter (where ${trackedLinkClicks.at} >= ${since})::int`,
    }).from(trackedLinkClicks).where(eq(trackedLinkClicks.orgId, access.orgId)).groupBy(trackedLinkClicks.linkId),
    signups: await db.select({ linkId: leadFormSubmissions.linkId, n: sql<number>`count(*)::int` })
      .from(leadFormSubmissions).where(eq(leadFormSubmissions.orgId, access.orgId)).groupBy(leadFormSubmissions.linkId),
    opts: await loadSocialOptions(access.orgId),
  }));
  const clickBy = new Map(clicks.map((c) => [c.linkId, c]));
  const signupBy = new Map(signups.filter((s) => s.linkId).map((s) => [s.linkId!, s.n]));
  const campaignName = new Map(opts.campaigns.map((c) => [c.id, c.name]));
  const slug = access.orgRow.portalSlug;
  const defaultDest = sp.dest?.startsWith("/p/") ? sp.dest : slug ? `/p/${slug}/join` : "https://";

  return (
    <>
      <PageHeader title="Tracked links & QR" subtitle="Short links that count clicks and carry the source and campaign into every sign-up." />
      <LeadsNav active="/marketing/leads/links" />
      <div className="mb-5">
        <TrackedLinkForm campaigns={opts.campaigns.filter((c) => c.status !== "done").map((c) => ({ id: c.id, name: c.name }))} defaultDestination={defaultDest} />
      </div>
      {links.length === 0 ? (
        <div className="card p-6 text-center text-[13px] text-[var(--color-ink-500)]">No links yet. Make one per place you share: the Instagram bio, each poster, each creator.</div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[860px] text-[13px]">
            <thead>
              <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                <th className="text-left font-semibold px-4 py-3">Link</th>
                <th className="text-left font-semibold px-4 py-3">Source · used in</th>
                <th className="text-right font-semibold px-4 py-3">Clicks, 30 days</th>
                <th className="text-right font-semibold px-4 py-3">All time</th>
                <th className="text-right font-semibold px-4 py-3">Sign-ups</th>
                <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {links.map((l) => {
                const c = clickBy.get(l.id);
                const short = `${origin}/l/${l.code}`;
                return (
                  <tr key={l.id} className={`hairline-t ${l.active ? "" : "text-[var(--color-ink-400)]"}`}>
                    <td className="px-4 py-3">
                      <Link href={`/marketing/leads/links/${l.id}`} className="font-medium hover:underline">{l.label}</Link>
                      {!l.active && <span className="ml-2 text-[11px]">off</span>}
                      <div className="text-[11.5px] text-[var(--color-ink-400)]">{short.replace(/^https?:\/\//, "")}</div>
                    </td>
                    <td className="px-4 py-3">
                      {l.source ?? "—"} · {mediumLabel(l.medium)}
                      {l.marketingCampaignId && <div className="text-[11.5px] text-[var(--color-ink-400)]">{campaignName.get(l.marketingCampaignId)}</div>}
                    </td>
                    <td className="px-4 py-3 text-right tnum">{c?.recent ?? 0}</td>
                    <td className="px-4 py-3 text-right tnum">{c?.total ?? 0}</td>
                    <td className="px-4 py-3 text-right tnum">{signupBy.get(l.id) ?? 0}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-3">
                      <CopyUrl url={short} />
                      <Link href={`/marketing/leads/links/${l.id}`} className="text-[12px] text-[var(--color-ink-500)] hover:underline">QR code</Link>
                      <ActiveToggle id={l.id} active={l.active} kind="link" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[11.5px] text-[var(--color-ink-400)] mt-3">Link previews (WhatsApp, Facebook, crawlers) aren't counted as clicks. A turned-off link shows “not available” instead of redirecting.</p>
    </>
  );
}
