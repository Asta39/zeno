import { redirect } from "next/navigation";
import { requireAnyPerm } from "@/lib/guard";
import { withOrg } from "@/lib/org";
import { nairobiDateISO } from "@/lib/timezone";
import { PageHeader } from "@/components/ui";
import { KPIS, KPI_GROUPS, PERIODS, COMPARES, compareKpis, daysBetween, snapshotFor, type Range } from "@/lib/kpis";
import {
  STAFF_KPIS, STAFF_KPI_GROUPS, TEAM_COLUMNS,
  buildStaffSnapshots, canSeeMoney, kpiViewFor, memberIdOf, sortTeam, staffKpiByKey, sumSnapshots, teamKeys,
  type PersonKey, type StaffSnapshot,
} from "@/lib/staff-kpis";
import { loadStaffFacts, staffPeople } from "@/lib/staff-kpis-data";
import { KpiScorecardTable } from "@/components/KpiScorecardTable";
import { StaffKpiTable, type StaffTableRow } from "@/components/StaffKpiTable";
import { KpiFilters } from "./KpiFilters";
import { readKpiSearch, fmtRange, type KpiSearch } from "./params";

export const dynamic = "force-dynamic";

const emptySnapshot = (r: Range): StaffSnapshot => sumSnapshots([], daysBetween(r.from, r.to));

export default async function KpiScorecardPage({ searchParams }: { searchParams: Promise<KpiSearch> }) {
  const access = await requireAnyPerm(["reports", "kpis_own", "kpis_team"]);
  const sp = await searchParams;
  const { period, compare, current, prior, staff, sort, dir, query } = readKpiSearch(sp);

  const people = await withOrg(() => staffPeople());
  const resolved = kpiViewFor(access, staff, people);
  if (!resolved) redirect("/home");
  const { view, canBusiness, canTeam, canOwn, self } = resolved;
  const hideMoney = !canSeeMoney(access);

  // The `staff` value of the view actually shown (a value the viewer may not
  // use has been replaced by their landing view), carried by every link.
  const viewStaff = view.kind === "business" ? "" : view.kind === "all" ? "all" : view.key;
  const viewQuery = (() => {
    const q = new URLSearchParams(query);
    if (viewStaff) q.set("staff", viewStaff);
    else q.delete("staff");
    return q.toString();
  })();
  const withStaff = (key: string) => {
    const q = new URLSearchParams(viewQuery);
    q.set("staff", key);
    return q.toString();
  };

  // Staff figures: only the staff views load them, so the Whole business view
  // costs and behaves as before. One load up to the later period end serves
  // both periods.
  const needStaff = view.kind !== "business";
  const [business, staffData] = await Promise.all([
    view.kind === "business"
      ? Promise.all([withOrg(() => snapshotFor(current)), withOrg(() => snapshotFor(prior))])
      : null,
    needStaff
      ? withOrg(async () => {
          const to = current.to > prior.to ? current.to : prior.to;
          const { facts, namesOnly } = await loadStaffFacts(to, nairobiDateISO());
          return { cur: buildStaffSnapshots(facts, current), prev: buildStaffSnapshots(facts, prior), namesOnly };
        })
      : null,
  ]);

  const nameOf = new Map<PersonKey, string>();
  for (const p of [...people, ...(staffData?.namesOnly ?? [])]) if (p.name.trim()) nameOf.set(p.key, p.name);
  const labelOf = (k: PersonKey): string => {
    if (k === "none") return "Not recorded";
    if (k === "unlinked") return "Not linked to an invoice";
    const known = nameOf.get(k);
    if (known) return known;
    if (k.startsWith("n:")) return k.slice(2);
    if (k === "owner") return "Owner";
    return `Member ${memberIdOf(k)}`;
  };

  // Staff select: Whole business (reports), All staff and everyone (kpis_team),
  // otherwise just the viewer's own scorecard (kpis_own).
  const staffOptions: { value: string; label: string }[] = [];
  if (canBusiness) staffOptions.push({ value: "", label: "Whole business" });
  if (canTeam) {
    staffOptions.push({ value: "all", label: "All staff" });
    for (const p of people) {
      // Inactive members: in the staff views, only those with figures in either
      // period; in the Whole business view (no staff figures loaded), all of them.
      if (!p.active && staffData && !staffData.cur.has(p.key) && !staffData.prev.has(p.key)) continue;
      staffOptions.push({ value: p.key, label: p.active ? labelOf(p.key) : `${labelOf(p.key)} (inactive)` });
    }
    // A person opened by URL who isn't listed (a name-only creator) still shows as picked.
    if (view.kind === "person" && !staffOptions.some((o) => o.value === view.key)) {
      staffOptions.push({ value: view.key, label: labelOf(view.key) });
    }
  } else if (canOwn && self) {
    staffOptions.push({ value: self, label: labelOf(self) });
  }

  const periodLabel = PERIODS.find((p) => p.key === period)!.label;
  const compareLabel = COMPARES.find((c) => c.key === compare)!.label;
  const filters = (
    <KpiFilters
      period={period}
      compare={compare}
      from={current.from}
      to={current.to}
      periods={PERIODS}
      compares={COMPARES}
      staffOptions={staffOptions}
      staff={viewStaff}
    />
  );

  // ── Whole business: exactly as before ──────────────────────────────────────
  if (view.kind === "business") {
    const [cur, prev] = business!;
    const rows = compareKpis(cur, prev);
    return (
      <>
        <PageHeader
          title="KPI Scorecard"
          subtitle={`${fmtRange(current)} compared with ${fmtRange(prior)}. Figures come straight from your ledger.`}
        />
        {filters}

        <KpiScorecardTable
          rows={rows}
          groups={KPI_GROUPS}
          periodLabel={periodLabel}
          periodRange={fmtRange(current)}
          compareLabel={compareLabel}
          compareRange={fmtRange(prior)}
          trendHref={(key) => `/reports/kpis/${key}?${viewQuery}`}
        />
        <p className="text-[11.5px] text-[var(--color-ink-400)] mt-3">
          {KPIS.length} KPIs. Green means the change is good for the business, red means it needs attention, grey means it depends.
          Balance figures (cash, receivables, ratios) are taken at the last day of each period.
        </p>
      </>
    );
  }

  const { cur, prev } = staffData!;
  const moneyNote = hideMoney ? " Money KPIs are hidden for your role." : "";

  // ── All staff: side by side ────────────────────────────────────────────────
  if (view.kind === "all") {
    const columns = TEAM_COLUMNS.map((k) => staffKpiByKey(k)!);
    const toRow = (key: PersonKey): StaffTableRow & { values: Record<string, number | null> } => {
      const c = cur.get(key) ?? emptySnapshot(current);
      return {
        key,
        label: labelOf(key),
        href: key === "owner" || memberIdOf(key) !== null ? `/reports/kpis?${withStaff(key)}` : null,
        cur: c,
        prev: prev.get(key) ?? emptySnapshot(prior),
        values: Object.fromEntries(columns.map((d) => [d.key, d.value(c)])),
      };
    };
    const keys = teamKeys(cur, prev);
    const all = keys.map(toRow);
    // Without money visibility a money column can't order the table (the order would give the figures away).
    const sortBy = hideMoney && staffKpiByKey(sort)?.financial ? "staff-invoice-count" : sort;
    const named = all
      .filter((r) => r.key !== "none" && r.key !== "unlinked")
      .sort((a, b) => a.label.localeCompare(b.label));
    const rows = [...sortTeam(named, sortBy, dir), ...all.filter((r) => r.key === "none" || r.key === "unlinked")];
    const total = {
      cur: sumSnapshots(all.map((r) => r.cur), daysBetween(current.from, current.to)),
      prev: sumSnapshots(all.map((r) => r.prev), daysBetween(prior.from, prior.to)),
    };

    return (
      <>
        <PageHeader title="KPI Scorecard" subtitle={`Staff, ${fmtRange(current)} compared with ${fmtRange(prior)}.`} />
        {filters}
        <StaffKpiTable
          rows={rows}
          total={total}
          teamColumns={columns}
          compareLabel={`${compareLabel.toLowerCase()} (${fmtRange(prior)})`}
          sort={sortBy}
          dir={dir}
          sortHref={(col, d) => `/reports/kpis?${viewQuery}&${new URLSearchParams({ sort: col, dir: d })}`}
          hideMoney={hideMoney}
        />
        <p className="text-[11.5px] text-[var(--color-ink-400)] mt-3">
          Each person&apos;s invoices, the payments on them, and their quotes. Green means the change is good, red means it needs attention, grey means it depends.
          Payments not tied to an invoice (such as opening balances) are listed on their own, so the total matches the whole business.{moneyNote}
        </p>
      </>
    );
  }

  // ── One person's scorecard ─────────────────────────────────────────────────
  const key = view.key;
  const mine = key === self;
  const rows = compareKpis(cur.get(key) ?? emptySnapshot(current), prev.get(key) ?? emptySnapshot(prior), STAFF_KPIS).map((r) =>
    hideMoney && r.def.financial
      ? { ...r, current: null, previous: null, variance: null, variancePct: null, tone: "neutral" as const }
      : r
  );

  return (
    <>
      <PageHeader
        title={mine ? "My KPIs" : `${labelOf(key)}'s KPIs`}
        subtitle={`${fmtRange(current)} compared with ${fmtRange(prior)}. ${mine ? "Your" : "Their"} invoices, the payments on them, and ${mine ? "your" : "their"} quotes.`}
      />
      {filters}
      <KpiScorecardTable
        rows={rows}
        groups={STAFF_KPI_GROUPS}
        periodLabel={periodLabel}
        periodRange={fmtRange(current)}
        compareLabel={compareLabel}
        compareRange={fmtRange(prior)}
        trendHref={(k) => (hideMoney && staffKpiByKey(k)?.financial ? null : `/reports/kpis/${k}?${viewQuery}`)}
      />
      <p className="text-[11.5px] text-[var(--color-ink-400)] mt-3">
        {STAFF_KPIS.length} KPIs. Green means the change is good, red means it needs attention, grey means it depends.
        Owed is taken at the last day of each period.{moneyNote}
      </p>
    </>
  );
}
