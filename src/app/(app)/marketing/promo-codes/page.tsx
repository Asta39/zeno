import Link from "next/link";
import { withOrg } from "@/lib/org";
import { PageHeader, EmptyState } from "@/components/ui";
import { db, promoCodes } from "@/db";
import { desc, eq } from "drizzle-orm";
import { todayISO } from "@/lib/money";
import { loadMarketingData, promoResults, campaignLinks } from "@/lib/marketing-data";
import { marketingAccess, fmtMoney, discountLabel } from "../shared";
import { PromoCodeForm, PromoToggle } from "./PromoCodeForm";

export const dynamic = "force-dynamic";

export default async function PromoCodesPage() {
  const { access, money } = await marketingAccess();
  const today = todayISO();
  const { codes, data, links } = await withOrg(async () => ({
    codes: await db.select().from(promoCodes).where(eq(promoCodes.orgId, access.orgId)).orderBy(desc(promoCodes.active), desc(promoCodes.id)),
    data: await loadMarketingData(today),
    links: await campaignLinks(),
  }));
  const used = promoResults(data);
  const campaignName = new Map(links.campaigns.map((c) => [c.id, c.name]));

  return (
    <>
      <PageHeader
        title="Promo codes"
        subtitle="Give each campaign, creator or partner its own code. Every invoice that uses one shows up here."
      />
      <div className="mb-5">
        <PromoCodeForm campaigns={links.campaigns.filter((c) => c.status !== "done").map((c) => ({ id: c.id, name: c.name }))} />
      </div>

      {codes.length === 0 ? (
        <EmptyState title="No promo codes yet" body="Codes are the simplest honest way to see which post, creator or poster actually sold something." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead>
              <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                <th className="text-left font-semibold px-4 py-3">Code</th>
                <th className="text-left font-semibold px-4 py-3">Campaign / partner</th>
                <th className="text-left font-semibold px-4 py-3">Offer</th>
                <th className="text-right font-semibold px-4 py-3">Invoices</th>
                <th className="text-right font-semibold px-4 py-3">Customers</th>
                {money && <th className="text-right font-semibold px-4 py-3">Sales</th>}
                <th className="px-4 py-3"><span className="sr-only">On/off</span></th>
              </tr>
            </thead>
            <tbody>
              {codes.map((p) => {
                const u = used.get(p.id);
                const expired = !!p.validTo && p.validTo < today;
                return (
                  <tr key={p.id} className={`hairline-t ${p.active ? "" : "text-[var(--color-ink-400)]"}`}>
                    <td className="px-4 py-3 font-semibold tracking-wide">
                      {p.code}
                      {!p.active && <span className="ml-2 text-[11px] font-normal">off</span>}
                      {p.active && expired && <span className="ml-2 text-[11px] font-normal text-[var(--color-warn)]">expired {p.validTo}</span>}
                    </td>
                    <td className="px-4 py-3">
                      {p.marketingCampaignId && campaignName.has(p.marketingCampaignId) ? (
                        <Link href={`/marketing/campaigns/${p.marketingCampaignId}`} className="hover:underline">{campaignName.get(p.marketingCampaignId)}</Link>
                      ) : "—"}
                      {p.partner && <div className="text-[11.5px] text-[var(--color-ink-400)]">{p.partner}</div>}
                    </td>
                    <td className="px-4 py-3">{discountLabel(p)}</td>
                    <td className="px-4 py-3 text-right tnum">{u?.invoices ?? 0}</td>
                    <td className="px-4 py-3 text-right tnum">{u?.customers ?? 0}</td>
                    {money && <td className="px-4 py-3 text-right tnum">{fmtMoney(u?.revenueCents ?? 0)}</td>}
                    <td className="px-4 py-3 text-right"><PromoToggle id={p.id} active={p.active} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[11.5px] text-[var(--color-ink-400)] mt-3">Sales are net of VAT. A code that's turned off can't be picked on new invoices; its history stays.</p>
    </>
  );
}
