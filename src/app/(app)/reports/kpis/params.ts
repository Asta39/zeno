import { PERIODS, COMPARES, resolvePeriod, compareRange, type PeriodKey, type CompareKey, type Range } from "@/lib/kpis";
import { todayISO } from "@/lib/money";

export type KpiSearch = { period?: string; compare?: string; from?: string; to?: string };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "1 Nov – 30 Nov 2026", or "1 Nov 2026 – 15 Jan 2027" across years. */
export function fmtRange(r: Range): string {
  const d = (iso: string, year: boolean) =>
    `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}${year ? ` ${iso.slice(0, 4)}` : ""}`;
  const sameYear = r.from.slice(0, 4) === r.to.slice(0, 4);
  return `${d(r.from, !sameYear)} – ${d(r.to, true)}`;
}

export function fmtMonth(ym: string): string {
  return `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;
}

export function readKpiSearch(sp: KpiSearch) {
  const period = (PERIODS.some((p) => p.key === sp.period) ? sp.period : "last_month") as PeriodKey;
  const compare = (COMPARES.some((c) => c.key === sp.compare) ? sp.compare : "previous_period") as CompareKey;
  const resolved = resolvePeriod(period, todayISO(), { from: sp.from, to: sp.to });
  const prior = compareRange(resolved, compare);
  const query = new URLSearchParams({ period, compare });
  if (period === "custom") {
    query.set("from", resolved.range.from);
    query.set("to", resolved.range.to);
  }
  return { period, compare, current: resolved.range, prior, query: query.toString() };
}
