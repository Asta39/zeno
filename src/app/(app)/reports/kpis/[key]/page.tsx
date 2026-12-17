import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireAnyPerm } from "@/lib/guard";
import { withOrg } from "@/lib/org";
import { nairobiDateISO } from "@/lib/timezone";
import { PageHeader } from "@/components/ui";
import { ReportChart } from "@/components/ReportCharts";
import { kpiByKey, monthlySnapshots, fmtKpi, fmtVariance, type KpiDef, type Range } from "@/lib/kpis";
import { canSeeMoney, kpiViewFor, personLabeler, staffKpiByKey } from "@/lib/staff-kpis";
import { monthlyStaffSnapshots, staffPeople } from "@/lib/staff-kpis-data";
import { readKpiSearch, fmtMonth, fmtRange, type KpiSearch } from "../params";
import { ArrowDown, ArrowUp, ChevronLeft } from "lucide-react";

export const dynamic = "force-dynamic";

type Point = { month: string; range: Range; value: number | null };

export default async function KpiTrendPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<KpiSearch>;
}) {
  const access = await requireAnyPerm(["reports", "kpis_own", "kpis_team"]);
  const [{ key }, sp] = await Promise.all([params, searchParams]);
  const { current, staff, query } = readKpiSearch(sp);

  // ── A staff KPI: one person's twelve months ────────────────────────────────
  if (key.startsWith("staff-")) {
    const def = staffKpiByKey(key);
    if (!def) notFound();
    if (def.financial && !canSeeMoney(access)) notFound();

    const people = await withOrg(() => staffPeople());
    const resolved = kpiViewFor(access, staff, people);
    if (!resolved) redirect("/home");
    const { view, self } = resolved;
    if (view.kind !== "person") notFound();

    // A `staff` value the viewer may not use falls back to their landing view;
    // never show that person's trend under the URL of someone else.
    const q = new URLSearchParams(query);
    q.set("staff", view.key);
    if (view.key !== staff) redirect(`/reports/kpis/${key}?${q}`);

    const months = await withOrg(() => monthlyStaffSnapshots(view.key, current.to, nairobiDateISO()));
    const who = view.key === self ? "My KPIs" : personLabeler(people)(view.key);
    return (
      <Trend
        title={`${who} — ${def.name}`}
        def={def}
        points={months.map((m) => ({ month: m.month, range: m.range, value: def.value(m.snapshot) }))}
        backHref={`/reports/kpis?${q}`}
      />
    );
  }

  // ── A whole-business KPI: as before ────────────────────────────────────────
  if (!access.perms.has("reports")) redirect("/home");
  const def = kpiByKey(key);
  if (!def) notFound();

  // Twelve months ending with the scorecard period's last month.
  const months = await withOrg(() => monthlySnapshots(current.to, 12));
  return (
    <Trend
      title={def.name}
      def={def}
      points={months.map((m) => ({ month: m.month, range: m.range, value: def.value(m.snapshot) }))}
      backHref={`/reports/kpis?${query}`}
    />
  );
}

function Trend({
  title,
  def,
  points,
  backHref,
}: {
  title: string;
  def: Pick<KpiDef<unknown>, "name" | "formula" | "unit" | "upIsGood">;
  points: Point[];
  backHref: string;
}) {
  const chart = points.map((p) => ({
    name: fmtMonth(p.month),
    value: p.value === null ? 0 : def.unit === "money" ? Math.round(p.value) / 100 : Math.round(p.value * 100) / 100,
  }));

  return (
    <>
      <Link href={backHref} className="no-print inline-flex items-center gap-1 text-[12.5px] text-[var(--color-ink-500)] hover:text-[var(--color-ink-900)] mb-3">
        <ChevronLeft aria-hidden className="h-3.5 w-3.5" /> KPI Scorecard
      </Link>
      <PageHeader title={title} subtitle={`${def.formula}. Monthly, ${fmtMonth(points[0].month)} to ${fmtMonth(points[points.length - 1].month)}.`} />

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
                  <td className="px-4 py-2.5">
                    {fmtRange(p.range)}
                  </td>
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
