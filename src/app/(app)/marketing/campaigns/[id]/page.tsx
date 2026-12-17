import Link from "next/link";
import { notFound } from "next/navigation";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, promoCodes, campaigns as smsCampaigns } from "@/db";
import { and, desc, eq } from "drizzle-orm";
import { todayISO } from "@/lib/money";
import { CAMPAIGN_STATUSES } from "@/lib/marketing";
import { loadMarketingData, campaignResults, campaignLinks, promoResults } from "@/lib/marketing-data";
import { marketingAccess, Tile, fmtMoney, discountLabel } from "../../shared";
import { CampaignForm } from "../CampaignForm";
import { PromoCodeForm, PromoToggle } from "../../promo-codes/PromoCodeForm";
import { ChevronLeft } from "lucide-react";

export const dynamic = "force-dynamic";

const DOC_HREF: Record<string, string> = { bill: "/purchases/bills", expense: "/purchases/expenses" };

export default async function CampaignDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { access, money } = await marketingAccess();
  const id = Number((await params).id);
  const today = todayISO();
  const { data, links, codes, blasts } = await withOrg(async () => ({
    data: await loadMarketingData(today),
    links: await campaignLinks(),
    codes: await db.select().from(promoCodes).where(and(eq(promoCodes.orgId, access.orgId), eq(promoCodes.marketingCampaignId, id))).orderBy(desc(promoCodes.id)),
    blasts: await db.select().from(smsCampaigns).where(and(eq(smsCampaigns.orgId, access.orgId), eq(smsCampaigns.marketingCampaignId, id))).orderBy(desc(smsCampaigns.id)),
  }));
  const c = links.campaigns.find((x) => x.id === id);
  if (!c) notFound();

  const r = campaignResults(data, links.promoCampaign, links.smsToCampaign, today).get(id);
  const used = promoResults(data);
  const leads = data.contacts.filter((x) => x.campaignId === id).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const spendDocs = data.spendDocs.filter((d) => d.campaignId === id).sort((a, b) => (a.date < b.date ? 1 : -1));
  const spend = r?.spendCents ?? 0;
  const sales = r?.revenueCents ?? 0;
  const won = r?.customersWon ?? 0;
  const statusLabel = CAMPAIGN_STATUSES.find((s) => s.key === c.status)?.label ?? c.status;

  return (
    <>
      <Link href="/marketing/campaigns" className="inline-flex items-center gap-1 text-[12.5px] text-[var(--color-ink-500)] hover:text-[var(--color-ink-900)] mb-3">
        <ChevronLeft aria-hidden className="h-3.5 w-3.5" /> Campaigns
      </Link>
      <PageHeader
        title={c.name}
        subtitle={[statusLabel, c.channel, c.startDate && `${c.startDate}${c.endDate ? ` to ${c.endDate}` : " onwards"}`, c.goal && `Goal: ${c.goal}`].filter(Boolean).join(" · ")}
      />
      <div className="mb-5">
        <CampaignForm
          money={money}
          initial={{ id: c.id, name: c.name, channel: c.channel, goal: c.goal, startDate: c.startDate, endDate: c.endDate, budgetCents: c.budgetCents, status: c.status, notes: c.notes }}
        />
      </div>
      {c.notes && <p className="card p-4 mb-5 text-[13px] text-[var(--color-ink-600)] whitespace-pre-line">{c.notes}</p>}

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 mb-6">
        <Tile label="Leads" value={String(r?.leads ?? 0)} sub="Contacts credited to this campaign" />
        <Tile label="Customers won" value={String(won)} sub={r?.leads ? `${Math.round((won / r.leads) * 100)}% of leads bought` : "Leads who have bought"} />
        <Tile label="SMS delivered" value={String(r?.smsSent ?? 0)} sub={`${blasts.length} SMS blast${blasts.length === 1 ? "" : "s"}`} />
        {money && (
          <>
            <Tile
              label="Spend"
              value={fmtMoney(spend)}
              tone={c.budgetCents > 0 && spend > c.budgetCents ? "bad" : undefined}
              sub={c.budgetCents > 0 ? `${Math.round((spend / c.budgetCents) * 100)}% of ${fmtMoney(c.budgetCents)} budget` : "No budget set"}
            />
            <Tile label="Sales" value={fmtMoney(sales)} sub={`${r?.attributedInvoices ?? 0} invoices, net of VAT`} />
            <Tile
              label="Sales per KSh spent"
              value={spend > 0 ? (sales / spend).toFixed(2) : "—"}
              tone={spend > 0 ? (sales >= spend ? "good" : "bad") : undefined}
              sub={won > 0 && spend > 0 ? `${fmtMoney(spend / won)} per customer won` : "Tag spend to see this"}
            />
          </>
        )}
      </div>
      {money && sales > 0 && (
        <p className="text-[11.5px] text-[var(--color-ink-400)] -mt-3 mb-6">
          {fmtMoney(r!.revenueFromLeadsCents)} from customers this campaign brought in, {fmtMoney(r!.revenueFromTagsCents)} from invoices tagged with it or its promo codes.
        </p>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 mb-6">
        <Tile label="Quotes sent" value={String(r?.quotesSent ?? 0)} sub="Tagged with this campaign, or to its leads" />
        {money && (
          <>
            <Tile label="Open quotes" value={fmtMoney(r?.openQuoteCents ?? 0)} sub="Waiting for an answer, net of VAT" />
            <Tile label="Won from quotes" value={fmtMoney(r?.wonFromQuotesCents ?? 0)} sub="Invoices made from its quotes, net of VAT" />
          </>
        )}
      </div>

      <section className="mb-6">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[14px] font-semibold">Promo codes</h2>
        </div>
        <div className="mb-3"><PromoCodeForm campaigns={[]} campaignId={c.id} /></div>
        {codes.length > 0 && (
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[560px] text-[13px]">
              <thead>
                <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                  <th className="text-left font-semibold px-4 py-2.5">Code</th>
                  <th className="text-left font-semibold px-4 py-2.5">Offer</th>
                  <th className="text-right font-semibold px-4 py-2.5">Invoices</th>
                  {money && <th className="text-right font-semibold px-4 py-2.5">Sales</th>}
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {codes.map((p) => (
                  <tr key={p.id} className={`hairline-t ${p.active ? "" : "text-[var(--color-ink-400)]"}`}>
                    <td className="px-4 py-2.5 font-semibold tracking-wide">
                      {p.code}
                      {p.partner && <span className="ml-2 font-normal text-[11.5px] text-[var(--color-ink-400)]">{p.partner}</span>}
                    </td>
                    <td className="px-4 py-2.5">{discountLabel(p)}</td>
                    <td className="px-4 py-2.5 text-right tnum">{used.get(p.id)?.invoices ?? 0}</td>
                    {money && <td className="px-4 py-2.5 text-right tnum">{fmtMoney(used.get(p.id)?.revenueCents ?? 0)}</td>}
                    <td className="px-4 py-2.5 text-right"><PromoToggle id={p.id} active={p.active} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="card overflow-x-auto">
          <h2 className="text-[14px] font-semibold px-4 pt-4 pb-2">Leads ({leads.length})</h2>
          {leads.length === 0 ? (
            <p className="px-4 pb-4 text-[12.5px] text-[var(--color-ink-400)]">
              Pick this campaign under &ldquo;Marketing campaign&rdquo; when adding or editing a customer.
            </p>
          ) : (
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                  <th className="text-left font-semibold px-4 py-2">Contact</th>
                  <th className="text-left font-semibold px-4 py-2">Added</th>
                  <th className="text-left font-semibold px-4 py-2">First purchase</th>
                </tr>
              </thead>
              <tbody>
                {leads.slice(0, 50).map((l) => (
                  <tr key={l.id} className="hairline-t">
                    <td className="px-4 py-2"><Link href={`/contacts/${l.id}`} className="hover:underline">{l.name}</Link></td>
                    <td className="px-4 py-2 tnum text-[var(--color-ink-500)]">{l.createdAt}</td>
                    <td className="px-4 py-2 tnum">{data.firstInvoice.get(l.id) ?? <span className="text-[var(--color-ink-400)]">Not yet</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {money && (
          <section className="card overflow-x-auto">
            <h2 className="text-[14px] font-semibold px-4 pt-4 pb-2">Spend ({spendDocs.length})</h2>
            {spendDocs.length === 0 ? (
              <p className="px-4 pb-4 text-[12.5px] text-[var(--color-ink-400)]">
                Pick this campaign under &ldquo;Marketing campaign&rdquo; on a bill or expense (ad top-ups, printing, creator fees).
              </p>
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                    <th className="text-left font-semibold px-4 py-2">Document</th>
                    <th className="text-left font-semibold px-4 py-2">Paid to</th>
                    <th className="text-left font-semibold px-4 py-2">Date</th>
                    <th className="text-right font-semibold px-4 py-2">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {spendDocs.map((d) => (
                    <tr key={d.id} className="hairline-t">
                      <td className="px-4 py-2"><Link href={`${DOC_HREF[d.type]}/${d.id}`} className="hover:underline">{d.number}</Link></td>
                      <td className="px-4 py-2 truncate max-w-[180px]">{d.contactName ?? "—"}</td>
                      <td className="px-4 py-2 tnum text-[var(--color-ink-500)]">{d.date}</td>
                      <td className="px-4 py-2 text-right tnum">{fmtMoney(d.netCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}

        {blasts.length > 0 && (
          <section className="card overflow-x-auto">
            <h2 className="text-[14px] font-semibold px-4 pt-4 pb-2">SMS blasts</h2>
            <table className="w-full text-[13px]">
              <tbody>
                {blasts.map((b) => (
                  <tr key={b.id} className="hairline-t">
                    <td className="px-4 py-2">{b.name}</td>
                    <td className="px-4 py-2 text-[var(--color-ink-500)]">{b.status === "draft" ? "Draft" : `${b.successCount}/${b.recipientCount} sent`}</td>
                    <td className="px-4 py-2 tnum text-[var(--color-ink-500)]">{b.sentAt?.slice(0, 10) ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </>
  );
}
