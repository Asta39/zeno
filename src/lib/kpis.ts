import { db, accounts, journalEntries, journalLines, documents, payments } from "@/db";
import { currentOrgId } from "@/lib/org";
import { and, eq, gte, lte, notInArray, sql } from "drizzle-orm";
import { accountBalances } from "./reports";

/**
 * KPI scorecard: a fixed library of business KPIs, each computed from the
 * ledger (and, for invoice counts, the documents table) for a period, then
 * compared with another period.
 *
 * Everything funnels through one pure function, `buildSnapshot`, so the
 * scorecard (two periods) and a KPI's 12-month trend compute the same figure
 * the same way.
 */

// ── Periods ────────────────────────────────────────────────────────────────

export type PeriodKey = "this_month" | "last_month" | "this_quarter" | "last_quarter" | "this_year" | "last_year" | "custom";
export type CompareKey = "previous_period" | "previous_year";

export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: "this_month", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "this_quarter", label: "This quarter" },
  { key: "last_quarter", label: "Last quarter" },
  { key: "this_year", label: "This year" },
  { key: "last_year", label: "Last year" },
  { key: "custom", label: "Custom dates" },
];

export const COMPARES: { key: CompareKey; label: string }[] = [
  { key: "previous_period", label: "Previous period" },
  { key: "previous_year", label: "Same period last year" },
];

export interface Range {
  from: string;
  to: string;
}

const pad = (n: number) => String(n).padStart(2, "0");
const daysInMonth = (y: number, m1: number) => new Date(Date.UTC(y, m1, 0)).getUTCDate();
const ymd = (y: number, m1: number, d: number) => `${y}-${pad(m1)}-${pad(d)}`;

function parts(iso: string) {
  return { y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)), d: Number(iso.slice(8, 10)) };
}

/** Moves a date by whole months, clamping the day to the target month's length. */
export function shiftMonths(iso: string, months: number): string {
  const { y, m, d } = parts(iso);
  const idx = y * 12 + (m - 1) + months;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  return ymd(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

export function addDays(iso: string, days: number): string {
  const t = Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  const a = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
  const b = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return Math.round((b - a) / 86_400_000) + 1;
}

const monthEnd = (iso: string) => {
  const { y, m } = parts(iso);
  return ymd(y, m, daysInMonth(y, m));
};

/**
 * Resolves a period choice to dates. "This …" periods run to today, so the
 * previous-period comparison covers the same number of days (1–15 Dec vs
 * 1–15 Nov), not a full month against half of one.
 */
export function resolvePeriod(key: PeriodKey, today: string, custom?: Partial<Range>): { range: Range; months: number | null } {
  const { y, m } = parts(today);
  const qStart = Math.floor((m - 1) / 3) * 3 + 1;
  switch (key) {
    case "this_month":
      return { range: { from: ymd(y, m, 1), to: today }, months: 1 };
    case "last_month": {
      const from = shiftMonths(ymd(y, m, 1), -1);
      return { range: { from, to: monthEnd(from) }, months: 1 };
    }
    case "this_quarter":
      return { range: { from: ymd(y, qStart, 1), to: today }, months: 3 };
    case "last_quarter": {
      const from = shiftMonths(ymd(y, qStart, 1), -3);
      return { range: { from, to: monthEnd(shiftMonths(from, 2)) }, months: 3 };
    }
    case "this_year":
      return { range: { from: ymd(y, 1, 1), to: today }, months: 12 };
    case "last_year":
      return { range: { from: ymd(y - 1, 1, 1), to: ymd(y - 1, 12, 31) }, months: 12 };
    case "custom": {
      const ok = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
      const from = ok(custom?.from) ? custom!.from! : ymd(y, m, 1);
      const to = ok(custom?.to) ? custom!.to! : today;
      return { range: from <= to ? { from, to } : { from: to, to: from }, months: null };
    }
  }
}

/** The range a period is compared with. */
export function compareRange(period: { range: Range; months: number | null }, compare: CompareKey): Range {
  const { from, to } = period.range;
  if (compare === "previous_year") return { from: shiftMonths(from, -12), to: shiftMonths(to, -12) };
  if (period.months) {
    // A full calendar unit compares with the full unit before it (Nov → Oct,
    // including Oct 31); a to-date one with the same days of the unit before.
    const fullUnit = to === monthEnd(to) && from.endsWith("-01");
    const pFrom = shiftMonths(from, -period.months);
    const pTo = fullUnit ? monthEnd(shiftMonths(to, -period.months)) : shiftMonths(to, -period.months);
    return { from: pFrom, to: pTo };
  }
  const len = daysBetween(from, to);
  return { from: addDays(from, -len), to: addDays(from, -1) };
}

// ── Snapshot: the raw figures every KPI is computed from ─────────────────────

export interface AccountMove {
  type: string;
  subtype: string;
  /** Natural-sign balance (assets/expenses positive when debit-heavy). */
  balanceCents: number;
}

export interface DocStats {
  invoiceCount: number;
  invoiceValueCents: number;
  billValueCents: number;
  cashCollectedCents: number;
}

export interface Snapshot {
  days: number;
  revenueCents: number;
  cogsCents: number;
  inventoryAdjCents: number;
  otherExpenseCents: number;
  operatingExpensesCents: number;
  netCashFlowCents: number;
  cashEndCents: number;
  receivablesEndCents: number;
  payablesEndCents: number;
  stockEndCents: number;
  currentAssetsEndCents: number;
  currentLiabilitiesEndCents: number;
  totalAssetsEndCents: number;
  totalLiabilitiesEndCents: number;
  totalEquityEndCents: number;
  invoiceCount: number;
  invoiceValueCents: number;
  billValueCents: number;
  cashCollectedCents: number;
}

const CURRENT_ASSET_SUBTYPES = ["bank", "cash", "accounts_receivable", "stock", "other_current_asset"];
const CURRENT_LIABILITY_SUBTYPES = ["accounts_payable", "current_liability"];
const isCash = (a: AccountMove) => a.subtype === "bank" || a.subtype === "cash";
const sum = (rows: AccountMove[], pred: (a: AccountMove) => boolean) => rows.reduce((s, a) => (pred(a) ? s + a.balanceCents : s), 0);

/**
 * @param flow  account movement inside the period (P&L, cash flow)
 * @param end   account balances from the beginning of time to period end (balance sheet)
 */
export function buildSnapshot(flow: AccountMove[], end: AccountMove[], docs: DocStats, days: number): Snapshot {
  const isIncome = (a: AccountMove) => a.type === "income";
  const isExpense = (a: AccountMove) => a.type === "expense";
  // Equity includes all-time profit to date, as the balance sheet folds it in.
  const earningsToDate = sum(end, isIncome) - sum(end, isExpense);
  return {
    days,
    revenueCents: sum(flow, isIncome),
    cogsCents: sum(flow, (a) => isExpense(a) && a.subtype === "cost_of_goods_sold"),
    inventoryAdjCents: sum(flow, (a) => isExpense(a) && a.subtype === "inventory_adjustment"),
    otherExpenseCents: sum(flow, (a) => isExpense(a) && a.subtype === "other_expense"),
    operatingExpensesCents: sum(flow, (a) => isExpense(a) && !["cost_of_goods_sold", "inventory_adjustment", "other_expense"].includes(a.subtype)),
    netCashFlowCents: sum(flow, isCash),
    cashEndCents: sum(end, isCash),
    receivablesEndCents: sum(end, (a) => a.subtype === "accounts_receivable"),
    payablesEndCents: sum(end, (a) => a.subtype === "accounts_payable"),
    stockEndCents: sum(end, (a) => a.subtype === "stock"),
    currentAssetsEndCents: sum(end, (a) => a.type === "asset" && CURRENT_ASSET_SUBTYPES.includes(a.subtype)),
    currentLiabilitiesEndCents: sum(end, (a) => a.type === "liability" && CURRENT_LIABILITY_SUBTYPES.includes(a.subtype)),
    totalAssetsEndCents: sum(end, (a) => a.type === "asset"),
    totalLiabilitiesEndCents: sum(end, (a) => a.type === "liability"),
    totalEquityEndCents: sum(end, (a) => a.type === "equity") + earningsToDate,
    ...docs,
  };
}

// ── The KPI library ─────────────────────────────────────────────────────────

export type KpiUnit = "money" | "count" | "pct" | "ratio" | "days";

export interface KpiDef<S = Snapshot> {
  key: string;
  group: string;
  name: string;
  formula: string;
  unit: KpiUnit;
  /** true: a rise is good (green); false: a fall is good; null: neither. */
  upIsGood: boolean | null;
  /** Shows money (spend, revenue): hidden from roles without money visibility. */
  financial?: boolean;
  /** Money in cents; null when undefined (e.g. a ratio with nothing to divide by). */
  value: (s: S) => number | null;
}

const div = (n: number, d: number) => (d !== 0 ? n / d : null);
const grossProfit = (s: Snapshot) => s.revenueCents - s.cogsCents;
const operatingProfit = (s: Snapshot) => grossProfit(s) - s.inventoryAdjCents - s.operatingExpensesCents;
const netProfit = (s: Snapshot) => operatingProfit(s) - s.otherExpenseCents;
const pct = (v: number | null) => (v === null ? null : v * 100);

export const KPI_GROUPS = ["Growth", "Profitability", "Cash & liquidity", "Receivables & payables", "Borrowing"] as const;

export const KPIS: KpiDef[] = [
  // Growth
  { key: "revenue", group: "Growth", name: "Revenue", unit: "money", upIsGood: true,
    formula: "Sum of all income accounts: sales, services and other income", value: (s) => s.revenueCents },
  { key: "cost-of-sales", group: "Growth", name: "Cost of sales", unit: "money", upIsGood: false,
    formula: "Sum of cost of goods sold accounts", value: (s) => s.cogsCents },
  { key: "invoice-count", group: "Growth", name: "Number of invoices", unit: "count", upIsGood: true,
    formula: "Count of invoices dated in the period (drafts and voided invoices excluded)", value: (s) => s.invoiceCount },
  { key: "invoice-value", group: "Growth", name: "Value of invoices", unit: "money", upIsGood: true,
    formula: "Sum of those invoices' totals, VAT included", value: (s) => s.invoiceValueCents },
  { key: "average-invoice", group: "Growth", name: "Average invoice value", unit: "money", upIsGood: true,
    formula: "Value of invoices ÷ Number of invoices", value: (s) => (s.invoiceCount ? Math.round(s.invoiceValueCents / s.invoiceCount) : null) },
  { key: "total-expenses", group: "Growth", name: "Total expenses", unit: "money", upIsGood: false,
    formula: "Cost of sales + Operating expenses + Other expenses + Inventory adjustments",
    value: (s) => s.cogsCents + s.operatingExpensesCents + s.otherExpenseCents + s.inventoryAdjCents },
  { key: "other-expense", group: "Growth", name: "Other expenses", unit: "money", upIsGood: false,
    formula: "Sum of accounts marked as other expense, such as interest and losses", value: (s) => s.otherExpenseCents },

  // Profitability
  { key: "gross-profit", group: "Profitability", name: "Gross profit", unit: "money", upIsGood: true,
    formula: "Revenue − Cost of sales", value: grossProfit },
  { key: "gross-margin", group: "Profitability", name: "Gross profit margin", unit: "pct", upIsGood: true,
    formula: "(Gross profit ÷ Revenue) × 100", value: (s) => pct(div(grossProfit(s), s.revenueCents)) },
  { key: "operating-expenses", group: "Profitability", name: "Operating expenses", unit: "money", upIsGood: false,
    formula: "All expense accounts except cost of sales, inventory adjustments and other expenses", value: (s) => s.operatingExpensesCents },
  { key: "operating-profit", group: "Profitability", name: "Operating profit", unit: "money", upIsGood: true,
    formula: "Gross profit − Inventory adjustments − Operating expenses", value: operatingProfit },
  { key: "net-profit", group: "Profitability", name: "Net profit", unit: "money", upIsGood: true,
    formula: "Operating profit − Other expenses (matches the Profit & Loss report)", value: netProfit },
  { key: "net-margin", group: "Profitability", name: "Net profit margin", unit: "pct", upIsGood: true,
    formula: "(Net profit ÷ Revenue) × 100", value: (s) => pct(div(netProfit(s), s.revenueCents)) },
  { key: "expense-ratio", group: "Profitability", name: "Operating expense ratio", unit: "pct", upIsGood: false,
    formula: "(Operating expenses ÷ Revenue) × 100", value: (s) => pct(div(s.operatingExpensesCents, s.revenueCents)) },

  // Cash & liquidity
  { key: "cash", group: "Cash & liquidity", name: "Cash on hand", unit: "money", upIsGood: true,
    formula: "Balance of all bank, M-Pesa and cash accounts at the end of the period", value: (s) => s.cashEndCents },
  { key: "net-cash-flow", group: "Cash & liquidity", name: "Net cash flow", unit: "money", upIsGood: true,
    formula: "Money into bank, M-Pesa and cash accounts − money out, during the period", value: (s) => s.netCashFlowCents },
  { key: "cash-collected", group: "Cash & liquidity", name: "Cash collected", unit: "money", upIsGood: true,
    formula: "Customer payments received in the period", value: (s) => s.cashCollectedCents },
  { key: "working-capital", group: "Cash & liquidity", name: "Working capital", unit: "money", upIsGood: true,
    formula: "Current assets − Current liabilities, at the end of the period",
    value: (s) => s.currentAssetsEndCents - s.currentLiabilitiesEndCents },
  { key: "current-ratio", group: "Cash & liquidity", name: "Current ratio", unit: "ratio", upIsGood: true,
    formula: "Current assets ÷ Current liabilities", value: (s) => div(s.currentAssetsEndCents, s.currentLiabilitiesEndCents) },
  { key: "quick-ratio", group: "Cash & liquidity", name: "Quick ratio", unit: "ratio", upIsGood: true,
    formula: "(Current assets − Stock) ÷ Current liabilities",
    value: (s) => div(s.currentAssetsEndCents - s.stockEndCents, s.currentLiabilitiesEndCents) },

  // Receivables & payables
  { key: "receivables", group: "Receivables & payables", name: "Accounts receivable", unit: "money", upIsGood: null,
    formula: "What customers owe you at the end of the period", value: (s) => s.receivablesEndCents },
  { key: "dso", group: "Receivables & payables", name: "Days sales outstanding", unit: "days", upIsGood: false,
    formula: "(Accounts receivable ÷ Value of invoices) × Days in period: how long customers take to pay",
    value: (s) => { const r = div(s.receivablesEndCents, s.invoiceValueCents); return r === null ? null : r * s.days; } },
  { key: "payables", group: "Receivables & payables", name: "Accounts payable", unit: "money", upIsGood: null,
    formula: "What you owe suppliers at the end of the period", value: (s) => s.payablesEndCents },
  { key: "dpo", group: "Receivables & payables", name: "Days payables outstanding", unit: "days", upIsGood: null,
    formula: "(Accounts payable ÷ Value of bills) × Days in period: how long you take to pay suppliers",
    value: (s) => { const r = div(s.payablesEndCents, s.billValueCents); return r === null ? null : r * s.days; } },

  // Borrowing
  { key: "debt-ratio", group: "Borrowing", name: "Debt ratio", unit: "pct", upIsGood: false,
    formula: "(Total liabilities ÷ Total assets) × 100", value: (s) => pct(div(s.totalLiabilitiesEndCents, s.totalAssetsEndCents)) },
  { key: "debt-to-equity", group: "Borrowing", name: "Debt-to-equity", unit: "ratio", upIsGood: false,
    formula: "Total liabilities ÷ Total equity", value: (s) => div(s.totalLiabilitiesEndCents, s.totalEquityEndCents) },
];

export const kpiByKey = (key: string) => KPIS.find((k) => k.key === key);

// ── Comparison ──────────────────────────────────────────────────────────────

export interface KpiRow<S = Snapshot> {
  def: KpiDef<S>;
  current: number | null;
  previous: number | null;
  variance: number | null;
  /** Change relative to the previous value, in percent; null when previous is 0 or missing. */
  variancePct: number | null;
  /** "good" / "bad" colour for the change, "neutral" when direction carries no judgement. */
  tone: "good" | "bad" | "neutral";
}

/** Smallest change that still shows once formatted (1 shilling, 0.1 pts, 0.01, 1 day). */
const SHOWN_STEP: Record<KpiUnit, number> = { money: 100, count: 1, pct: 0.1, ratio: 0.01, days: 1 };

export function compareKpis<S = Snapshot>(cur: S, prev: S, defs: KpiDef<S>[] = KPIS as unknown as KpiDef<S>[]): KpiRow<S>[] {
  return defs.map((def) => {
    const current = def.value(cur);
    const previous = def.value(prev);
    const raw = current !== null && previous !== null ? current - previous : null;
    // A change too small to show is no change: no "+0 days" in red.
    const variance = raw !== null && Math.abs(raw) < SHOWN_STEP[def.unit] / 2 ? 0 : raw;
    const variancePct = variance !== null && previous ? (variance / Math.abs(previous)) * 100 : null;
    const tone =
      variance === null || variance === 0 || def.upIsGood === null ? "neutral" : variance > 0 === def.upIsGood ? "good" : "bad";
    return { def, current, previous, variance, variancePct, tone };
  });
}

// ── Loading from the database ───────────────────────────────────────────────

const INVOICE_EXCLUDED = ["draft", "void"];
const BILL_EXCLUDED = ["draft", "void", "pending_approval"];

async function docStatsByMonth(from: string, to: string): Promise<Map<string, DocStats>> {
  const orgId = currentOrgId();
  const ym = sql<string>`substr(${documents.date}, 1, 7)`;
  const [inv, bills, pay] = await Promise.all([
    db.select({ ym, n: sql<number>`count(*)`, v: sql<number>`coalesce(sum(${documents.totalCents}), 0)` })
      .from(documents)
      .where(and(eq(documents.orgId, orgId), eq(documents.type, "invoice"), eq(documents.isTemplate, false),
        notInArray(documents.status, INVOICE_EXCLUDED), gte(documents.date, from), lte(documents.date, to)))
      .groupBy(ym),
    db.select({ ym, v: sql<number>`coalesce(sum(${documents.totalCents}), 0)` })
      .from(documents)
      .where(and(eq(documents.orgId, orgId), eq(documents.type, "bill"), eq(documents.isTemplate, false),
        notInArray(documents.status, BILL_EXCLUDED), gte(documents.date, from), lte(documents.date, to)))
      .groupBy(ym),
    db.select({ ym: sql<string>`substr(${payments.date}, 1, 7)`, v: sql<number>`coalesce(sum(${payments.amountCents}), 0)` })
      .from(payments)
      .where(and(eq(payments.orgId, orgId), eq(payments.direction, "in"), gte(payments.date, from), lte(payments.date, to)))
      .groupBy(sql`substr(${payments.date}, 1, 7)`),
  ]);
  const out = new Map<string, DocStats>();
  const get = (k: string) => {
    let s = out.get(k);
    if (!s) out.set(k, (s = { invoiceCount: 0, invoiceValueCents: 0, billValueCents: 0, cashCollectedCents: 0 }));
    return s;
  };
  for (const r of inv) { const s = get(r.ym); s.invoiceCount += Number(r.n); s.invoiceValueCents += Number(r.v); }
  for (const r of bills) get(r.ym).billValueCents += Number(r.v);
  for (const r of pay) get(r.ym).cashCollectedCents += Number(r.v);
  return out;
}

function sumDocStats(byMonth: Map<string, DocStats>): DocStats {
  const t: DocStats = { invoiceCount: 0, invoiceValueCents: 0, billValueCents: 0, cashCollectedCents: 0 };
  for (const s of byMonth.values()) {
    t.invoiceCount += s.invoiceCount;
    t.invoiceValueCents += s.invoiceValueCents;
    t.billValueCents += s.billValueCents;
    t.cashCollectedCents += s.cashCollectedCents;
  }
  return t;
}

/** Snapshot for any date range (the scorecard's two columns). */
export async function snapshotFor(range: Range): Promise<Snapshot> {
  const [flow, end, docs] = await Promise.all([
    accountBalances({ from: range.from, to: range.to }),
    accountBalances({ to: range.to }),
    docStatsByMonth(range.from, range.to),
  ]);
  return buildSnapshot(flow, end, sumDocStats(docs), daysBetween(range.from, range.to));
}

/**
 * One snapshot per calendar month for the `count` months ending with the
 * month of `to` (the last month stops at `to`). Three ledger/document
 * queries in all, whatever the count: opening balances, monthly movement per
 * account, and monthly document totals.
 */
/** The `count` calendar months ending with the month of `to`; the last one stops at `to`. */
export function monthRanges(to: string, count = 12): { month: string; range: Range }[] {
  const firstMonth = shiftMonths(`${to.slice(0, 7)}-01`, -(count - 1));
  return Array.from({ length: count }, (_, i) => {
    const from = shiftMonths(firstMonth, i);
    return { month: from.slice(0, 7), range: { from, to: i === count - 1 ? to : monthEnd(from) } };
  });
}

export async function monthlySnapshots(to: string, count = 12): Promise<{ month: string; range: Range; snapshot: Snapshot }[]> {
  const orgId = currentOrgId();
  const firstMonth = shiftMonths(`${to.slice(0, 7)}-01`, -(count - 1));
  const ym = sql<string>`substr(${journalEntries.date}, 1, 7)`;
  const [opening, moves, docs] = await Promise.all([
    accountBalances({ to: addDays(firstMonth, -1) }),
    db.select({
        accountId: journalLines.accountId,
        type: accounts.type,
        subtype: accounts.subtype,
        ym,
        debit: sql<number>`coalesce(sum(${journalLines.debitCents}), 0)`,
        credit: sql<number>`coalesce(sum(${journalLines.creditCents}), 0)`,
      })
      .from(journalLines)
      .innerJoin(journalEntries, eq(journalLines.entryId, journalEntries.id))
      .innerJoin(accounts, eq(journalLines.accountId, accounts.id))
      .where(and(eq(journalLines.orgId, orgId), gte(journalEntries.date, firstMonth), lte(journalEntries.date, to)))
      .groupBy(journalLines.accountId, accounts.type, accounts.subtype, ym),
    docStatsByMonth(firstMonth, to),
  ]);

  // Running end-of-month balance per account, starting from the opening.
  const running = new Map<number, AccountMove>();
  for (const b of opening) running.set(b.accountId, { type: b.type, subtype: b.subtype, balanceCents: b.balanceCents });

  const out: { month: string; range: Range; snapshot: Snapshot }[] = [];
  for (let i = 0; i < count; i++) {
    const from = shiftMonths(firstMonth, i);
    const month = from.slice(0, 7);
    const rangeTo = i === count - 1 ? to : monthEnd(from);
    const flow: AccountMove[] = [];
    for (const r of moves) {
      if (r.ym !== month) continue;
      const debitNature = r.type === "asset" || r.type === "expense";
      const bal = debitNature ? Number(r.debit) - Number(r.credit) : Number(r.credit) - Number(r.debit);
      flow.push({ type: r.type, subtype: r.subtype, balanceCents: bal });
      const cur = running.get(r.accountId) ?? { type: r.type, subtype: r.subtype, balanceCents: 0 };
      running.set(r.accountId, { ...cur, balanceCents: cur.balanceCents + bal });
    }
    const end = [...running.values()].map((a) => ({ ...a }));
    const d = docs.get(month) ?? { invoiceCount: 0, invoiceValueCents: 0, billValueCents: 0, cashCollectedCents: 0 };
    out.push({ month, range: { from, to: rangeTo }, snapshot: buildSnapshot(flow, end, d, daysBetween(from, rangeTo)) });
  }
  return out;
}

// ── Formatting ──────────────────────────────────────────────────────────────

const kes = (cents: number) =>
  `${cents < 0 ? "-" : ""}KSh ${(Math.abs(cents) / 100).toLocaleString("en-KE", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

export function fmtKpi(v: number | null, unit: KpiUnit): string {
  if (v === null || !Number.isFinite(v)) return "—";
  switch (unit) {
    case "money": return kes(Math.round(v));
    case "count": return Math.round(v).toLocaleString("en-KE");
    case "pct": return `${v.toFixed(1)}%`;
    case "ratio": return v.toFixed(2);
    case "days": return `${Math.round(v)} days`;
  }
}

/** Variance in the KPI's own unit; percentages change by percentage points. */
export function fmtVariance(v: number | null, unit: KpiUnit): string {
  if (v === null || !Number.isFinite(v)) return "—";
  if (Math.abs(v) < SHOWN_STEP[unit] / 2) v = 0;
  const sign = v > 0 ? "+" : v < 0 ? "-" : "";
  const a = Math.abs(v);
  switch (unit) {
    case "money": return `${sign}${kes(Math.round(a))}`;
    case "count": return `${sign}${Math.round(a).toLocaleString("en-KE")}`;
    case "pct": return `${sign}${a.toFixed(1)} pts`;
    case "ratio": return `${sign}${a.toFixed(2)}`;
    case "days": return `${sign}${Math.round(a)} days`;
  }
}
