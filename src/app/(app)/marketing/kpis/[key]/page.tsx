import Link from "next/link";
import { notFound } from "next/navigation";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { ReportChart } from "@/components/ReportCharts";
import { fmtKpi, fmtVariance } from "@/lib/kpis";
import { loadMarketingData, monthlyMarketingSnapshots, marketingKpiByKey } from "@/lib/marketing-data";
import { readKpiSearch, fmtMonth, fmtRange, type KpiSearch } from "../../../reports/kpis/params";
import { marketingAccess } from "../../shared";
import { ArrowDown, ArrowUp, ChevronLeft } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function MarketingKpiTrendPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<KpiSearch>;
}) {
  const { money } = await marketingAccess();
  const [{ key }, sp] = await Promise.all([params, searchParams]);
  const def = marketingKpiByKey(key);
  if (!def || (def.financial && !money)) notFound();
  const { current, query } = readKpiSearch(sp);

  const data = await withOrg(() => loadMarketingData(current.to));
  const points = monthlyMarketingSnapshots(data, current.to, 12).map((m) => ({ month: m.month, range: m.range, value: def.value(m.snapshot) }));
  const chart = points.map((p) => ({
    name: fmtMonth(p.month),
    value: p.value === null ? 0 : def.unit === "money" ? Math.round(p.value) / 100 : Math.round(p.value * 100) / 100,
  }));

  return (
    <>
      <Link href={`/marketing/kpis?${query}`} className="no-print inline-flex items-center gap-1 text-[12.5px] text-[var(--color-ink-500)] hover:text-[var(--color-ink-900)] mb-3">
        <ChevronLeft aria-hidden className="h-3.5 w-3.5" /> Marketing KPIs
      </Link>
      <PageHeader title={def.name} subtitle={`${def.formula}. Monthly, ${fmtMonth(points[0].month)} to ${fmtMonth(points[points.length - 1].month)}.`} />

      <div className="mb-5">
        <ReportChart title={`${def.name} by month`} kind="line" data={chart} money={def.unit === "money"} height={300} />
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[520px] text-[13px]">
          <thead>
            <tr className="text-[11.5px] text-[var(--color-ink-500)]">
              <th className="text-left font-semibold px-4 py-3">Month</th>
              <th className="text-right font-semibold px-4 py-3">{def.name}</th>
              <th className="text-right font-semibold px-4 py-3">Change on previous month</th>
            </tr>
          </thead>
          <tbody>
            {[...points].reverse().map((p, i, arr) => {
              const before = arr[i + 1]?.value ?? null;
              const change = p.value !== null && before !== null ? p.value - before : null;
              const good = change === null || change === 0 || def.upIsGood === null ? null : change > 0 === def.upIsGood;
              const tone = good === null ? "text-[var(--color-ink-500)]" : good ? "text-[var(--color-good)]" : "text-[var(--color-bad)]";
              return (
                <tr key={p.month} className="hairline-t">
                  <td className="px-4 py-2.5">{fmtRange(p.range)}</td>
                  <td className="px-4 py-2.5 text-right tnum">{fmtKpi(p.value, def.unit)}</td>
                  <td className={`px-4 py-2.5 text-right tnum ${tone}`}>
                    {change === null ? "—" : (
                      <span className="inline-flex items-center gap-1">
                        {fmtVariance(change, def.unit)}
                        {change > 0 ? <ArrowUp aria-hidden className="h-3.5 w-3.5" /> : change < 0 ? <ArrowDown aria-hidden className="h-3.5 w-3.5" /> : null}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
