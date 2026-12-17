import Link from "next/link";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, marketingCampaigns } from "@/db";
import { eq } from "drizzle-orm";
import { todayISO } from "@/lib/money";
import { addDays } from "@/lib/kpis";
import { loadMarketingData, marketingSnapshot } from "@/lib/marketing-data";
import { channelReport } from "@/lib/channels";
import { whatWorks, platformByKey, MIN_POSTS_PER_GROUP, SETTLE_DAYS } from "@/lib/social";
import { marketingAccess, Tile, fmtMoney } from "../shared";

export const dynamic = "force-dynamic";

const PERIODS = [
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 365, label: "12 months" },
];

const pct = (v: number | null, digits = 0) => (v === null ? "—" : `${(v * 100).toFixed(digits)}%`);
const num = (v: number) => (v ? v.toLocaleString("en-KE") : "—");

export default async function ChannelsPage(props: { searchParams: Promise<{ days?: string }> }) {
  const sp = await props.searchParams;
  const days = PERIODS.find((p) => String(p.days) === sp.days)?.days ?? 90;
  const { access, money } = await marketingAccess();
  const today = todayISO();
  const range = { from: addDays(today, -(days - 1)), to: today };
  const { rows, snap, works } = await withOrg(async () => {
    const [data, camps] = await Promise.all([
      loadMarketingData(today),
      db.select({ id: marketingCampaigns.id, channel: marketingCampaigns.channel }).from(marketingCampaigns).where(eq(marketingCampaigns.orgId, access.orgId)),
    ]);
    return {
      rows: channelReport(data, range, new Map(camps.map((c) => [c.id, c.channel]))),
      snap: marketingSnapshot(data, range),
      works: whatWorks(data.posts, today),
    };
  });
  const unrecorded = rows.find((r) => r.source === "Not recorded");
  const th = "font-semibold px-3 py-3 text-right whitespace-nowrap";

  return (
    <>
      <PageHeader title="Channels" subtitle="Where customers come from, what each channel cost, and what your posts and links did, side by side." />
      <div className="flex flex-wrap gap-1.5 mb-5 text-[12.5px]">
        {PERIODS.map((p) => (
          <Link key={p.days} href={`/marketing/channels?days=${p.days}`} className={`rounded-full px-3 py-1.5 ${p.days === days ? "bg-[var(--color-ink-900)] text-white" : "bg-white border border-[var(--color-ink-200)] text-[var(--color-ink-600)] hover:bg-[var(--color-ink-50)]"}`}>
            Last {p.label}
          </Link>
        ))}
        <span className="self-center text-[11.5px] text-[var(--color-ink-400)] ml-1">{range.from} to {range.to}</span>
      </div>

      {rows.length === 0 ? (
        <div className="card p-8 text-center text-[13px] text-[var(--color-ink-500)]">Nothing in this period yet. Leads, sales, posts and link clicks show here as they come in.</div>
      ) : (
        <div className="card overflow-x-auto mb-3">
          <table className="w-full min-w-[1320px] text-[13px]">
            <thead>
              <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                <th className="font-semibold px-4 py-3 text-left">Channel</th>
                <th className={th}>New leads</th>
                <th className={th}>New customers</th>
                <th className={th}>Lead → customer</th>
                <th className={th}>Quotes sent</th>
                {money && <th className={th}>Open quotes</th>}
                {money && <th className={th}>Won from quotes</th>}
                {money && <th className={th}>Their sales</th>}
                {money && <th className={th}>Spend</th>}
                {money && <th className={th}>Cost per customer</th>}
                <th className={th}>Link clicks</th>
                <th className={th}>Form sign-ups</th>
                <th className={th}>Posts</th>
                <th className={th}>Reach</th>
                <th className={th}>Engagement</th>
                <th className={th}>Followers</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.source} className={`hairline-t ${r.source === "Not recorded" ? "text-[var(--color-ink-500)]" : ""}`}>
                  <td className="px-4 py-3 font-medium whitespace-nowrap">{r.source}</td>
                  <td className="px-3 py-3 text-right tnum">{num(r.leads)}</td>
                  <td className="px-3 py-3 text-right tnum">{num(r.newCustomers)}</td>
                  <td className="px-3 py-3 text-right tnum">{pct(r.conversion)}</td>
                  <td className="px-3 py-3 text-right tnum">{num(r.quotesSent)}</td>
                  {money && <td className="px-3 py-3 text-right tnum">{r.openQuoteCents ? fmtMoney(r.openQuoteCents) : "—"}</td>}
                  {money && <td className="px-3 py-3 text-right tnum">{r.wonFromQuotesCents ? fmtMoney(r.wonFromQuotesCents) : "—"}</td>}
                  {money && <td className="px-3 py-3 text-right tnum">{r.revenueCents ? fmtMoney(r.revenueCents) : "—"}</td>}
                  {money && <td className="px-3 py-3 text-right tnum">{r.spendCents ? fmtMoney(r.spendCents) : "—"}</td>}
                  {money && <td className="px-3 py-3 text-right tnum">{r.costPerCustomerCents ? fmtMoney(r.costPerCustomerCents) : "—"}</td>}
                  <td className="px-3 py-3 text-right tnum">{num(r.clicks)}</td>
                  <td className="px-3 py-3 text-right tnum">{num(r.formSignups)}</td>
                  <td className="px-3 py-3 text-right tnum">{num(r.posts)}</td>
                  <td className="px-3 py-3 text-right tnum">{num(r.reach)}</td>
                  <td className="px-3 py-3 text-right tnum">{pct(r.engagementRate, 1)}</td>
                  <td className="px-3 py-3 text-right tnum">{r.followerGrowth === null ? "—" : `${r.followerGrowth > 0 ? "+" : ""}${r.followerGrowth.toLocaleString("en-KE")}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="text-[11.5px] text-[var(--color-ink-400)] mb-7 space-y-1">
        <p>A customer's channel is their “How did they hear about us?” answer. Sales are all their invoices in the period, net of VAT. Quotes sent are their quotes dated in the period, leaving out drafts, voided quotes and quotes merged into another.{money && " Open quotes are those still waiting for an answer today, and won from quotes is invoices made from quotes in the period, both net of VAT. Spend is bills and expenses tagged to a campaign, counted under the campaign's main channel."}</p>
        {unrecorded && unrecorded.leads > 0 && <p>{unrecorded.leads} new {unrecorded.leads === 1 ? "lead has" : "leads have"} no source. Lead forms and tracked links fill it in for you.</p>}
      </div>

      <h2 className="text-[14px] font-semibold mb-3">Messages and sign-ups</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-7">
        <Tile label="Marketing emails" value={snap.emailsSent.toLocaleString("en-KE")} />
        <Tile label="Follow-ups" value={snap.followUpsSent.toLocaleString("en-KE")} />
        <Tile label="Campaign SMS" value={snap.smsAttempted.toLocaleString("en-KE")} sub={snap.smsAttempted ? <span className="text-[12px] text-[var(--color-ink-500)]">{pct(snap.smsDelivered / snap.smsAttempted)} accepted</span> : undefined} />
        <Tile label="Form sign-ups" value={snap.formSignups.toLocaleString("en-KE")} sub={<span className="text-[12px] text-[var(--color-ink-500)]">{snap.formNewLeads} new contacts</span>} />
      </div>

      <h2 className="text-[14px] font-semibold mb-1">What works on each platform</h2>
      <p className="text-[12px] text-[var(--color-ink-500)] mb-3">Median engagement rate, comparing like with like: same platform, unpaid posts, at least {SETTLE_DAYS} days old, and {MIN_POSTS_PER_GROUP} or more posts in each group. All time, not just this period.</p>
      {works.length === 0 ? (
        <div className="card p-5 text-[13px] text-[var(--color-ink-500)]">Not enough posts with numbers yet. Enter results on posts, or import them under Social → Import results.</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {works.map((w) => (
            <div key={w.platform} className="card p-5">
              <div className="flex items-baseline justify-between">
                <div className="text-[14px] font-semibold">{platformByKey(w.platform)?.label ?? w.platform}</div>
                <div className="text-[12px] text-[var(--color-ink-500)]">{w.posts} posts · {pct(w.medianRate, 1)} typical</div>
              </div>
              <dl className="mt-3 space-y-2 text-[13px]">
                {([["Best day", w.day], ["Best time", w.time], ["Best format", w.format]] as const).map(([label, p]) => (
                  <div key={label} className="flex justify-between gap-3">
                    <dt className="text-[var(--color-ink-500)]">{label}</dt>
                    <dd className="text-right">{p ? <><b>{p.label}</b> <span className="text-[var(--color-ink-500)]">{pct(p.rate, 1)}{p.vsRest !== null && p.vsRest > 0 ? `, ${Math.round(p.vsRest * 100)}% above the rest` : ""} · {p.posts} posts</span></> : <span className="text-[var(--color-ink-400)]">needs more posts</span>}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
