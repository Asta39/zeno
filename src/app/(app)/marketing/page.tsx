import Link from "next/link";
import { withOrg } from "@/lib/org";
import { PageHeader, EmptyState } from "@/components/ui";
import { todayISO } from "@/lib/money";
import { addDays, compareRange, resolvePeriod } from "@/lib/kpis";
import {
  loadMarketingData, marketingSnapshot, sourceBreakdown, segmentCustomers, campaignResults, campaignLinks,
  SEGMENTS, WIN_BACK,
} from "@/lib/marketing-data";
import { marketingAccess, Tile, Delta, fmtMoney } from "./shared";
import { ChevronRight } from "lucide-react";

export const dynamic = "force-dynamic";

const pctOf = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "—");

export default async function MarketingOverviewPage() {
  const { access, money } = await marketingAccess();
  const today = todayISO();
  const { data, links } = await withOrg(async () => ({ data: await loadMarketingData(today), links: await campaignLinks() }));

  // This month so far, against the same number of days last month.
  const period = resolvePeriod("this_month", today);
  const cur = marketingSnapshot(data, period.range);
  const prev = marketingSnapshot(data, compareRange(period, "previous_period"));
  const vs = "same days last month";

  const last90 = { from: addDays(today, -89), to: today };
  const sources = sourceBreakdown(data, last90);
  const segments = segmentCustomers(data, today);
  const segCount = (k: string) => segments.filter((m) => m.segment === k).length;
  const winBack = segments.filter((m) => WIN_BACK.includes(m.segment)).length;

  const results = campaignResults(data, links.promoCampaign, links.smsToCampaign, today);
  const running = links.campaigns.filter((c) => c.status === "active").slice(0, 6);

  const mine = access.memberId ? data.contacts.filter((c) => c.assignedMemberId === access.memberId) : data.contacts;
  const due = mine
    .filter((c) => !c.archived && c.nextFollowUpAt && c.nextFollowUpAt <= today)
    .sort((a, b) => (a.nextFollowUpAt! < b.nextFollowUpAt! ? -1 : 1));
  const live = data.contacts.filter((c) => !c.archived);
  const noSource = live.filter((c) => !c.source).length;
  const optedOut = live.filter((c) => c.consent === "opted_out").length;
  const consented = live.filter((c) => c.consent === "granted").length;

  return (
    <>
      <PageHeader
        title="Marketing"
        subtitle="Where customers come from, what they bring in, and who to win back. Sales figures are net of VAT."
      />

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 mb-6">
        <Tile label="New leads this month" value={String(cur.newLeads)} sub={<Delta cur={cur.newLeads} prev={prev.newLeads} label={vs} />} />
        <Tile label="New customers" value={String(cur.newCustomers)} sub={<Delta cur={cur.newCustomers} prev={prev.newCustomers} label={vs} />} />
        <Tile label="Lead-to-customer rate" value={pctOf(cur.convertedLeads, cur.newLeads)} sub={`${cur.convertedLeads} of ${cur.newLeads} leads bought`} />
        <Tile label="Customers who bought" value={String(cur.activeCustomers)} sub={`${cur.returningCustomers} of them came back`} />
        {money ? (
          <>
            <Tile label="Marketing spend" value={fmtMoney(cur.spendCents)} sub={<Delta cur={cur.spendCents} prev={prev.spendCents} upIsGood={false} label={vs} />} />
            <Tile
              label="Cost per new customer"
              value={cur.newCustomers ? fmtMoney(cur.spendCents / cur.newCustomers) : "—"}
              sub={cur.newCustomers ? "Spend ÷ new customers" : "No new customers yet"}
            />
          </>
        ) : (
          <>
            <Tile label="Lapsed customers" value={String(cur.lapsedCustomers)} tone={cur.lapsedCustomers ? "warn" : undefined} sub="No order in 90 days" />
            <Tile label="Follow-ups due" value={String(due.length)} tone={due.length ? "bad" : undefined} sub={access.memberId ? "Assigned to you" : "Everyone's"} />
          </>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4 mb-6">
        <section className="card xl:col-span-3 overflow-x-auto">
          <div className="flex items-baseline justify-between px-4 pt-4 pb-2">
            <h2 className="text-[14px] font-semibold">Where customers come from</h2>
            <span className="text-[11.5px] text-[var(--color-ink-400)]">Last 90 days</span>
          </div>
          {sources.length === 0 ? (
            <p className="px-4 pb-5 text-[13px] text-[var(--color-ink-400)]">No leads or sales in the last 90 days.</p>
          ) : (
            <table className="w-full min-w-[420px] text-[13px]">
              <thead>
                <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                  <th className="text-left font-semibold px-4 py-2">Source</th>
                  <th className="text-right font-semibold px-4 py-2">New leads</th>
                  <th className="text-right font-semibold px-4 py-2">New customers</th>
                  {money && <th className="text-right font-semibold px-4 py-2">Sales</th>}
                </tr>
              </thead>
              <tbody>
                {sources.map((s) => (
                  <tr key={s.source} className="hairline-t">
                    <td className={`px-4 py-2.5 ${s.source === "Not known" ? "text-[var(--color-ink-400)]" : ""}`}>{s.source}</td>
                    <td className="px-4 py-2.5 text-right tnum">{s.leads}</td>
                    <td className="px-4 py-2.5 text-right tnum">{s.customers}</td>
                    {money && <td className="px-4 py-2.5 text-right tnum">{fmtMoney(s.revenueCents)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="px-4 py-3 text-[11.5px] text-[var(--color-ink-400)] hairline-t">
            Sales are from customers whose first source is that channel. {noSource > 0 && `${noSource} customers have no source yet: fill in "How did they hear about us?" on their profile.`}
          </p>
        </section>

        <section className="card xl:col-span-2 p-4">
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="text-[14px] font-semibold">Customer segments</h2>
            <Link href="/marketing/segments" className="text-[12px] font-medium text-[var(--color-accent-700)] hover:underline">See all</Link>
          </div>
          <Link href="/marketing/segments?segment=win_back" className="flex items-center justify-between rounded-lg bg-[var(--color-ink-50)] px-3 py-2.5 mb-3 hover:bg-[var(--color-ink-100)]">
            <span className="text-[13px]"><span className="font-semibold tnum">{winBack}</span> customers to win back</span>
            <ChevronRight aria-hidden className="h-4 w-4 text-[var(--color-ink-400)]" />
          </Link>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12.5px]">
            {SEGMENTS.map((s) => (
              <li key={s.key}>
                <Link href={`/marketing/segments?segment=${s.key}`} className="flex justify-between hover:text-[var(--color-accent-700)]">
                  <span className="text-[var(--color-ink-600)]">{s.name}</span>
                  <span className="tnum font-medium">{segCount(s.key)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <section className="card xl:col-span-3 overflow-x-auto">
          <div className="flex items-baseline justify-between px-4 pt-4 pb-2">
            <h2 className="text-[14px] font-semibold">Running campaigns</h2>
            <Link href="/marketing/campaigns" className="text-[12px] font-medium text-[var(--color-accent-700)] hover:underline">All campaigns</Link>
          </div>
          {running.length === 0 ? (
            <div className="px-4 pb-4">
              <EmptyState
                title="No campaigns running"
                body="Create a campaign, then tag leads, promo codes, sales and spend with it to see what it brought in."
                action={<Link href="/marketing/campaigns" className="rounded-lg bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] text-white text-[13px] font-medium px-4 py-2">New campaign</Link>}
              />
            </div>
          ) : (
            <table className="w-full min-w-[480px] text-[13px]">
              <thead>
                <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                  <th className="text-left font-semibold px-4 py-2">Campaign</th>
                  <th className="text-right font-semibold px-4 py-2">Leads</th>
                  <th className="text-right font-semibold px-4 py-2">Customers</th>
                  {money && <th className="text-right font-semibold px-4 py-2">Spend</th>}
                  {money && <th className="text-right font-semibold px-4 py-2">Sales</th>}
                </tr>
              </thead>
              <tbody>
                {running.map((c) => {
                  const r = results.get(c.id);
                  return (
                    <tr key={c.id} className="hairline-t">
                      <td className="px-4 py-2.5">
                        <Link href={`/marketing/campaigns/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                        {c.channel && <div className="text-[11.5px] text-[var(--color-ink-400)]">{c.channel}</div>}
                      </td>
                      <td className="px-4 py-2.5 text-right tnum">{r?.leads ?? 0}</td>
                      <td className="px-4 py-2.5 text-right tnum">{r?.customersWon ?? 0}</td>
                      {money && <td className="px-4 py-2.5 text-right tnum">{fmtMoney(r?.spendCents ?? 0)}</td>}
                      {money && <td className="px-4 py-2.5 text-right tnum">{fmtMoney(r?.revenueCents ?? 0)}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        <section className="card xl:col-span-2 p-4">
          <h2 className="text-[14px] font-semibold mb-3">Follow-ups due{access.memberId ? " (yours)" : ""}</h2>
          {due.length === 0 ? (
            <p className="text-[13px] text-[var(--color-ink-400)]">Nothing due. Nice.</p>
          ) : (
            <ul className="space-y-1.5 text-[13px]">
              {due.slice(0, 8).map((c) => (
                <li key={c.id} className="flex justify-between gap-3">
                  <Link href={`/contacts/${c.id}`} className="truncate hover:underline">{c.name}</Link>
                  <span className={`tnum shrink-0 ${c.nextFollowUpAt! < today ? "text-[var(--color-bad)]" : "text-[var(--color-ink-500)]"}`}>{c.nextFollowUpAt}</span>
                </li>
              ))}
              {due.length > 8 && <li className="text-[12px] text-[var(--color-ink-400)]">and {due.length - 8} more</li>}
            </ul>
          )}
          <div className="hairline-t mt-4 pt-3 text-[11.5px] text-[var(--color-ink-500)] space-y-1">
            <div>Marketing consent: {consented} agreed, {optedOut} opted out, {live.length - consented - optedOut} not recorded.</div>
            <div>Opted-out customers are skipped by every SMS campaign.</div>
          </div>
        </section>
      </div>
    </>
  );
}
