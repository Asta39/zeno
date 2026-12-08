import { DocList } from "@/components/DocList";
import { requirePerm } from "@/lib/guard";
import { withOrg } from "@/lib/org";
import { expenseSummary } from "@/lib/purchase-summary";
import { GlassRow, GlassStat, type Trend } from "@/components/GlassWidgets";

export const dynamic = "force-dynamic";

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  await requirePerm("expenses");
  const sp = await searchParams;
  const s = await withOrg(() => expenseSummary());
  const thisMonth = s.monthly[s.monthly.length - 1];
  const trend: Trend = { values: s.monthly, months: s.months, label: "Spent per month", kind: "monthly", upIsGood: false };
  const avg = Math.round(s.monthly.reduce((a, b) => a + b, 0) / s.monthly.length);
  const vsAvg = avg > 0 ? Math.round(((thisMonth - avg) / avg) * 100) : 0;

  const summary = (
    <GlassRow cols={4}>
      <GlassStat i={0} icon="receipt" label="Spent this month" chip={s.months[s.months.length - 1]} cents={thisMonth}
        caption="paid on the spot" trend={trend} color="#F5A623" />
      <GlassStat i={1} icon="chart-line" label="Monthly average" cents={avg} caption="last 6 months"
        insight={thisMonth === 0 ? "Nothing spent yet this month" : Math.abs(vsAvg) < 5 ? "This month is on track with normal" : vsAvg > 0 ? `This month is ${vsAvg}% above normal` : `This month is ${-vsAvg}% below normal`}
        tone={thisMonth === 0 ? undefined : vsAvg > 15 ? "bad" : "good"} />
      <GlassStat i={2} icon="folders" label="Biggest category" value={s.topCategory?.name ?? "—"} caption={`${s.year} so far`}
        share={s.topCategory ? { pct: pct(s.topCategory.cents, s.ytdCents), color: "#8B5CF6", label: `${pct(s.topCategory.cents, s.ytdCents)}% of the year's spend` } : undefined}
        insight={s.topCategory ? undefined : "No categorized spend yet"} />
      <GlassStat i={3} icon="bag" label="Spent this year" cents={s.ytdCents} caption={`${s.ytdCount} expenses in ${s.year}`}
        trailing={s.topVendor ? `Most to ${s.topVendor.name}` : undefined}
        trend={{ values: s.monthly.map((_, i) => s.monthly.slice(0, i + 1).reduce((a, b) => a + b, 0)), months: s.months, label: "Running total, 6 months", kind: "cumulative", upIsGood: false }}
        color="#D23A3A" />
    </GlassRow>
  );

  return (
    <DocList
      type="expense"
      title="Expenses"
      searchParams={sp}
      subtitle="Money spent and paid on the spot"
      basePath="/purchases/expenses"
      newLabel="+ New expense"
      emptyTitle="No expenses yet"
      emptyBody="Record rent, fuel, airtime — anything you paid for directly. Keep the receipt: KRA disallows expenses without one."
      summary={summary}
      hideStatusTiles
    />
  );
}
