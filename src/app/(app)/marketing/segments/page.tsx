import Link from "next/link";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { todayISO } from "@/lib/money";
import { CONSENT, isConsent } from "@/lib/marketing";
import { loadMarketingData, segmentCustomers, SEGMENTS, WIN_BACK, type SegmentKey } from "@/lib/marketing-data";
import { marketingAccess, fmtMoney } from "../shared";
import { SaveSegmentButton } from "./SaveSegmentButton";

export const dynamic = "force-dynamic";

const TIER = { high: "High", mid: "Medium", low: "Low" } as const;

export default async function SegmentsPage({ searchParams }: { searchParams: Promise<{ segment?: string }> }) {
  const { access } = await marketingAccess();
  // A single customer's spend is their statement, not an aggregate: only
  // roles that see the books get amounts here; everyone gets the value tier.
  const showAmounts = access.perms.has("financials");
  const sp = await searchParams;
  const today = todayISO();
  const data = await withOrg(() => loadMarketingData(today));
  const members = segmentCustomers(data, today);

  const selected: SegmentKey | "win_back" | null =
    sp.segment === "win_back" ? "win_back" : SEGMENTS.some((s) => s.key === sp.segment) ? (sp.segment as SegmentKey) : null;
  const inSelected = (k: SegmentKey) => (selected === "win_back" ? WIN_BACK.includes(k) : k === selected);
  const rows = selected
    ? members.filter((m) => inSelected(m.segment)).sort((a, b) => b.revenueCents - a.revenueCents || (a.contact.name < b.contact.name ? -1 : 1))
    : [];
  const title = selected === "win_back" ? "Win-back list" : SEGMENTS.find((s) => s.key === selected)?.name;
  const count = (k: SegmentKey) => members.filter((m) => m.segment === k).length;
  const winBack = members.filter((m) => WIN_BACK.includes(m.segment)).length;

  return (
    <>
      <PageHeader
        title="Customer segments"
        subtitle="Customers grouped by how recently and how often they buy, from your invoices. Updated every time you open this page."
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 mb-6">
        <Link
          href="/marketing/segments?segment=win_back"
          className={`card p-4 hover:shadow-md transition-shadow ${selected === "win_back" ? "ring-2 ring-[var(--color-accent-500)]" : ""}`}
        >
          <div className="text-[12.5px] text-[var(--color-ink-600)]">Win-back list</div>
          <div className="stat-figure tnum text-[28px] mt-1" style={{ fontWeight: 250 }}>{winBack}</div>
          <div className="text-[11.5px] text-[var(--color-ink-400)] mt-1">At risk, needs attention and lapsed together</div>
        </Link>
        {SEGMENTS.map((s) => (
          <Link
            key={s.key}
            href={`/marketing/segments?segment=${s.key}`}
            className={`card p-4 hover:shadow-md transition-shadow ${selected === s.key ? "ring-2 ring-[var(--color-accent-500)]" : ""}`}
          >
            <div className="text-[12.5px] text-[var(--color-ink-600)]">{s.name}</div>
            <div className="stat-figure tnum text-[28px] mt-1" style={{ fontWeight: 250 }}>{count(s.key)}</div>
            <div className="text-[11.5px] text-[var(--color-ink-400)] mt-1">{s.rule}</div>
            <div className="text-[11.5px] text-[var(--color-ink-600)] mt-1">{s.action}</div>
          </Link>
        ))}
      </div>

      {selected && (
        <section>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <h2 className="text-[15px] font-semibold">{title} <span className="text-[var(--color-ink-400)] font-normal tnum">({rows.length})</span></h2>
            {rows.length > 0 && <SaveSegmentButton segment={selected} canSms={access.perms.has("campaigns")} />}
          </div>
          {rows.length === 0 ? (
            <p className="card p-5 text-[13px] text-[var(--color-ink-400)]">Nobody here right now.</p>
          ) : (
            <div className="card overflow-x-auto">
              <table className="w-full min-w-[820px] text-[13px]">
                <thead>
                  <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                    <th className="text-left font-semibold px-4 py-2.5">Customer</th>
                    <th className="text-left font-semibold px-4 py-2.5">Source</th>
                    <th className="text-right font-semibold px-4 py-2.5">Orders</th>
                    <th className="text-left font-semibold px-4 py-2.5">Last order</th>
                    <th className="text-left font-semibold px-4 py-2.5">Value</th>
                    {showAmounts && <th className="text-right font-semibold px-4 py-2.5">Sales to date</th>}
                    <th className="text-left font-semibold px-4 py-2.5">Messages</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 300).map((m) => {
                    const consent = isConsent(m.contact.consent) ? m.contact.consent : "unknown";
                    return (
                      <tr key={m.contact.id} className="hairline-t">
                        <td className="px-4 py-2.5">
                          <Link href={`/contacts/${m.contact.id}`} className="font-medium hover:underline">{m.contact.name}</Link>
                          {!m.contact.phone && <div className="text-[11px] text-[var(--color-ink-400)]">No phone number</div>}
                        </td>
                        <td className="px-4 py-2.5 text-[var(--color-ink-600)]">{m.contact.source ?? "—"}</td>
                        <td className="px-4 py-2.5 text-right tnum">{m.orders}</td>
                        <td className="px-4 py-2.5 tnum">
                          {m.lastOrder ?? "—"}
                          {m.daysSinceLast !== null && <span className="text-[var(--color-ink-400)]"> · {m.daysSinceLast}d ago</span>}
                        </td>
                        <td className="px-4 py-2.5">{m.valueTier ? TIER[m.valueTier] : "—"}</td>
                        {showAmounts && <td className="px-4 py-2.5 text-right tnum">{fmtMoney(m.revenueCents)}</td>}
                        <td className={`px-4 py-2.5 ${consent === "opted_out" ? "text-[var(--color-bad)]" : "text-[var(--color-ink-500)]"}`}>{CONSENT[consent]}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {rows.length > 300 && <p className="px-4 py-3 text-[12px] text-[var(--color-ink-400)] hairline-t">Showing the first 300. Save as a group to reach all {rows.length}.</p>}
            </div>
          )}
          <p className="text-[11.5px] text-[var(--color-ink-400)] mt-3">
            Value is where a customer's total sales (net of VAT) sit among all buyers: the top 20% are high, the bottom 20% low.
            Opted-out customers stay in the group but are skipped when an SMS is sent.
          </p>
        </section>
      )}
    </>
  );
}
