import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ROLE_PERMS, MODULES } from "../access";
import { quoteDecision } from "../deals-board";
import {
  attributeDoc, buildStaffSnapshots, sumSnapshots, teamKeys, sortTeam, staffKpiByKey,
  STAFF_KPIS, STAFF_KPI_GROUPS, TEAM_COLUMNS,
  type AttributionCtx, type StaffFacts, type StaffSnapshot,
} from "../staff-kpis";

test("staff KPI permissions: listed after reports, with role defaults", () => {
  const keys = MODULES.map((m) => m.key);
  assert.equal(keys[keys.indexOf("reports") + 1], "kpis_own");
  assert.equal(keys[keys.indexOf("reports") + 2], "kpis_team");
  assert.ok(DEFAULT_ROLE_PERMS.admin.includes("kpis_team") && DEFAULT_ROLE_PERMS.admin.includes("kpis_own"));
  assert.ok(DEFAULT_ROLE_PERMS.accountant.includes("kpis_team") && DEFAULT_ROLE_PERMS.accountant.includes("kpis_own"));
  assert.ok(DEFAULT_ROLE_PERMS.sales.includes("kpis_own"));
  assert.ok(!DEFAULT_ROLE_PERMS.sales.includes("kpis_team"));
  for (const r of ["hr", "inventory", "staff", "marketer"] as const) {
    assert.ok(!DEFAULT_ROLE_PERMS[r].includes("kpis_own") && !DEFAULT_ROLE_PERMS[r].includes("kpis_team"), r);
  }
});

test("quoteDecision: won, lost, expired, undecided", () => {
  const base = { date: "2026-10-02", decidedAt: null, validUntil: null, invoice: null };
  assert.deepEqual(quoteDecision({ ...base, status: "converted", decidedAt: "2026-10-09", invoice: { status: "paid" } }, "2026-12-17"), { won: true, on: "2026-10-09" });
  assert.deepEqual(quoteDecision({ ...base, status: "converted", invoice: { status: "void" } }, "2026-12-17"), { won: false, on: "2026-10-02" });
  assert.deepEqual(quoteDecision({ ...base, status: "declined" }, "2026-12-17"), { won: false, on: "2026-10-02" });
  assert.deepEqual(quoteDecision({ ...base, status: "open", validUntil: "2026-11-01" }, "2026-12-17"), { won: false, on: "2026-11-01" });
  assert.equal(quoteDecision({ ...base, status: "open", validUntil: "2027-01-01" }, "2026-12-17"), null);
  assert.equal(quoteDecision({ ...base, status: "accepted" }, "2026-12-17"), null);
});

// ── Staff KPI core ──────────────────────────────────────────────────────────

const ctx: AttributionCtx = {
  members: [{ id: 9, name: "Wanjiku" }, { id: 3, name: "Wanjiku" }, { id: 5, name: "Otieno" }],
  orgName: "Luna Graphics Limited",
};

test("attributeDoc: id beats name; name; duplicate name → lowest id; org name → owner; unknown; none", () => {
  assert.equal(attributeDoc({ createdByMemberId: 5, createdByName: "Wanjiku" }, ctx), "m5");
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: "Otieno " }, ctx), "m5");
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: "Wanjiku" }, ctx), "m3");
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: "Luna Graphics Limited" }, ctx), "owner");
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: "Old Name" }, ctx), "n:Old Name");
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: null }, ctx), "none");
});

test("attributeDoc: duplicate names go to the lowest id whatever the member order", () => {
  const reversed: AttributionCtx = { ...ctx, members: [...ctx.members].reverse() };
  for (const c of [ctx, reversed]) assert.equal(attributeDoc({ createdByMemberId: null, createdByName: " Wanjiku" }, c), "m3");
});

test("attributeDoc: unknown name → name-only key, never the owner or Not recorded", () => {
  // A removed (or renamed) staff member: the stored name matches nobody any more.
  const k = attributeDoc({ createdByMemberId: null, createdByName: "  Kamau & Sons Rep  " }, ctx);
  assert.equal(k, "n:Kamau & Sons Rep");
  assert.notEqual(k, "owner");
  assert.notEqual(k, "none");
});

test("attributeDoc: a member renamed after creating a document still matches by id", () => {
  assert.equal(attributeDoc({ createdByMemberId: 9, createdByName: "Wanjiku Old Surname" }, ctx), "m9");
});

test("attributeDoc: names are case-sensitive; blank names are Not recorded; a member name beats the org name", () => {
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: "otieno" }, ctx), "n:otieno");
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: "   " }, ctx), "none");
  const clash: AttributionCtx = { members: [{ id: 7, name: "Luna Graphics Limited" }], orgName: "Luna Graphics Limited" };
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: "Luna Graphics Limited" }, clash), "m7");
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: " Luna Graphics Limited " }, ctx), "owner");
});

const NOV = { from: "2026-11-01", to: "2026-11-30" };
const DEC = { from: "2026-12-01", to: "2026-12-31" };

const facts: StaffFacts = {
  invoices: [
    { id: 1, person: "m5", date: "2026-11-10", subtotalCents: 100_000, totalCents: 116_000, creditedCents: 6_000, cogsCents: 40_000 },
    { id: 2, person: "none", date: "2026-11-25", subtotalCents: 20_000, totalCents: 23_200, creditedCents: 0, cogsCents: 0 },
    { id: 3, person: "m3", date: "2026-10-05", subtotalCents: 50_000, totalCents: 58_000, creditedCents: 0, cogsCents: 10_000 },
  ],
  payments: [
    { invoiceId: 1, date: "2026-11-20", amountCents: 50_000 },
    { invoiceId: 1, date: "2026-12-05", amountCents: 60_000 },
    { invoiceId: null, date: "2026-11-15", amountCents: 7_000 },
    { invoiceId: 999, date: "2026-11-16", amountCents: 1_000 },
    { invoiceId: 2, date: "2026-11-28", amountCents: 3_200 },
    { invoiceId: 3, date: "2026-10-20", amountCents: 8_000 },
  ],
  quotes: [
    { person: "m5", date: "2026-11-03", subtotalCents: 30_000, decision: { won: true, on: "2026-12-02" } },
    { person: "m5", date: "2026-11-12", subtotalCents: 12_000, decision: null },
    { person: "m3", date: "2026-10-01", subtotalCents: 9_000, decision: { won: false, on: "2026-11-30" } },
  ],
};

test("buildStaffSnapshots: sales, COGS, cash collected, owed at period end", () => {
  const s = buildStaffSnapshots(facts, NOV);
  const m5 = s.get("m5")!;
  assert.equal(m5.days, 30);
  assert.equal(m5.salesCents, 100_000);
  assert.equal(m5.invoiceCount, 1);
  assert.equal(m5.invoiceValueCents, 116_000);
  assert.equal(m5.cogsCents, 40_000);
  assert.equal(m5.cashCollectedCents, 50_000);
  assert.equal(m5.owedEndCents, 60_000); // 116k − 6k − 50k; the December payment is ignored
  assert.equal(s.get("unlinked")!.cashCollectedCents, 8_000); // no invoice (7k) and an unknown invoice id (1k)
  assert.equal(s.get("none")!.salesCents, 20_000);
  assert.equal(s.get("none")!.owedEndCents, 20_000);
});

test("buildStaffSnapshots: a payment after period end is not cash collected but is still owed", () => {
  const nov = buildStaffSnapshots(facts, NOV).get("m5")!;
  assert.equal(nov.cashCollectedCents, 50_000);
  assert.equal(nov.owedEndCents, 60_000);
  const dec = buildStaffSnapshots(facts, DEC).get("m5")!;
  assert.equal(dec.cashCollectedCents, 60_000);
  assert.equal(dec.owedEndCents, 0); // 116k − 6k − 110k, floored at 0
  assert.equal(dec.salesCents, 0);
});

test("buildStaffSnapshots: owed is floored at 0 and a person with only an old balance still gets a row", () => {
  const over: StaffFacts = {
    invoices: [
      { id: 1, person: "m5", date: "2026-09-01", subtotalCents: 10_000, totalCents: 11_600, creditedCents: 0, cogsCents: 0 },
      { id: 2, person: "m3", date: "2026-09-02", subtotalCents: 10_000, totalCents: 11_600, creditedCents: 2_000, cogsCents: 0 },
    ],
    payments: [{ invoiceId: 1, date: "2026-09-05", amountCents: 20_000 }],
    quotes: [],
  };
  const s = buildStaffSnapshots(over, NOV);
  assert.equal(s.has("m5"), false); // overpaid, nothing in range: no row
  assert.equal(s.get("m3")!.owedEndCents, 9_600);
  assert.equal(s.get("m3")!.salesCents, 0);
});

test("buildStaffSnapshots: quotes sent by date, won/lost by decision date", () => {
  const nov = buildStaffSnapshots(facts, NOV);
  const dec = buildStaffSnapshots(facts, DEC);
  assert.equal(nov.get("m5")!.quotesSent, 2);
  assert.equal(nov.get("m5")!.quoteValueCents, 42_000);
  assert.equal(nov.get("m5")!.quotesWon, 0);
  assert.equal(dec.get("m5")!.quotesSent, 0);
  assert.equal(dec.get("m5")!.quotesWon, 1);
  // m3's October quote was lost on 30 Nov: counted in November's lost, not sent.
  assert.equal(nov.get("m3")!.quotesSent, 0);
  assert.equal(nov.get("m3")!.quotesLost, 1);
  assert.equal(staffKpiByKey("staff-win-rate")!.value(nov.get("m3")!), 0);
  assert.equal(staffKpiByKey("staff-win-rate")!.value(dec.get("m5")!), 100);
});

test("staff KPIs: null margin, days to pay and win rate when nothing to divide", () => {
  const zero = sumSnapshots([], 30);
  for (const k of ["staff-gross-margin", "staff-days-to-pay", "staff-win-rate", "staff-average-invoice"]) assert.equal(staffKpiByKey(k)!.value(zero), null, k);
});

test("staff KPIs: values from a snapshot", () => {
  const m5 = buildStaffSnapshots(facts, NOV).get("m5")!;
  const v = (k: string) => staffKpiByKey(k)!.value(m5);
  assert.equal(v("staff-sales"), 100_000);
  assert.equal(v("staff-invoice-count"), 1);
  assert.equal(v("staff-average-invoice"), 100_000);
  assert.equal(v("staff-gross-profit"), 60_000);
  assert.equal(v("staff-gross-margin"), 60);
  assert.equal(v("staff-cash-collected"), 50_000);
  assert.equal(v("staff-owed"), 60_000);
  assert.equal(v("staff-days-to-pay"), (60_000 / 116_000) * 30);
  assert.equal(v("staff-quotes-sent"), 2);
  assert.equal(v("staff-quote-value"), 42_000);
  assert.equal(v("staff-quotes-won"), 0);
  assert.equal(staffKpiByKey("revenue"), undefined);
});

test("staff KPI definitions: keys, groups, direction and money flags", () => {
  assert.deepEqual([...STAFF_KPI_GROUPS], ["Sales", "Collections", "Quotes"]);
  assert.deepEqual(STAFF_KPIS.map((d) => [d.key, d.group, d.unit, d.upIsGood, !!d.financial]), [
    ["staff-sales", "Sales", "money", true, true],
    ["staff-invoice-count", "Sales", "count", true, false],
    ["staff-average-invoice", "Sales", "money", true, true],
    ["staff-gross-profit", "Sales", "money", true, true],
    ["staff-gross-margin", "Sales", "pct", true, false],
    ["staff-cash-collected", "Collections", "money", true, true],
    ["staff-owed", "Collections", "money", null, true],
    ["staff-days-to-pay", "Collections", "days", false, false],
    ["staff-quotes-sent", "Quotes", "count", true, false],
    ["staff-quote-value", "Quotes", "money", true, true],
    ["staff-quotes-won", "Quotes", "count", true, false],
    ["staff-win-rate", "Quotes", "pct", true, false],
  ]);
  assert.equal(staffKpiByKey("staff-sales")!.name, "Sales (ex-VAT)");
  assert.equal(staffKpiByKey("staff-sales")!.formula, "Sum of their invoices' subtotals, before VAT and before credit notes");
  for (const c of TEAM_COLUMNS) assert.ok(staffKpiByKey(c), c);
});

const z: StaffSnapshot = sumSnapshots([], 30);

test("teamKeys: someone only in the comparison period still gets a row; none and unlinked last", () => {
  assert.deepEqual(teamKeys(new Map([["unlinked", z], ["m5", z]]), new Map([["m3", z], ["none", z]])), ["m5", "m3", "none", "unlinked"]);
});

test("teamKeys: a person silent now but active before gets a row from real snapshots", () => {
  // m3 sent a quote in October and nothing since; m5 invoiced in December and is fully paid.
  const f: StaffFacts = {
    invoices: [{ id: 1, person: "m5", date: "2026-12-03", subtotalCents: 10_000, totalCents: 11_600, creditedCents: 0, cogsCents: 0 }],
    payments: [{ invoiceId: 1, date: "2026-12-04", amountCents: 11_600 }, { invoiceId: null, date: "2026-12-09", amountCents: 500 }],
    quotes: [{ person: "m3", date: "2026-10-01", subtotalCents: 9_000, decision: null }],
  };
  const cur = buildStaffSnapshots(f, DEC);
  const prev = buildStaffSnapshots(f, { from: "2026-10-01", to: "2026-10-31" });
  assert.equal(cur.has("m3"), false);
  assert.deepEqual(teamKeys(cur, prev), ["m5", "m3", "unlinked"]);
  assert.equal(prev.get("m3")!.quotesSent, 1);
});

test("sortTeam: nulls last both ways", () => {
  const rows = [{ id: "a", values: { x: 3 } }, { id: "b", values: { x: null } }, { id: "c", values: { x: 7 } }];
  assert.deepEqual(sortTeam(rows, "x", "desc").map((r) => r.values.x), [7, 3, null]);
  assert.deepEqual(sortTeam(rows, "x", "asc").map((r) => r.values.x), [3, 7, null]);
  assert.deepEqual(rows.map((r) => r.id), ["a", "b", "c"]); // input untouched
});

test("sortTeam: stable for equal values and for nulls", () => {
  const rows = [
    { id: "a", values: { x: null } as Record<string, number | null> }, { id: "b", values: { x: 5 } },
    { id: "c", values: { x: null } }, { id: "d", values: { x: 5 } }, { id: "e", values: {} },
  ];
  assert.deepEqual(sortTeam(rows, "x", "desc").map((r) => r.id), ["b", "d", "a", "c", "e"]);
  assert.deepEqual(sortTeam(rows, "x", "asc").map((r) => r.id), ["b", "d", "a", "c", "e"]);
});

test("total equals the sum of rows, including Not recorded and Not linked", () => {
  const range = NOV;
  const snaps = buildStaffSnapshots(facts, range);
  const total = sumSnapshots([...snaps.values()], 30);
  const inRange = (d: string) => d >= range.from && d <= range.to;
  assert.equal(total.days, 30);
  assert.equal(total.cashCollectedCents, facts.payments.filter((p) => inRange(p.date)).reduce((a, p) => a + p.amountCents, 0));
  assert.equal(total.salesCents, facts.invoices.filter((i) => inRange(i.date)).reduce((a, i) => a + i.subtotalCents, 0));
  assert.equal(total.invoiceCount, facts.invoices.filter((i) => inRange(i.date)).length);
  assert.equal(total.quotesSent, facts.quotes.filter((q) => inRange(q.date)).length);
  // Owed: m5 60k + none 23.2k − 3.2k + m3 58k − 8k.
  assert.equal(total.owedEndCents, 60_000 + 20_000 + 50_000);
});
