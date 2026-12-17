import type { KpiDef, Range } from "@/lib/kpis";

/**
 * Staff KPIs: the figures that genuinely belong to one salesperson (their
 * invoices, the payments on those invoices, and their quotes).
 *
 * Pure and DB-free so it can be unit-tested and imported anywhere: the loader
 * (`staff-kpis-data.ts`) fetches raw rows, attributes them with `attributeDoc`
 * and hands them to `buildStaffSnapshots`. Only type imports from `kpis.ts`,
 * which imports the database.
 */

// ── Who a document belongs to ───────────────────────────────────────────────

/**
 * `m<memberId>` a member, `owner` the org owner (no member row), `n:<name>` a
 * name no member has any more, `none` no creator recorded, `unlinked` a
 * payment with no invoice.
 */
export type PersonKey = `m${number}` | "owner" | `n:${string}` | "none" | "unlinked";

export interface Person {
  key: PersonKey;
  name: string;
  active: boolean;
  memberId: number | null;
}

export interface AttributionCtx {
  /** `email` is what a member with a blank name was recorded as (getAccess falls back to it). */
  members: { id: number; name: string; email?: string }[];
  orgName: string;
}

/**
 * The creator of a document, in order: the member id; else a member whose
 * name matches (trimmed, ignoring case; a blank-named member matches by their
 * email; the lowest id when names repeat); else the org name → owner; else a
 * name-only person; else Not recorded.
 */
export function attributeDoc(doc: { createdByMemberId: number | null; createdByName: string | null }, ctx: AttributionCtx): PersonKey {
  if (doc.createdByMemberId !== null) return `m${doc.createdByMemberId}`;
  const name = doc.createdByName?.trim() ?? "";
  if (!name) return "none";
  const key = name.toLowerCase();
  let match: number | null = null;
  for (const m of ctx.members) {
    const label = (m.name.trim() || m.email?.trim() || "").toLowerCase();
    if (label && label === key && (match === null || m.id < match)) match = m.id;
  }
  if (match !== null) return `m${match}`;
  if (key === ctx.orgName.trim().toLowerCase()) return "owner";
  return `n:${name}`;
}

// ── Raw facts and the snapshot built from them ──────────────────────────────

export interface StaffFacts {
  /** Counted invoices only (no drafts, voids or templates); KES cents. */
  invoices: { id: number; person: PersonKey; date: string; subtotalCents: number; totalCents: number; creditedCents: number; cogsCents: number }[];
  /** Customer payments; a payment's person is its invoice's person, or `unlinked`. */
  payments: { invoiceId: number | null; date: string; amountCents: number }[];
  /** Counted quotes, with their Deals board outcome (`quoteDecision`) already worked out. */
  quotes: { person: PersonKey; date: string; subtotalCents: number; decision: { won: boolean; on: string } | null }[];
}

export interface StaffSnapshot {
  days: number;
  salesCents: number;
  invoiceCount: number;
  /** Invoice totals incl. VAT, for Days to get paid. */
  invoiceValueCents: number;
  cogsCents: number;
  cashCollectedCents: number;
  owedEndCents: number;
  quotesSent: number;
  quoteValueCents: number;
  quotesWon: number;
  quotesLost: number;
}

/** Copy of `daysBetween` in kpis.ts (that module imports the database). */
function daysBetween(from: string, to: string): number {
  const a = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
  const b = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return Math.round((b - a) / 86_400_000) + 1;
}

const emptySnapshot = (days: number): StaffSnapshot => ({
  days, salesCents: 0, invoiceCount: 0, invoiceValueCents: 0, cogsCents: 0, cashCollectedCents: 0,
  owedEndCents: 0, quotesSent: 0, quoteValueCents: 0, quotesWon: 0, quotesLost: 0,
});

/**
 * One snapshot per person with anything in the range, or anything still owed
 * at its end. Owed counts invoices dated up to the range end, less credits and
 * less payments dated up to the range end, floored at 0 per invoice.
 */
export function buildStaffSnapshots(facts: StaffFacts, range: Range): Map<PersonKey, StaffSnapshot> {
  const days = daysBetween(range.from, range.to);
  const inRange = (d: string) => d >= range.from && d <= range.to;
  const snaps = new Map<PersonKey, StaffSnapshot>();
  const get = (k: PersonKey) => {
    let s = snaps.get(k);
    if (!s) snaps.set(k, (s = emptySnapshot(days)));
    return s;
  };

  const invoiceById = new Map(facts.invoices.map((i) => [i.id, i]));
  const paidByEnd = new Map<number, number>();

  for (const p of facts.payments) {
    const inv = p.invoiceId !== null ? invoiceById.get(p.invoiceId) : undefined;
    if (inv && p.date <= range.to) paidByEnd.set(inv.id, (paidByEnd.get(inv.id) ?? 0) + p.amountCents);
    if (inRange(p.date)) get(inv ? inv.person : "unlinked").cashCollectedCents += p.amountCents;
  }

  for (const i of facts.invoices) {
    if (inRange(i.date)) {
      const s = get(i.person);
      s.salesCents += i.subtotalCents;
      s.invoiceCount += 1;
      s.invoiceValueCents += i.totalCents;
      s.cogsCents += i.cogsCents;
    }
    if (i.date <= range.to) {
      const owed = i.totalCents - i.creditedCents - (paidByEnd.get(i.id) ?? 0);
      if (owed > 0) get(i.person).owedEndCents += owed;
    }
  }

  for (const q of facts.quotes) {
    if (inRange(q.date)) {
      const s = get(q.person);
      s.quotesSent += 1;
      s.quoteValueCents += q.subtotalCents;
    }
    if (q.decision && inRange(q.decision.on)) {
      const s = get(q.person);
      if (q.decision.won) s.quotesWon += 1;
      else s.quotesLost += 1;
    }
  }

  return snaps;
}

/** Field-by-field sum (the All staff Total row), over `days`. */
export function sumSnapshots(snaps: StaffSnapshot[], days: number): StaffSnapshot {
  const t = emptySnapshot(days);
  for (const s of snaps) {
    t.salesCents += s.salesCents;
    t.invoiceCount += s.invoiceCount;
    t.invoiceValueCents += s.invoiceValueCents;
    t.cogsCents += s.cogsCents;
    t.cashCollectedCents += s.cashCollectedCents;
    t.owedEndCents += s.owedEndCents;
    t.quotesSent += s.quotesSent;
    t.quoteValueCents += s.quoteValueCents;
    t.quotesWon += s.quotesWon;
    t.quotesLost += s.quotesLost;
  }
  return t;
}

/**
 * Everyone with a row in either period: people in order of first appearance
 * (current, then comparison), then Not recorded, then Not linked.
 */
export function teamKeys(cur: Map<PersonKey, StaffSnapshot>, prev: Map<PersonKey, StaffSnapshot>): PersonKey[] {
  const people: PersonKey[] = [];
  const seen = new Set<PersonKey>();
  let none = false;
  let unlinked = false;
  for (const k of [...cur.keys(), ...prev.keys()]) {
    if (k === "none") none = true;
    else if (k === "unlinked") unlinked = true;
    else if (!seen.has(k)) {
      seen.add(k);
      people.push(k);
    }
  }
  if (none) people.push("none");
  if (unlinked) people.push("unlinked");
  return people;
}

// ── The staff KPI set ───────────────────────────────────────────────────────

export const STAFF_KPI_GROUPS = ["Sales", "Collections", "Quotes"] as const;

const div = (n: number, d: number) => (d !== 0 ? n / d : null);
const pct = (v: number | null) => (v === null ? null : v * 100);
const grossProfit = (s: StaffSnapshot) => s.salesCents - s.cogsCents;

export const STAFF_KPIS: KpiDef<StaffSnapshot>[] = [
  // Sales
  { key: "staff-sales", group: "Sales", name: "Sales (ex-VAT)", unit: "money", upIsGood: true, financial: true,
    formula: "Sum of their invoices' subtotals, before VAT and before credit notes", value: (s) => s.salesCents },
  { key: "staff-invoice-count", group: "Sales", name: "Number of invoices", unit: "count", upIsGood: true,
    formula: "Count of their invoices", value: (s) => s.invoiceCount },
  { key: "staff-average-invoice", group: "Sales", name: "Average invoice (ex-VAT)", unit: "money", upIsGood: true, financial: true,
    formula: "Sales ÷ Number of invoices", value: (s) => (s.invoiceCount ? Math.round(s.salesCents / s.invoiceCount) : null) },
  { key: "staff-gross-profit", group: "Sales", name: "Gross profit", unit: "money", upIsGood: true, financial: true,
    formula: "Sales − cost of goods on their invoice lines", value: grossProfit },
  { key: "staff-gross-margin", group: "Sales", name: "Gross margin", unit: "pct", upIsGood: true,
    formula: "(Gross profit ÷ Sales) × 100", value: (s) => pct(div(grossProfit(s), s.salesCents)) },

  // Collections
  { key: "staff-cash-collected", group: "Collections", name: "Cash collected", unit: "money", upIsGood: true, financial: true,
    formula: "Customer payments dated in the period against their invoices", value: (s) => s.cashCollectedCents },
  { key: "staff-owed", group: "Collections", name: "Owed by their customers", unit: "money", upIsGood: null, financial: true,
    formula: "Their invoices dated up to period end: total − credited − payments dated up to period end", value: (s) => s.owedEndCents },
  { key: "staff-days-to-pay", group: "Collections", name: "Days to get paid", unit: "days", upIsGood: false,
    formula: "(Owed ÷ their invoice value incl. VAT in the period) × days in period (same shape as the company DSO)",
    value: (s) => { const r = div(s.owedEndCents, s.invoiceValueCents); return r === null ? null : r * s.days; } },

  // Quotes
  { key: "staff-quotes-sent", group: "Quotes", name: "Quotes sent", unit: "count", upIsGood: true,
    formula: "Count of their quotes dated in the period", value: (s) => s.quotesSent },
  { key: "staff-quote-value", group: "Quotes", name: "Quote value sent", unit: "money", upIsGood: true, financial: true,
    formula: "Sum of those quotes' subtotals (ex-VAT)", value: (s) => s.quoteValueCents },
  { key: "staff-quotes-won", group: "Quotes", name: "Quotes won", unit: "count", upIsGood: true,
    formula: "Quotes whose outcome is won (deals-board rule: converted to an issued invoice), decided in the period", value: (s) => s.quotesWon },
  { key: "staff-win-rate", group: "Quotes", name: "Win rate", unit: "pct", upIsGood: true,
    formula: "Won ÷ (won + lost) among quotes decided in the period, × 100",
    value: (s) => pct(div(s.quotesWon, s.quotesWon + s.quotesLost)) },
];

export const staffKpiByKey = (key: string) => STAFF_KPIS.find((k) => k.key === key);

/** The All staff table's columns, left to right. */
export const TEAM_COLUMNS = [
  "staff-sales", "staff-invoice-count", "staff-average-invoice", "staff-gross-margin",
  "staff-cash-collected", "staff-owed", "staff-quotes-sent", "staff-win-rate",
] as const;

/**
 * The staff part of the KPI page's search params: `staff` as given (blank or
 * missing means Whole business; `kpiViewFor` decides what it may open),
 * `sort` one of `TEAM_COLUMNS` (default Sales) and `dir` (default desc).
 */
export function parseStaffSearch(sp: { staff?: string; sort?: string; dir?: string }): {
  staff: string | undefined;
  sort: string;
  dir: "asc" | "desc";
} {
  const staff = typeof sp.staff === "string" && sp.staff !== "" ? sp.staff : undefined;
  const sort = (TEAM_COLUMNS as readonly string[]).includes(sp.sort ?? "") ? sp.sort! : "staff-sales";
  const dir = sp.dir === "asc" ? "asc" : "desc";
  return { staff, sort, dir };
}

/** Sorts rows by one value; nulls (and missing values) go last either way, ties keep their order. */
export function sortTeam<T extends { values: Record<string, number | null> }>(rows: T[], key: string, dir: "asc" | "desc"): T[] {
  const sign = dir === "asc" ? 1 : -1;
  return rows
    .map((row, i) => ({ row, i, v: row.values[key] ?? null }))
    .sort((a, b) => {
      if (a.v === null || b.v === null) return a.v === b.v ? a.i - b.i : a.v === null ? 1 : -1;
      return a.v === b.v ? a.i - b.i : (a.v - b.v) * sign;
    })
    .map((x) => x.row);
}

// ── Which view a viewer may see ─────────────────────────────────────────────

/** The parts of `Access` (access.ts) the resolver needs. */
export type KpiViewer = { isOwner: boolean; role: string; memberId: number | null; perms: Set<string> };

export type KpiView = { kind: "business" } | { kind: "all" } | { kind: "person"; key: PersonKey };

/** The owner and admins hold every permission, whatever their perm set says. */
const holds = (v: KpiViewer, perm: string) => v.isOwner || v.role === "admin" || v.perms.has(perm);

/**
 * A `staff` URL value read as a person's scorecard key: `m<id>`, `owner` or
 * `n:<name>` (name trimmed, not blank). Member ids are capped at 9 digits
 * (no leading zero) so a huge value can't become a lossy number downstream. Anything else (including `none`,
 * `unlinked` and `all`) is not a person.
 */
function personKeyFromParam(p: string): PersonKey | null {
  if (p === "owner") return "owner";
  if (/^m[1-9]\d{0,8}$/.test(p)) return p as `m${number}`;
  if (p.startsWith("n:")) {
    const name = p.slice(2).trim();
    return name ? `n:${name}` : null;
  }
  return null;
}

/**
 * Which KPI view a viewer gets for a `staff` URL value, and which views they
 * may pick (the spec's "who sees what" table). `self` is the viewer's own
 * key whatever their perms (for the "My KPIs" title); `canOwn` says whether
 * they may pick it (kpis_own and a self key). Null when they hold none of
 * `reports`, `kpis_own` and `kpis_team`, or only `kpis_own` with no member
 * row to call their own; the page then redirects home.
 *
 * Landing: Whole business with `reports`, else All staff with `kpis_team`,
 * else their own scorecard. A value they may not use lands there too, so
 * editing the URL changes nothing. With `kpis_team` any well-formed person
 * key is accepted, including keys not in `people` (a name-only person with
 * nothing in this period); the page shows an empty scorecard for it.
 */
export function kpiViewFor(
  viewer: KpiViewer,
  staffParam: string | undefined,
  people: Person[],
): { view: KpiView; canBusiness: boolean; canTeam: boolean; canOwn: boolean; self: PersonKey | null } | null {
  void people; // keys outside `people` are deliberately allowed (see above)
  const canBusiness = holds(viewer, "reports");
  const canTeam = holds(viewer, "kpis_team");
  const self: PersonKey | null = viewer.isOwner ? "owner" : viewer.memberId !== null ? `m${viewer.memberId}` : null;
  // May open their own scorecard: holds kpis_own and has a key to call their own.
  const canOwn = holds(viewer, "kpis_own") && self !== null;

  let landing: KpiView;
  if (canBusiness) landing = { kind: "business" };
  else if (canTeam) landing = { kind: "all" };
  else if (canOwn) landing = { kind: "person", key: self! };
  else return null;

  const p = staffParam ?? "";
  let view = landing;
  if (p === "all") {
    if (canTeam) view = { kind: "all" };
  } else if (p) {
    const key = personKeyFromParam(p);
    if (key && (canTeam || (canOwn && key === self))) view = { kind: "person", key };
  }
  return { view, canBusiness, canTeam, canOwn, self };
}

/** The numeric member id of an `m<id>` key; null for every other key. */
export function memberIdOf(key: PersonKey): number | null {
  return /^m\d+$/.test(key) ? Number(key.slice(1)) : null;
}

/**
 * How a person key is labelled on the scorecard and trend pages: the name in
 * `people` (blank names skipped), else the name of a name-only key, else
 * "Owner" or "Member <id>". `none` and `unlinked` get their row labels.
 */
export function personLabeler(people: Person[]): (key: PersonKey) => string {
  const nameOf = new Map<PersonKey, string>();
  for (const p of people) if (p.name.trim()) nameOf.set(p.key, p.name);
  return (k) => {
    if (k === "none") return "Not recorded";
    if (k === "unlinked") return "Not linked to an invoice";
    const known = nameOf.get(k);
    if (known) return known;
    if (k.startsWith("n:")) return k.slice(2);
    if (k === "owner") return "Owner";
    return `Member ${memberIdOf(k)}`;
  };
}

/** Money KPIs in the staff views: the owner, admins, or anyone with `financials`. */
export function canSeeMoney(viewer: KpiViewer): boolean {
  return holds(viewer, "financials");
}
