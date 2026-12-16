import type React from "react";
import { withOrg, getOrg } from "@/lib/org";
import Link from "next/link";
import { db, documents, todos, events, documentAssignments, recurringTemplates, contacts, campaigns } from "@/db";
import { desc, asc, inArray, and, eq, exists, isNotNull } from "drizzle-orm";
import { getAccessCached, canViewAllData } from "@/lib/access";
import { dashboardStats, monthlyIncomeExpense, docStatusOverview, memberDashboardStats, paymentsReport } from "@/lib/reports";
import { fmtKES, todayISO } from "@/lib/money";
import { PageHeader, StatusPill, TableCard, Th, Td } from "@/components/ui";
import { GlassStage, GlassStat, GlassBreakdown, GlassYearTotals, GlassMix, type Trend } from "@/components/GlassWidgets";
import { IncomeExpenseChart, TodoWidget, CalendarWidget } from "@/components/DashboardWidgets";
import { TimeTrackingCard } from "@/components/TimeTrackingCard";
import { YearInBooksBanner } from "@/components/year-in-books/YearInBooksBanner";
import { canSeeOrgRecap } from "@/lib/year-in-books";
import { getActiveShift } from "@/lib/time-tracking";
import { AdminActivityRings, type RingMetric } from "@/components/AdminActivityRings";
import { CountDonut } from "@/components/HomeDashboardCharts";
import { compareRange, resolvePeriod } from "@/lib/kpis";
import { loadMarketingData, marketingSnapshot, segmentCustomers, WIN_BACK, type MarketingSnapshot } from "@/lib/marketing-data";

export const dynamic = "force-dynamic";

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  return withOrg(async () => {
    const o = await getOrg();
    const today = todayISO();
    const thisYear = today.slice(0, 4);
    const { year: yearParam } = await searchParams;
    const year = /^\d{4}$/.test(yearParam ?? "") ? yearParam! : thisYear;

    const access = await getAccessCached();
    const viewAll = access ? canViewAllData(access) : true;
    const ownOnly = !!access && !viewAll && access.perms.has("dashboard_metrics") && !!access.memberId;
    const isOwnerOrAdmin = !access || access.isOwner || access.role === "admin";
    // A role without the "financials" perm (e.g. Marketer) sees no money figures
    // anywhere on Home — not org-wide totals, not even their own assigned docs.
    const showFinancials = !access || access.perms.has("financials");

    const recentDocsWhere = [
      eq(documents.orgId, o.id),
      inArray(documents.type, ["invoice", "bill", "expense"]),
    ];
    if (!viewAll && access?.memberId) {
      recentDocsWhere.push(
        exists(
          db.select().from(documentAssignments).where(
            and(
              eq(documentAssignments.documentId, documents.id),
              eq(documentAssignments.memberId, access.memberId)
            )
          )
        )
      );
    }

    const dueDocsWhere = [
      eq(documents.orgId, o.id),
      inArray(documents.type, ["invoice", "bill"]),
      inArray(documents.status, ["open", "partial"]),
      isNotNull(documents.dueDate),
    ];
    if (!viewAll && access?.memberId) {
      dueDocsWhere.push(
        exists(
          db.select().from(documentAssignments).where(
            and(
              eq(documentAssignments.documentId, documents.id),
              eq(documentAssignments.memberId, access.memberId)
            )
          )
        )
      );
    }

    // All independent — fire in parallel
    const [stats, memberStats, chartData, overview, activeShift, recentDocs, todoRows, eventRows, dueDocs, recurringRows] =
      await Promise.all([
        ownOnly ? Promise.resolve(null) : dashboardStats(today),
        ownOnly ? memberDashboardStats(access!.memberId!, today) : Promise.resolve(null),
        ownOnly ? Promise.resolve([]) : monthlyIncomeExpense(6),
        docStatusOverview(year, ownOnly ? access!.memberId! : undefined),
        o.timeTrackingEnabled ? getActiveShift() : Promise.resolve(null),
        db
          .select()
          .from(documents)
          .where(and(...recentDocsWhere))
          .orderBy(desc(documents.createdAt))
          .limit(8),
        db
          .select()
          .from(todos)
          .where(eq(todos.orgId, o.id))
          .orderBy(asc(todos.done), desc(todos.id))
          .limit(30),
        db.select().from(events).where(eq(events.orgId, o.id)),
        db
          .select()
          .from(documents)
          .where(and(...dueDocsWhere)),
        // Recurring templates' next scheduled run.
        viewAll
          ? db.select().from(recurringTemplates).where(and(eq(recurringTemplates.orgId, o.id), eq(recurringTemplates.active, true)))
          : Promise.resolve([]),
      ]);

    // Non-financial CRM snapshot for a role without "financials" (Marketer) —
    // her own assigned contacts, follow-ups, and campaigns sent, none of it
    // a money figure, so the dashboard isn't blank once every $ widget above
    // is hidden.
    let myContacts: { id: number; nextFollowUpAt: string | null }[] = [];
    let myCampaignsSent = 0;
    if (!showFinancials && access?.perms.has("contacts") && access.memberId) {
      [myContacts, myCampaignsSent] = await Promise.all([
        db.select({ id: contacts.id, nextFollowUpAt: contacts.nextFollowUpAt }).from(contacts).where(and(eq(contacts.orgId, o.id), eq(contacts.archived, false), eq(contacts.assignedMemberId, access.memberId))),
        db.select({ id: campaigns.id }).from(campaigns).where(and(eq(campaigns.orgId, o.id), eq(campaigns.createdByMemberId, access.memberId), eq(campaigns.status, "sent"))).then((r) => r.length),
      ]);
    }
    const followUpsDue = myContacts.filter((c) => c.nextFollowUpAt && c.nextFollowUpAt <= today).length;
    const followUpsUpToDate = myContacts.length - followUpsDue;

    // Marketer's "this month" strip: leads, customers, win-back and (with
    // marketing money) spend, against the same days last month.
    let mk: { cur: MarketingSnapshot; prev: MarketingSnapshot; winBack: number; money: boolean } | null = null;
    if (!showFinancials && access?.perms.has("marketing")) {
      const data = await loadMarketingData(today);
      const period = resolvePeriod("this_month", today);
      mk = {
        cur: marketingSnapshot(data, period.range),
        prev: marketingSnapshot(data, compareRange(period, "previous_period")),
        winBack: segmentCustomers(data, today).filter((m) => WIN_BACK.includes(m.segment)).length,
        money: access.perms.has("marketing_financials"),
      };
    }

    // Month-by-month stories behind the widget figures (none in own-metrics view).
    const months = chartData.map((m) => m.label);
    const hasTrend = chartData.length >= 2;
    let run = 0;
    const trends = hasTrend ? {
      // Is new billing keeping up? (what feeds "Money you're owed")
      income: { values: chartData.map((m) => m.incomeCents), months, label: "Income per month", kind: "monthly", upIsGood: true } as Trend,
      // Is the business building cash or burning it?
      net: { values: chartData.map((m) => (run += m.incomeCents - m.expenseCents)), months, label: "Net cash built (income − spending)", kind: "cumulative", upIsGood: true } as Trend,
      // Is spending creeping up?
      spend: { values: chartData.map((m) => m.expenseCents), months, label: "Spending per month", kind: "monthly", upIsGood: false } as Trend,
    } : null;
    // "Collected in <year>": payments received, as a running total by month,
    // so the line climbs to (roughly) the headline figure and shows *when*
    // the money came in — flat stretches are months nothing was collected.
    let incomeToDate: Trend | undefined;
    if (showFinancials && viewAll) {
      const pays = await paymentsReport(`${year}-01-01`, `${year}-12-31`);
      const lastMonth = year === thisYear ? Number(today.slice(5, 7)) : 12;
      const byMonth = Array.from({ length: lastMonth }, () => 0);
      for (const p of pays) byMonth[Number(p.date.slice(5, 7)) - 1] += p.amountCents;
      let acc = 0;
      const values = byMonth.map((c) => (acc += c));
      const names = byMonth.map((_, i) => new Date(Number(year), i, 1).toLocaleDateString("en-KE", { month: "short" }));
      if (values.length >= 2) incomeToDate = { values, months: names, label: "Payments received, running total", kind: "cumulative", upIsGood: true };
    }

    const years = [thisYear, String(Number(thisYear) - 1), String(Number(thisYear) - 2)];

    // Three Apple-Activity-style rings, computed entirely from `overview`
    // (already fetched above for DocOverview) — no extra queries. Only
    // meaningful, and only shown, when the caller can see money at all.
    const invoicedThisYear = overview.paidCents + overview.outstandingCents;
    const collectedPct = invoicedThisYear > 0 ? (overview.paidCents / invoicedThisYear) * 100 : 0;
    const onTimePct = overview.outstandingCents > 0 ? ((overview.outstandingCents - overview.pastDueCents) / overview.outstandingCents) * 100 : 100;
    const quotesWonPct = overview.qtTotal > 0 ? (overview.qt.accepted / overview.qtTotal) * 100 : 0;
    const rings: [RingMetric, RingMetric, RingMetric] = [
      { label: "Collected", value: collectedPct, color: "#FF2D55", gradientTo: "#FF6B8B", size: 168, current: Math.round(collectedPct), target: 100, unit: "%" },
      { label: "On time", value: onTimePct, color: "#04C7DD", gradientTo: "#4DDFED", size: 128, current: Math.round(onTimePct), target: 100, unit: "%" },
      { label: "Quotes won", value: quotesWonPct, color: "#A3F900", gradientTo: "#C5FF4D", size: 88, current: overview.qt.accepted, target: overview.qtTotal, unit: "won" },
    ];

    return (
      <>
        <PageHeader
          title={`Good ${greeting()}, ${o?.name ?? "there"}`}
          subtitle={new Date().toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        />

        <YearInBooksBanner orgId={o.id} showBusiness={!access || canSeeOrgRecap(access)} />

        {o.timeTrackingEnabled && (
          <TimeTrackingCard
            initialShift={
              activeShift
                ? {
                    id: activeShift.id,
                    clockInAt: activeShift.clockInAt,
                    clockOutAt: activeShift.clockOutAt,
                    durationSeconds: activeShift.durationSeconds,
                  }
                : null
            }
          />
        )}

        {showFinancials && (
          <GlassStage>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {ownOnly && memberStats ? (
                <>
                  <GlassStat i={0} icon="receipt" label="Your outstanding" href="/sales/invoices?status=open"
                    cents={memberStats.receivablesCents} caption="on documents assigned to you"
                    chip={memberStats.overdueReceivablesCents > 0 ? "Overdue" : "On track"}
                    color="#FF5A5A" trailing={`${Math.round(pct(memberStats.overdueReceivablesCents, memberStats.receivablesCents))}% late`} />
                  <GlassStat i={1} icon="alert" label="Overdue" href="/sales/invoices?status=overdue"
                    cents={memberStats.overdueReceivablesCents} caption="on your invoices" />
                  {o.showCollectedThisYearCard && (
                    <GlassStat i={2} icon="dollar" label="Collected this year" chip={year}
                      cents={memberStats.collectedThisYearCents} caption="payments on your invoices" />
                  )}
                  <GlassStat i={3} icon="file" label="Your bills to pay" cents={memberStats.payablesCents} caption="assigned bills & expenses" />
                </>
              ) : stats ? (
                <>
                  <GlassStat i={0} icon="receipt" label="Money you're owed" href="/sales/invoices?status=open"
                    cents={stats.receivablesCents} caption="accounts receivable"
                    chip={stats.overdueReceivablesCents > 0 ? "Overdue" : "On track"}
                    trend={trends?.income} color="#6E5BFF" trailing={`${Math.round(pct(stats.overdueReceivablesCents, stats.receivablesCents))}% late`} />
                  {/* Cash/payables/VAT are Accounting-module figures — hidden
                      when the org hasn't paid for Accounting. */}
                  {o.accountingEnabled && (
                    <>
                      <GlassStat i={1} icon="wallet" label="Cash & M-Pesa" href="/banking" chip="Live"
                        trend={trends?.net} color="#22A45D"
                        cents={stats.cashCents} caption="across all money accounts" />
                      <GlassStat i={2} icon="bag" label="Money you owe" href="/purchases/bills?status=open"
                        cents={stats.payablesCents} caption="accounts payable"
                        trend={trends?.spend} color="#F5A623" trailing={stats.cashCents > 0 ? `${Math.round(pct(stats.payablesCents, stats.cashCents))}% of cash` : undefined} />
                      <GlassStat i={3} icon="globe" label="VAT due to KRA" chip="This month"
                        cents={stats.netVatDueCents} caption="file on iTax by the 20th" />
                    </>
                  )}
                </>
              ) : null}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mt-3">
              <GlassBreakdown i={4} icon="receipt" title="Invoices" total={overview.invTotal} rows={[
                { label: "Draft", count: overview.inv.draft, color: "#A1A8B3", href: "/sales/invoices?status=draft" },
                { label: "Awaiting payment", count: overview.inv.open, color: "#3B9EFF", href: "/sales/invoices?status=open" },
                { label: "Partially paid", count: overview.inv.partial, color: "#F5A623", href: "/sales/invoices?status=partial" },
                { label: "Overdue", count: overview.inv.overdue, color: "#FF5A5A", href: "/sales/invoices?status=overdue" },
                { label: "Paid", count: overview.inv.paid, color: "#34C759", href: "/sales/invoices?status=paid" },
              ]} />
              <GlassBreakdown i={5} icon="file-pen" title="Quotes" total={overview.qtTotal} rows={[
                { label: "Draft", count: overview.qt.draft, color: "#A1A8B3", href: "/sales/quotes?status=draft" },
                { label: "Sent", count: overview.qt.open, color: "#3B9EFF", href: "/sales/quotes?status=open" },
                { label: "Accepted", count: overview.qt.accepted, color: "#34C759", href: "/sales/quotes?status=accepted" },
                { label: "Declined", count: overview.qt.declined, color: "#FF5A5A", href: "/sales/quotes?status=declined" },
              ]} />
              {viewAll && (isOwnerOrAdmin || o.showInvoiceCollectionTotals) && (
                <GlassYearTotals i={6} year={year} years={years}
                  trend={incomeToDate} paidCents={overview.paidCents} outstandingCents={overview.outstandingCents} pastDueCents={overview.pastDueCents} />
              )}
            </div>
          </GlassStage>
        )}

        {showFinancials && (
          <GlassStage className="mt-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="card fg-rise p-5 flex items-center" style={{ "--i": 7 } as React.CSSProperties}>
                <AdminActivityRings title={`${year} activity`} rings={rings} />
              </div>
              <GlassMix i={8} rows={[
                { key: "paid", label: "Paid", count: overview.inv.paid, color: "#34C759", href: "/sales/invoices?status=paid" },
                { key: "open", label: "Awaiting payment", count: overview.inv.open, color: "#3B9EFF", href: "/sales/invoices?status=open" },
                { key: "partial", label: "Partly paid", count: overview.inv.partial, color: "#F5A623", href: "/sales/invoices?status=partial" },
                { key: "overdue", label: "Overdue", count: overview.inv.overdue, color: "#FF5A5A", href: "/sales/invoices?status=overdue" },
                { key: "draft", label: "Draft", count: overview.inv.draft, color: "#A1A8B3", href: "/sales/invoices?status=draft" },
              ]} />
            </div>
          </GlassStage>
        )}

        {mk && (
          <div className="mt-4">
            <div className="flex items-baseline justify-between mb-2 px-1">
              <h2 className="text-[14px] font-semibold">Marketing this month</h2>
              <Link href="/marketing" className="text-[12.5px] font-medium text-[var(--color-accent-700)] hover:underline">Open Marketing</Link>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: "New leads", value: String(mk.cur.newLeads), was: `${mk.prev.newLeads} same days last month`, href: "/contacts" },
                { label: "New customers", value: String(mk.cur.newCustomers), was: `${mk.prev.newCustomers} same days last month`, href: "/marketing/kpis?period=this_month" },
                { label: "Customers to win back", value: String(mk.winBack), was: "No order in 3 to 12 months", href: "/marketing/segments?segment=win_back" },
                mk.money
                  ? { label: "Marketing spend", value: fmtKES(mk.cur.spendCents), was: `${fmtKES(mk.prev.spendCents)} same days last month`, href: "/marketing/kpis?period=this_month" }
                  : { label: "Repeat customers", value: String(mk.cur.returningCustomers), was: `of ${mk.cur.activeCustomers} who bought`, href: "/marketing/kpis?period=this_month" },
              ].map((t) => (
                <Link key={t.label} href={t.href} className="card p-4 flex flex-col justify-center hover:shadow-md transition-shadow">
                  <div className="text-[12.5px] text-[var(--color-ink-600)]">{t.label}</div>
                  <div className="text-[28px] stat-figure tnum mt-1">{t.value}</div>
                  <div className="text-[11.5px] text-[var(--color-ink-400)] mt-1">{t.was}</div>
                </Link>
              ))}
            </div>
          </div>
        )}

        {!showFinancials && access?.perms.has("contacts") && (
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-4 mt-4">
            <div className="card p-4 flex flex-col justify-center">
              <div className="text-[12.5px] text-[var(--color-ink-600)]">Your contacts</div>
              <div className="text-[32px] stat-figure tnum mt-1">{myContacts.length}</div>
            </div>
            <div className="card p-4 flex flex-col justify-center">
              <div className="text-[11px] font-medium text-[var(--color-ink-400)] uppercase tracking-wide">Follow-ups due</div>
              <div className={`text-[32px] stat-figure tnum mt-1 ${followUpsDue > 0 ? "text-[var(--color-bad)]" : ""}`}>{followUpsDue}</div>
            </div>
            <div className="card p-4 flex flex-col justify-center">
              <div className="text-[12.5px] text-[var(--color-ink-600)]">Campaigns sent</div>
              <div className="text-[32px] stat-figure tnum mt-1">{myCampaignsSent}</div>
            </div>
            <div className="card p-5 sm:col-span-3 lg:col-span-2">
              <div className="text-[13px] font-semibold text-[var(--color-ink-900)] mb-3">Follow-up health</div>
              <CountDonut
                centerLabel={String(myContacts.length)}
                centerSub="contacts"
                emptyLabel="No contacts assigned to you yet."
                segments={[
                  { key: "due", label: "Follow-up due", value: followUpsDue, color: "#dc2626" },
                  { key: "ok", label: "Up to date", value: followUpsUpToDate, color: "#cfdc00" },
                ]}
              />
            </div>
          </div>
        )}

        <GlassStage className="mt-4">
        {/* Chart (company-wide, hidden in own-metrics view) + calendar */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 items-stretch">
          {showFinancials && !ownOnly && o.accountingEnabled && (
            <div className="lg:col-span-3">
              <IncomeExpenseChart data={chartData} />
            </div>
          )}
          <div className={showFinancials && !ownOnly && o.accountingEnabled ? "lg:col-span-2" : "lg:col-span-5"}>
            <CalendarWidget
              events={[
                // A role without "financials" only sees calendar events they
                // added themselves — everyone else's tend to be financial
                // reminders (VAT filing, bill payments) with no other way
                // to tell them apart from a genuine shared task.
                ...eventRows
                  .filter((e) => showFinancials || e.createdByMemberId === access?.memberId)
                  .map((e) => ({ id: `evt-${e.id}`, title: e.title, date: e.date, color: "#515154", deletable: true, dbId: e.id })),
                ...(showFinancials
                  ? dueDocs.map((d) => ({
                      id: `doc-${d.id}`,
                      title: d.number,
                      date: d.dueDate!,
                      color: d.type === "invoice" ? "#2563eb" : "#b8860b",
                      href: d.type === "invoice" ? `/sales/invoices/${d.id}` : `/purchases/bills/${d.id}`,
                    }))
                  : []),
                ...(showFinancials
                  ? recurringRows.map((r) => ({
                      id: `rec-${r.id}`,
                      title: r.name,
                      date: r.nextRunDate,
                      color: "#1f8a4c",
                      href: "/recurring",
                    }))
                  : []),
              ]}
            />
          </div>
        </div>

        {/* Todos + recent activity */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 mt-4 items-start">
          <div className={showFinancials ? "lg:col-span-2" : "lg:col-span-5"}>
            <TodoWidget
              todos={todoRows.map((t) => ({ id: t.id, title: t.title, done: t.done, dueDate: t.dueDate }))}
            />
          </div>
          {showFinancials && (
          <div className="lg:col-span-3">
            <h2 className="text-[15px] font-semibold mb-3">Recent activity</h2>
            {recentDocs.length === 0 ? (
              <div className="card px-6 py-10 text-center text-[13px] text-[var(--color-ink-400)]">
                No transactions yet. Create your first{" "}
                <Link href="/sales/invoices/new" className="text-[var(--color-accent-600)] font-medium">
                  invoice
                </Link>{" "}
                to get going.
              </div>
            ) : (
              <TableCard>
                <thead className="hairline-b">
                  <tr>
                    <Th>Date</Th>
                    <Th>Document</Th>
                    <Th>Status</Th>
                    <Th right>Amount</Th>
                  </tr>
                </thead>
                <tbody>
                  {recentDocs.map((d) => (
                    <tr key={d.id} className="hairline-t">
                      <Td className="text-[var(--color-ink-400)]">{d.date}</Td>
                      <Td>
                        <Link href={docHref(d.type, d.id)} className="font-medium hover:text-[var(--color-accent-600)]">
                          {typeLabel(d.type)} {d.number}
                        </Link>
                      </Td>
                      <Td>
                        <StatusPill status={d.status} overdue={isOverdue(d.status, d.dueDate, today)} />
                      </Td>
                      <Td right>{fmtKES(d.totalCents)}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableCard>
            )}
          </div>
          )}
        </div>
        </GlassStage>
      </>
    );
  });
}

function pct(part: number, whole: number) {
  return whole > 0 ? Math.min(100, (part / whole) * 100) : 0;
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
}

function typeLabel(t: string) {
  return { invoice: "Invoice", bill: "Bill", expense: "Expense", quote: "Quote", credit_note: "Credit note" }[t] ?? t;
}

function docHref(type: string, id: number) {
  if (type === "invoice") return `/sales/invoices/${id}`;
  if (type === "bill") return `/purchases/bills/${id}`;
  return `/purchases/expenses/${id}`;
}

function isOverdue(status: string, dueDate: string | null, today: string) {
  // "partial" invoices/bills are still owed money past due — they must count as
  // overdue too, not just fully-unpaid "open" ones.
  return (status === "open" || status === "partial") && !!dueDate && dueDate < today;
}
