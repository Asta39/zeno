import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import { compareKpis, fmtKpi, fmtVariance, type KpiDef, type KpiRow } from "@/lib/kpis";
import type { PersonKey, StaffSnapshot } from "@/lib/staff-kpis";

const TONE = {
  good: "text-[var(--color-good)]",
  bad: "text-[var(--color-bad)]",
  neutral: "text-[var(--color-ink-500)]",
};

export interface StaffTableRow {
  key: PersonKey;
  label: string;
  /** Their scorecard; null for name-only, Not recorded and Not linked rows. */
  href: string | null;
  cur: StaffSnapshot;
  prev: StaffSnapshot;
}

function Cell({ row, hidden }: { row: KpiRow<StaffSnapshot>; hidden: boolean }) {
  if (hidden) return <span className="text-[var(--color-ink-400)]">—</span>;
  return (
    <>
      <div>{fmtKpi(row.current, row.def.unit)}</div>
      {row.variance !== null && (
        <div className={`text-[11.5px] mt-0.5 ${TONE[row.tone]}`}>{fmtVariance(row.variance, row.def.unit)}</div>
      )}
    </>
  );
}

/**
 * The All staff comparison: one row per person, a column per team KPI, each
 * cell the current value with its change on the comparison period beneath
 * (same colours as the scorecard), then the Total row. Headers sort on the
 * server. With `hideMoney`, money columns show "—" and can't be sorted on.
 */
export function StaffKpiTable({
  rows,
  total,
  teamColumns,
  compareLabel,
  sort,
  dir,
  sortHref,
  hideMoney,
}: {
  rows: StaffTableRow[];
  total: { cur: StaffSnapshot; prev: StaffSnapshot };
  teamColumns: KpiDef<StaffSnapshot>[];
  compareLabel: string;
  sort: string;
  dir: "asc" | "desc";
  sortHref: (col: string, dir: "asc" | "desc") => string;
  hideMoney: boolean;
}) {
  const hidden = (def: KpiDef<StaffSnapshot>) => hideMoney && !!def.financial;
  const nameCell = "px-4 py-3 text-left sticky left-0 z-10 whitespace-nowrap";

  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[960px] text-[13px]">
        <thead>
          <tr className="text-[11.5px] text-[var(--color-ink-500)]">
            <th className={`${nameCell} bg-white font-semibold`}>Staff</th>
            {teamColumns.map((def) => {
              const active = def.key === sort;
              const next = active && dir === "desc" ? "asc" : "desc";
              return (
                <th key={def.key} className="text-right font-semibold px-4 py-3 whitespace-nowrap"
                  aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}>
                  {hidden(def) ? (
                    def.name
                  ) : (
                    <Link href={sortHref(def.key, next)} className="inline-flex items-center gap-1 hover:text-[var(--color-ink-900)]">
                      {def.name}
                      {active && (dir === "asc"
                        ? <ArrowUp aria-hidden className="h-3 w-3" />
                        : <ArrowDown aria-hidden className="h-3 w-3" />)}
                    </Link>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr className="hairline-t">
              <td colSpan={teamColumns.length + 1} className="px-4 py-6 text-center text-[var(--color-ink-400)]">
                No invoices, payments or quotes in either period.
              </td>
            </tr>
          )}
          {rows.map((r) => {
            const cells = compareKpis(r.cur, r.prev, teamColumns);
            return (
              <tr key={r.key} className="hairline-t">
                <td className={`${nameCell} bg-white`}>
                  {r.href ? (
                    <Link href={r.href} className="font-medium text-[var(--color-accent-700)] hover:underline">{r.label}</Link>
                  ) : (
                    <span className="text-[var(--color-ink-700)]">{r.label}</span>
                  )}
                </td>
                {cells.map((c) => (
                  <td key={c.def.key} className="px-4 py-3 text-right tnum align-top whitespace-nowrap">
                    <Cell row={c} hidden={hidden(c.def)} />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="hairline-t bg-[var(--color-ink-50)] font-semibold">
            <td className={`${nameCell} bg-[var(--color-ink-50)]`}>Total</td>
            {compareKpis(total.cur, total.prev, teamColumns).map((c) => (
              <td key={c.def.key} className="px-4 py-3 text-right tnum align-top whitespace-nowrap">
                <Cell row={c} hidden={hidden(c.def)} />
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
      <p className="px-4 py-2 hairline-t text-[11.5px] text-[var(--color-ink-400)]">
        Under each value: the change against {compareLabel}.
      </p>
    </div>
  );
}
