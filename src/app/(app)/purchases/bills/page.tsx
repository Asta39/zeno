import { DocList } from "@/components/DocList";
import { requirePerm } from "@/lib/guard";
import { withOrg } from "@/lib/org";
import { listUncategorizedSpendLines } from "@/lib/category-reconcile";
import { billSummary } from "@/lib/purchase-summary";
import { GlassRow, GlassStat, type Trend } from "@/components/GlassWidgets";
import { AppIcon } from "@/components/AppIcon";
import { ChevronRight } from "lucide-react";
import Link from "next/link";

export const dynamic = "force-dynamic";

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export default async function BillsPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  await requirePerm("bills");
  const sp = await searchParams;
  const [uncategorized, s] = await Promise.all([
    listUncategorizedSpendLines().catch(() => []),
    withOrg(() => billSummary()),
  ]);
  const trend: Trend = { values: s.monthly, months: s.months, label: "Billed per month", kind: "monthly", upIsGood: false };
  const thisMonth = s.monthly[s.monthly.length - 1];

  const summary = (
    <>
      {uncategorized.length > 0 && (
        <Link
          href="/purchases/reconcile-categories"
          className="card group mb-4 flex items-center gap-3 px-4 py-3 transition-transform hover:-translate-y-0.5"
        >
          <AppIcon name="alert" size={28} tint="orange" />
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] text-[var(--color-ink-900)]">{plural(uncategorized.length, "bill line")} posted with no category</span>
            <span className="block text-[11.5px] text-[var(--color-ink-500)]">Pick a category so they show up in the right place on your P&amp;L.</span>
          </span>
          <span className="hidden sm:inline text-[12px] text-[var(--color-ink-500)]">Reconcile</span>
          <ChevronRight size={16} className="shrink-0 text-[var(--color-ink-300)] group-hover:text-[var(--color-ink-500)]" />
        </Link>
      )}
      <GlassRow cols={4}>
        <GlassStat i={0} icon="wallet" label="You owe" chip={plural(s.owedCount, "bill")} cents={s.owedCents}
          caption="unpaid vendor bills"
          share={{ pct: pct(s.overdueCents, s.owedCents), color: "#D23A3A", label: s.owedCents > 0 ? `${pct(s.overdueCents, s.owedCents)}% is past due` : "Nothing owed" }} />
        <GlassStat i={1} icon="alert" label="Overdue" chip={plural(s.overdueCount, "bill")} cents={s.overdueCents}
          caption="past the due date" tone={s.overdueCents > 0 ? "bad" : "good"}
          insight={s.overdueCents > 0 ? "Late bills can cost you supplier credit. Pay these first." : "Nothing late. Suppliers are paid on time."}
          href="/purchases/bills?status=overdue" />
        <GlassStat i={2} icon="clock" label="Due in 7 days" chip={plural(s.soonCount, "bill")} cents={s.soonCents}
          caption="plan cash for these" tone={s.soonCents > 0 ? "warn" : undefined}
          insight={s.soonCents > 0 ? "Make sure the money is in the right account." : "Nothing falls due this week."} />
        <GlassStat i={3} icon="file" label="Billed this month" chip={s.months[s.months.length - 1]} cents={thisMonth}
          caption={s.topVendor ? `Most owed to ${s.topVendor.name}` : "new vendor bills"} trend={trend} color="#8B5CF6" />
      </GlassRow>
    </>
  );

  return (
    <DocList
      type="bill"
      title="Bills"
      searchParams={sp}
      subtitle="Vendor invoices you'll pay later"
      basePath="/purchases/bills"
      newLabel="+ New bill"
      emptyTitle="No bills yet"
      emptyBody="Record what vendors invoice you. Input VAT is tracked automatically so your VAT return claims everything you're entitled to."
      summary={summary}
      hideStatusTiles
    />
  );
}
