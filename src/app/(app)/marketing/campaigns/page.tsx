import Link from "next/link";
import { withOrg } from "@/lib/org";
import { PageHeader, EmptyState } from "@/components/ui";
import { todayISO } from "@/lib/money";
import { CAMPAIGN_STATUSES } from "@/lib/marketing";
import { loadMarketingData, campaignResults, campaignLinks } from "@/lib/marketing-data";
import { marketingAccess, fmtMoney } from "../shared";
import { CampaignForm } from "./CampaignForm";

export const dynamic = "force-dynamic";

const STATUS_STYLE: Record<string, string> = {
  planned: "bg-[var(--color-ink-100)] text-[var(--color-ink-600)]",
  active: "bg-emerald-50 text-emerald-700",
  done: "bg-[var(--color-ink-100)] text-[var(--color-ink-500)]",
};

export default async function CampaignsPage() {
  const { money } = await marketingAccess();
  const today = todayISO();
  const { data, links } = await withOrg(async () => ({ data: await loadMarketingData(today), links: await campaignLinks() }));
  const results = campaignResults(data, links.promoCampaign, links.smsToCampaign, today);
  const order = { active: 0, planned: 1, done: 2 } as Record<string, number>;
  const list = [...links.campaigns].sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3) || b.id - a.id);

  return (
    <>
      <PageHeader
        title="Campaigns"
        subtitle="Tag leads, promo codes, sales and spend with a campaign to see what it cost and what it brought in."
        action={<CampaignForm money={money} />}
      />

      {list.length === 0 ? (
        <EmptyState
          title="No campaigns yet"
          body="A campaign is anything you spend time or money on to win customers: an Instagram push, a radio slot, a pop-up, a creator deal."
        />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[820px] text-[13px]">
            <thead>
              <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                <th className="text-left font-semibold px-4 py-3">Campaign</th>
                <th className="text-left font-semibold px-4 py-3">Status</th>
                <th className="text-right font-semibold px-4 py-3">Leads</th>
                <th className="text-right font-semibold px-4 py-3">Customers won</th>
                {money && <th className="text-right font-semibold px-4 py-3">Spend</th>}
                {money && <th className="text-right font-semibold px-4 py-3">Sales</th>}
                {money && <th className="text-right font-semibold px-4 py-3">Sales per KSh spent</th>}
              </tr>
            </thead>
            <tbody>
              {list.map((c) => {
                const r = results.get(c.id);
                const spend = r?.spendCents ?? 0;
                const sales = r?.revenueCents ?? 0;
                return (
                  <tr key={c.id} className="hairline-t">
                    <td className="px-4 py-3">
                      <Link href={`/marketing/campaigns/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                      <div className="text-[11.5px] text-[var(--color-ink-400)]">
                        {[c.channel, c.startDate && `${c.startDate}${c.endDate ? ` to ${c.endDate}` : ""}`].filter(Boolean).join(" · ") || "No dates set"}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${STATUS_STYLE[c.status] ?? STATUS_STYLE.planned}`}>
                        {CAMPAIGN_STATUSES.find((s) => s.key === c.status)?.label ?? c.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right tnum">{r?.leads ?? 0}</td>
                    <td className="px-4 py-3 text-right tnum">{r?.customersWon ?? 0}</td>
                    {money && (
                      <td className="px-4 py-3 text-right tnum">
                        {fmtMoney(spend)}
                        {c.budgetCents > 0 && <div className="text-[11px] text-[var(--color-ink-400)]">of {fmtMoney(c.budgetCents)}</div>}
                      </td>
                    )}
                    {money && <td className="px-4 py-3 text-right tnum">{fmtMoney(sales)}</td>}
                    {money && (
                      <td className={`px-4 py-3 text-right tnum ${spend > 0 ? (sales >= spend ? "text-[var(--color-good)]" : "text-[var(--color-bad)]") : "text-[var(--color-ink-400)]"}`}>
                        {spend > 0 ? (sales / spend).toFixed(2) : "—"}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[11.5px] text-[var(--color-ink-400)] mt-3">
        Spend is bills and expenses tagged with the campaign, net of VAT. Sales are invoices (net of VAT) from customers the campaign brought in,
        plus invoices tagged with it or with one of its promo codes. Each invoice counts towards one campaign only.
      </p>
    </>
  );
}
