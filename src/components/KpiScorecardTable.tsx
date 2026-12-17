import Link from "next/link";
import { ArrowDown, ArrowUp, ChevronRight } from "lucide-react";
import { fmtKpi, fmtVariance, type KpiRow } from "@/lib/kpis";

const TONE = {
  good: "text-[var(--color-good)]",
  bad: "text-[var(--color-bad)]",
  neutral: "text-[var(--color-ink-500)]",
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRow = KpiRow<any>;

function Change({ row, children, show }: { row: AnyRow; children: React.ReactNode; show: boolean }) {
  if (!show) return <span className="text-[var(--color-ink-400)]">N/A</span>;
  const v = row.variance ?? 0;
  return (
    <span className={`inline-flex items-center justify-end gap-1 ${TONE[row.tone]}`}>
      {children}
      {v > 0 ? <ArrowUp aria-hidden className="h-3.5 w-3.5" /> : v < 0 ? <ArrowDown aria-hidden className="h-3.5 w-3.5" /> : null}
    </span>
  );
}

function TrendLink({ href }: { href: string | null }) {
  if (!href) return null;
  return (
    <Link href={href}
      className="inline-flex items-center gap-0.5 text-[12.5px] font-medium text-[var(--color-accent-700)] hover:underline">
      Trend <ChevronRight aria-hidden className="h-3.5 w-3.5" />
    </Link>
  );
}

/** The scorecard table shared by the finance and marketing KPI pages:
 *  one section per group, current vs comparison period, variance, trend link. */
export function KpiScorecardTable({
  rows,
  groups,
  periodLabel,
  periodRange,
  compareLabel,
  compareRange,
  trendHref,
}: {
  rows: AnyRow[];
  groups: readonly string[];
  periodLabel: string;
  periodRange: string;
  compareLabel: string;
  compareRange: string;
  /** Null hides the row's Trend link. */
  trendHref: (key: string) => string | null;
}) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[760px] text-[13px]">
        <thead>
          <tr className="text-[11.5px] text-[var(--color-ink-500)]">
            <th className="text-left font-semibold px-4 py-3">KPI</th>
            <th className="text-right font-semibold px-4 py-3">
              {periodLabel}
              <div className="font-normal text-[var(--color-ink-400)]">{periodRange}</div>
            </th>
            <th className="text-right font-semibold px-4 py-3">
              {compareLabel}
              <div className="font-normal text-[var(--color-ink-400)]">{compareRange}</div>
            </th>
            <th className="text-right font-semibold px-4 py-3">Variance</th>
            <th className="text-right font-semibold px-4 py-3">Variance %</th>
            <th className="px-4 py-3"><span className="sr-only">Trend</span></th>
          </tr>
        </thead>
        {groups.map((group) => {
          const groupRows = rows.filter((r) => r.def.group === group);
          if (groupRows.length === 0) return null;
          return (
            <tbody key={group}>
              <tr className="hairline-t bg-[var(--color-ink-50)]/60">
                <td colSpan={6} className="px-4 py-2 text-[12.5px] font-semibold text-[var(--color-ink-700)]">{group}</td>
              </tr>
              {groupRows.map((r) => (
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
                    <TrendLink href={trendHref(r.def.key)} />
                  </td>
                </tr>
              ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}
