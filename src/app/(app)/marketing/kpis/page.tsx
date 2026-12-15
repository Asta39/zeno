import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { PERIODS, COMPARES, compareKpis } from "@/lib/kpis";
import { loadMarketingData, marketingSnapshot, MARKETING_KPIS, MARKETING_KPI_GROUPS } from "@/lib/marketing-data";
import { KpiScorecardTable } from "@/components/KpiScorecardTable";
import { KpiFilters } from "../../reports/kpis/KpiFilters";
import { readKpiSearch, fmtRange, type KpiSearch } from "../../reports/kpis/params";
import { marketingAccess } from "../shared";

export const dynamic = "force-dynamic";

export default async function MarketingKpiPage({ searchParams }: { searchParams: Promise<KpiSearch> }) {
  const { money } = await marketingAccess();
  const { period, compare, current, prior, query } = readKpiSearch(await searchParams);
  const data = await withOrg(() => loadMarketingData(current.to));
  const defs = MARKETING_KPIS.filter((d) => money || !d.financial);
  const rows = compareKpis(marketingSnapshot(data, current), marketingSnapshot(data, prior), defs);

  return (
    <>
      <PageHeader
        title="Marketing KPIs"
        subtitle={`${fmtRange(current)} compared with ${fmtRange(prior)}. Leads from your contacts, sales from your invoices (net of VAT), spend from your books.`}
      />
      <KpiFilters period={period} compare={compare} from={current.from} to={current.to} periods={PERIODS} compares={COMPARES} />
      <KpiScorecardTable
        rows={rows}
        groups={MARKETING_KPI_GROUPS}
        periodLabel={PERIODS.find((p) => p.key === period)!.label}
        periodRange={fmtRange(current)}
        compareLabel={COMPARES.find((c) => c.key === compare)!.label}
        compareRange={fmtRange(prior)}
        trendHref={(key) => `/marketing/kpis/${key}?${query}`}
      />
      <p className="text-[11.5px] text-[var(--color-ink-400)] mt-3">
        {defs.length} KPIs. Green means the change is good, red means it needs attention, grey means it depends.
        Marketing spend is the Marketing &amp; Advertising account (6050).
        {!money && " Money KPIs are hidden for your role."}
      </p>
    </>
  );
}
