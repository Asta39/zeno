import Link from "next/link";
import { requirePerm } from "@/lib/guard";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { KPIS, KPI_GROUPS, PERIODS, COMPARES, compareKpis, snapshotFor, fmtKpi, fmtVariance, type KpiRow } from "@/lib/kpis";
import { KpiFilters } from "./KpiFilters";
import { readKpiSearch, fmtRange, type KpiSearch } from "./params";
import { ArrowDown, ArrowUp, ChevronRight } from "lucide-react";

export const dynamic = "force-dynamic";

const TONE = {
  good: "text-[var(--color-good)]",
  bad: "text-[var(--color-bad)]",
  neutral: "text-[var(--color-ink-500)]",
};

function Change({ row, children, show }: { row: KpiRow; children: React.ReactNode; show: boolean }) {
  if (!show) return <span className="text-[var(--color-ink-400)]">N/A</span>;
  const v = row.variance ?? 0;
  return (
    <span className={`inline-flex items-center justify-end gap-1 ${TONE[row.tone]}`}>
      {children}
      {v > 0 ? <ArrowUp aria-hidden className="h-3.5 w-3.5" /> : v < 0 ? <ArrowDown aria-hidden className="h-3.5 w-3.5" /> : null}
    </span>
  );
}

export default async function KpiScorecardPage({ searchParams }: { searchParams: Promise<KpiSearch> }) {
  await requirePerm("reports");
  const sp = await searchParams;
  const { period, compare, current, prior, query } = readKpiSearch(sp);

  const [cur, prev] = await Promise.all([withOrg(() => snapshotFor(current)), withOrg(() => snapshotFor(prior))]);
  const rows = compareKpis(cur, prev);
  const periodLabel = PERIODS.find((p) => p.key === period)!.label;
  const compareLabel = COMPARES.find((c) => c.key === compare)!.label;

  return (
    <>
      <PageHeader
        title="KPI Scorecard"
        subtitle={`${fmtRange(current)} compared with ${fmtRange(prior)}. Figures come straight from your ledger.`}
      />
      <KpiFilters
        period={period}
        compare={compare}
        from={current.from}
        to={current.to}
        periods={PERIODS}
        compares={COMPARES}
      />

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] text-[13px]">
          <thead>
            <tr className="text-[11.5px] text-[var(--color-ink-500)]">
              <th className="text-left font-semibold px-4 py-3">KPI</th>
              <th className="text-right font-semibold px-4 py-3">
                {periodLabel}
                <div className="font-normal text-[var(--color-ink-400)]">{fmtRange(current)}</div>
              </th>
              <th className="text-right font-semibold px-4 py-3">
                {compareLabel}
                <div className="font-normal text-[var(--color-ink-400)]">{fmtRange(prior)}</div>
              </th>
              <th className="text-right font-semibold px-4 py-3">Variance</th>
              <th className="text-right font-semibold px-4 py-3">Variance %</th>
              <th className="px-4 py-3"><span className="sr-only">Trend</span></th>
            </tr>
          </thead>
          {KPI_GROUPS.map((group) => (
            <tbody key={group}>
              <tr className="hairline-t bg-[var(--color-ink-50)]/60">
                <td colSpan={6} className="px-4 py-2 text-[12.5px] font-semibold text-[var(--color-ink-700)]">{group}</td>
              </tr>
              {rows.filter((r) => r.def.group === group).map((r) => (
                <tr key={r.def.key} className="hairline-t group">
                  <td className="px-4 py-3">
                    <div className="text-[var(--color-ink-900)]">{r.def.name}</div>
                    <div className="text-[11.5px] text-[var(--color-ink-400)] mt-0.5 max-w-[360px]">{r.def.formula}</div>
                  </td>
                  <td className="px-4 py-3 text-right tnum">{fmtKpi(r.current, r.def.unit)}</td>
                  <td className="px-4 py-3 text-right tnum text-[var(--color-ink-600)]">{fmtKpi(r.previous, r.def.unit)}</td>
                  <td className="px-4 py-3 text-right tnum">
                    <Change row={r} show={r.variance !== null}>{fmtVariance(r.variance, r.def.unit)}</Change>
                  </td>
                  <td className="px-4 py-3 text-right tnum">
                    <Change row={r} show={r.variancePct !== null}>{r.variancePct === null ? "" : `${Math.round(r.variancePct)}%`}</Change>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`/reports/kpis/${r.def.key}?${query}`}
                      className="inline-flex items-center gap-0.5 text-[12.5px] font-medium text-[var(--color-accent-700)] hover:underline">
                      Trend <ChevronRight aria-hidden className="h-3.5 w-3.5" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <p className="text-[11.5px] text-[var(--color-ink-400)] mt-3">
        {KPIS.length} KPIs. Green means the change is good for the business, red means it needs attention, grey means it depends.
        Balance figures (cash, receivables, ratios) are taken at the last day of each period.
      </p>
    </>
  );
}
