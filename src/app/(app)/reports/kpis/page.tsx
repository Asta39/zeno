import { requirePerm } from "@/lib/guard";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { KPIS, KPI_GROUPS, PERIODS, COMPARES, compareKpis, snapshotFor } from "@/lib/kpis";
import { KpiScorecardTable } from "@/components/KpiScorecardTable";
import { KpiFilters } from "./KpiFilters";
import { readKpiSearch, fmtRange, type KpiSearch } from "./params";

export const dynamic = "force-dynamic";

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

      <KpiScorecardTable
        rows={rows}
        groups={KPI_GROUPS}
        periodLabel={periodLabel}
        periodRange={fmtRange(current)}
        compareLabel={compareLabel}
        compareRange={fmtRange(prior)}
        trendHref={(key) => `/reports/kpis/${key}?${query}`}
      />
      <p className="text-[11.5px] text-[var(--color-ink-400)] mt-3">
        {KPIS.length} KPIs. Green means the change is good for the business, red means it needs attention, grey means it depends.
        Balance figures (cash, receivables, ratios) are taken at the last day of each period.
      </p>
    </>
  );
}
