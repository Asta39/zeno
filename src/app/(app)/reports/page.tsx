import Link from "next/link";
import { requirePerm } from "@/lib/guard";
import { canSeeOrgRecap, yearInBooksEnabled } from "@/lib/year-in-books";
import { PageHeader } from "@/components/ui";
import { dashboardStats, monthlyIncomeExpense, businessRatios } from "@/lib/reports";
import { fmtKES, todayISO } from "@/lib/money";
import { withOrg } from "@/lib/org";
import { IncomeExpenseChart as IncomeExpenseLines } from "@/components/DashboardWidgets";
import { GlassRow, GlassStat, GlassStage } from "@/components/GlassWidgets";
import { AppIcon, type AppIconName } from "@/components/AppIcon";
import { ChevronRight } from "lucide-react";
import type React from "react";

export const dynamic = "force-dynamic";

const reports = [
  {
    group: "Sales",
    items: [
      { href: "/reports/sales", icon: "chart-line" as AppIconName, title: "Sales Reports", body: "Detailed breakdown of invoices, items, and customers." },
    ],
  },
  {
    group: "Performance",
    items: [
      { href: "/reports/kpis", icon: "chart-bar" as AppIconName, title: "KPI Scorecard", body: "26 key numbers, from revenue to debtor days, against the previous period." },
      { href: "/marketing/kpis", icon: "trending-up" as AppIconName, title: "Marketing KPIs", body: "Leads, new customers, cost per customer, repeat buyers and lapsed customers, against the previous period." },
      { href: "/reports/pnl", icon: "dollar" as AppIconName, title: "Profit & Loss", body: "Income minus spending — did you make money?" },
      { href: "/reports/income-expense", icon: "trending-up" as AppIconName, title: "Income vs Expense", body: "Monthly breakdown over the last 12 months." },
      { href: "/reports/cash-flow", icon: "wallet" as AppIconName, title: "Cash Flow Statement", body: "Simplified cash movement grouped by activity." },
      { href: "/year-in-books", icon: "sparkles" as AppIconName, title: "Year in Books", body: "Your year as a story: best month, top customers, how fast you got paid." },
    ],
  },
  {
    group: "Position",
    items: [
      { href: "/reports/balance-sheet", icon: "sliders" as AppIconName, title: "Balance Sheet", body: "What you own vs what you owe, right now." },
      { href: "/reports/aging", icon: "clock" as AppIconName, title: "Aged Receivables (Aging)", body: "Unpaid invoices and bills, bucketed by lateness." },
      { href: "/reports/debtors", icon: "users" as AppIconName, title: "Debtors", body: "Every customer with a balance outstanding, per sales agent, in one list." },
      { href: "/reports/petty-expenses", icon: "bag" as AppIconName, title: "Petty Expenses", body: "Staff expense claims by person and category, for easy reimbursement." },
      { href: "/accountant/cost-centers", icon: "map-pin" as AppIconName, title: "By Location / Cost Center", body: "Tag transactions with a branch, department, or project and see P&L broken down by it." },
    ],
  },
  {
    group: "Detailed & Compliance",
    items: [
      { href: "/reports/general-ledger", icon: "book" as AppIconName, title: "General Ledger", body: "Detailed transaction history for specific accounts." },
      { href: "/reports/trial-balance", icon: "shield" as AppIconName, title: "Trial Balance", body: "Every account's debits and credits — for your accountant." },
      { href: "/reports/vat", icon: "globe" as AppIconName, title: "VAT Return (VAT 3) prep", body: "Output VAT vs input VAT for the period." },
      { href: "/reports/wht", icon: "receipt" as AppIconName, title: "Withholding Tax Report", body: "Tax withheld by customers, with date filters and CSV/PDF export." },
    ],
  },
];

export default async function ReportsPage() {
  const access = await requirePerm("reports");
  const yearInBooks = canSeeOrgRecap(access) && (await yearInBooksEnabled(access.orgId));

  const today = todayISO();
  const [stats, incomeExpenseData, ratios] = await Promise.all([
    withOrg(() => dashboardStats(today)),
    withOrg(() => monthlyIncomeExpense(6)),
    withOrg(() => businessRatios(today)),
  ]);

  const totalIncome = stats.incomeThisMonthCents;
  const netIncome = stats.incomeThisMonthCents - stats.expensesThisMonthCents;
  const profitMargin = totalIncome > 0 ? ((netIncome / totalIncome) * 100).toFixed(1) + "%" : "—";

  const fmtRatio = (r: number | null) => (r === null ? "—" : r.toFixed(2));
  const fmtPct = (r: number | null) => (r === null ? "—" : `${(r * 100).toFixed(1)}%`);

  return (
    <>
      <PageHeader title="Reports & Dashboard" subtitle="Financial overview and detailed statements" />
      
      {(() => {
        const months = incomeExpenseData.map((m) => m.label);
        const hasTrend = incomeExpenseData.length >= 2;
        let run = 0;
        const wc = ratios.workingCapitalRatio;
        const debt = ratios.debtRatio;
        return (
          <>
            {/* This month at a glance */}
            <GlassRow>
              <GlassStat i={0} icon="trending-up" label="Revenue this month" cents={totalIncome} caption="month to date" color="#22A45D"
                trend={hasTrend ? { values: incomeExpenseData.map((m) => m.incomeCents), months, label: "Income per month", kind: "monthly", upIsGood: true } : undefined} />
              <GlassStat i={1} icon="dollar" label="Net income this month" cents={netIncome} caption="income − expenses, month to date" color="#6E5BFF"
                trailing={profitMargin === "—" ? undefined : `${profitMargin} margin`}
                trend={hasTrend ? { values: incomeExpenseData.map((m) => (run += m.incomeCents - m.expenseCents)), months, label: "Net, running total", kind: "cumulative", upIsGood: true } : undefined} />
              <GlassStat i={2} icon="receipt" label="Receivables" cents={stats.receivablesCents} caption="customers owe you" href="/reports/aging"
                share={{ pct: stats.receivablesCents > 0 ? Math.round((stats.overdueReceivablesCents / stats.receivablesCents) * 100) : 0, color: "#FF5A5A",
                  label: `${stats.receivablesCents > 0 ? Math.round((stats.overdueReceivablesCents / stats.receivablesCents) * 100) : 0}% overdue (${fmtKES(stats.overdueReceivablesCents)})` }} />
              <GlassStat i={3} icon="bag" label="Payables" cents={stats.payablesCents} caption={`VAT to KRA ${fmtKES(stats.vatPayableCents)} is separate`}
                share={stats.cashCents > 0 ? { pct: Math.round((stats.payablesCents / stats.cashCents) * 100), color: "#F5A623", label: `${Math.round((stats.payablesCents / stats.cashCents) * 100)}% of cash on hand` } : undefined} />
            </GlassRow>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
              <div className="lg:col-span-2 min-h-[300px]">
                <IncomeExpenseLines data={incomeExpenseData} />
              </div>
              <GlassStage>
                <div className="grid grid-cols-1 gap-3">
                  <GlassStat i={4} icon="wallet" label="Cash on hand" cents={stats.cashCents} caption="bank, M-Pesa and cash" href="/banking" />
                  <Link href="/reports/vat3" className="fg-glass fg-widget fg-rise !min-h-0 group" style={{ "--i": 5 } as React.CSSProperties}>
                    <div className="flex items-center gap-2">
                      <AppIcon name="globe" size={22} />
                      <span className="text-[13px] text-[var(--color-ink-900)]">VAT 3 iTax prefill</span>
                      <ChevronRight aria-hidden className="ml-auto h-4 w-4 text-[var(--color-ink-300)] transition-transform group-hover:translate-x-0.5" />
                    </div>
                    <div className="mt-2 text-[11.5px] text-[var(--color-ink-500)]">Net VAT due {fmtKES(stats.netVatDueCents)}. File by the 20th.</div>
                  </Link>
                </div>
              </GlassStage>
            </div>

            {/* Business ratios: computed straight from the chart of accounts. */}
            <h2 className="text-[13px] font-semibold text-[var(--color-ink-600)] mb-3">
              Business health <span className="font-normal text-[var(--color-ink-400)]">as of {today}</span>
            </h2>
            <GlassRow>
              <GlassStat i={6} icon="sliders" label="Working capital" cents={ratios.workingCapitalCents}
                caption={`${fmtKES(ratios.currentAssetsCents)} current assets − ${fmtKES(ratios.currentLiabilitiesCents)} owed soon`}
                insight={wc === null ? undefined : wc >= 1.5 ? `Ratio ${fmtRatio(wc)}: bills due soon are well covered` : wc >= 1 ? `Ratio ${fmtRatio(wc)}: covered, but thin` : `Ratio ${fmtRatio(wc)}: short-term bills exceed short-term assets`}
                tone={wc === null ? undefined : wc >= 1.5 ? "good" : wc >= 1 ? "warn" : "bad"} />
              <GlassStat i={7} icon="bag" label="Debt ratio" value={fmtPct(debt)} caption="total liabilities ÷ total assets"
                share={debt === null ? undefined : { pct: Math.round(debt * 100), color: debt > 0.6 ? "#FF5A5A" : debt > 0.4 ? "#F5A623" : "#34C759",
                  label: debt > 0.6 ? "Most assets are financed by debt" : debt > 0.4 ? "Moderate borrowing" : "Low borrowing" }} />
              <GlassStat i={8} icon="chart-bar" label="Debt-to-equity" value={fmtRatio(ratios.debtToEquityRatio)} caption="total liabilities ÷ total equity"
                insight={ratios.debtToEquityRatio === null ? undefined : ratios.debtToEquityRatio <= 1 ? "Owners fund more than lenders" : "Lenders fund more than owners"}
                tone={ratios.debtToEquityRatio === null ? undefined : ratios.debtToEquityRatio <= 1 ? "good" : "warn"} />
              <GlassStat i={9} icon="laptop" label="Assets-to-equity" value={fmtRatio(ratios.assetsToEquityRatio)} caption="total assets ÷ total equity"
                trailing={`equity ${fmtKES(ratios.totalEquityCents)}`} />
            </GlassRow>

            {/* All reports */}
            {reports.map((g) => (
              <div key={g.group} className="mb-7">
                <h2 className="text-[13px] font-semibold text-[var(--color-ink-600)] mb-3">{g.group}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {g.items.filter((r) => yearInBooks || r.href !== "/year-in-books").map((r) => (
                    <Link key={r.href} href={r.href}
                      className="card group flex items-start gap-3.5 px-5 py-4 transition-transform hover:-translate-y-0.5 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent-500)]">
                      <AppIcon name={r.icon} size={34} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-semibold text-[var(--color-ink-900)]">{r.title}</span>
                        <span className="block text-[12.5px] text-[var(--color-ink-500)] mt-1">{r.body}</span>
                      </span>
                      <ChevronRight aria-hidden className="mt-1 h-4 w-4 shrink-0 text-[var(--color-ink-300)] transition-all group-hover:translate-x-0.5 group-hover:text-[var(--color-accent-700)]" />
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </>
        );
      })()}
    </>
  );
}
