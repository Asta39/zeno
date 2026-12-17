import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ROLE_PERMS, MODULES } from "../access";
import { quoteDecision } from "../deals-board";
import {
  attributeDoc, buildStaffSnapshots, sumSnapshots, teamKeys, sortTeam, staffKpiByKey,
  kpiViewFor, canSeeMoney, memberIdOf, parseStaffSearch, personLabeler,
  STAFF_KPIS, STAFF_KPI_GROUPS, TEAM_COLUMNS,
  type AttributionCtx, type KpiViewer, type Person, type StaffFacts, type StaffSnapshot,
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

test("attributeDoc: names ignore case; blank names are Not recorded; a member name beats the org name", () => {
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: "otieno" }, ctx), "m5");
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: "Luna Graphics LImited" }, ctx), "owner");
  const blank: AttributionCtx = { members: [{ id: 4, name: "", email: "rep@luna.co.ke" }], orgName: "Luna Graphics Limited" };
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: "rep@luna.co.ke" }, blank), "m4");
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: "Someone" }, blank), "n:Someone");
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

// ── Which view a viewer may see ─────────────────────────────────────────────

const people: Person[] = [
  { key: "owner", name: "Luna Graphics Limited", active: true, memberId: null },
  { key: "m3", name: "Wanjiku", active: true, memberId: 3 },
  { key: "m5", name: "Otieno", active: true, memberId: 5 },
  { key: "n:Old Name", name: "Old Name", active: false, memberId: null },
];

const viewer = (perms: string[], over: Partial<KpiViewer> = {}): KpiViewer =>
  ({ isOwner: false, role: "sales", memberId: 5, perms: new Set(perms), ...over });

const ANY_PARAM = ["all", "m3", "m5", "owner", "n:Old Name", "garbage", "", undefined];

// One test per row of the spec's "who sees what" table.

test("kpiViewFor table: reports only → Whole business, nothing new to pick", () => {
  const v = viewer(["reports"]);
  for (const p of ANY_PARAM) {
    const r = kpiViewFor(v, p, people)!;
    assert.deepEqual(r.view, { kind: "business" }, String(p));
    assert.equal(r.canBusiness, true);
    assert.equal(r.canTeam, false);
  }
});

test("kpiViewFor table: reports + kpis_team → Whole business; may pick business, all, anyone", () => {
  const v = viewer(["reports", "kpis_team"]);
  assert.deepEqual(kpiViewFor(v, undefined, people)!.view, { kind: "business" });
  assert.deepEqual(kpiViewFor(v, "all", people)!.view, { kind: "all" });
  for (const k of ["m3", "m5", "owner", "n:Old Name"]) {
    assert.deepEqual(kpiViewFor(v, k, people)!.view, { kind: "person", key: k }, k);
  }
  const r = kpiViewFor(v, undefined, people)!;
  assert.equal(r.canBusiness, true);
  assert.equal(r.canTeam, true);
  assert.equal(r.self, "m5");
});

test("kpiViewFor table: kpis_team without reports → All staff; may pick all and anyone, never business", () => {
  const v = viewer(["kpis_team"]);
  assert.deepEqual(kpiViewFor(v, undefined, people)!.view, { kind: "all" });
  assert.deepEqual(kpiViewFor(v, "all", people)!.view, { kind: "all" });
  assert.deepEqual(kpiViewFor(v, "m3", people)!.view, { kind: "person", key: "m3" });
  assert.deepEqual(kpiViewFor(v, "owner", people)!.view, { kind: "person", key: "owner" });
  assert.deepEqual(kpiViewFor(v, "garbage", people)!.view, { kind: "all" });
  const r = kpiViewFor(v, "all", people)!;
  assert.equal(r.canBusiness, false);
  assert.equal(r.canTeam, true);
});

test("kpiViewFor table: kpis_own without reports → own scorecard; may pick only themself", () => {
  const v = viewer(["kpis_own"]);
  const r = kpiViewFor(v, undefined, people)!;
  assert.deepEqual(r.view, { kind: "person", key: "m5" });
  assert.equal(r.canBusiness, false);
  assert.equal(r.canTeam, false);
  assert.equal(r.self, "m5");
  assert.deepEqual(kpiViewFor(v, "m5", people)!.view, { kind: "person", key: "m5" });
});

test("kpiViewFor table: kpis_own with reports → Whole business; may pick business or themself", () => {
  const v = viewer(["reports", "kpis_own"]);
  const r = kpiViewFor(v, undefined, people)!;
  assert.deepEqual(r.view, { kind: "business" });
  assert.equal(r.canBusiness, true);
  assert.equal(r.canTeam, false);
  assert.equal(r.self, "m5");
});

test("kpiViewFor table: none of the three → null", () => {
  assert.equal(kpiViewFor(viewer(["invoices", "financials", "dashboard"]), undefined, people), null);
  assert.equal(kpiViewFor(viewer([]), "all", people), null);
});

// The plan's tests.

test("kpiViewFor: own-only viewer cannot reach others by URL", () => {
  const v = { isOwner: false, role: "sales", memberId: 5, perms: new Set(["kpis_own"]) };
  for (const p of ["all", "m3", "owner", "n:Old Name", "garbage", undefined]) {
    assert.deepEqual(kpiViewFor(v, p, people)!.view, { kind: "person", key: "m5" }, String(p));
  }
});

test("kpiViewFor: reports + own lands on business, may pick self, not all", () => {
  const v = { isOwner: false, role: "sales", memberId: 5, perms: new Set(["reports", "kpis_own"]) };
  assert.deepEqual(kpiViewFor(v, undefined, people)!.view, { kind: "business" });
  assert.deepEqual(kpiViewFor(v, "m5", people)!.view, { kind: "person", key: "m5" });
  assert.deepEqual(kpiViewFor(v, "all", people)!.view, { kind: "business" });
  assert.deepEqual(kpiViewFor(v, "m3", people)!.view, { kind: "business" });
  assert.deepEqual(kpiViewFor(v, "n:Old Name", people)!.view, { kind: "business" });
});

test("kpiViewFor: team without reports lands on all; owner may pick anything", () => {
  const team = viewer(["kpis_team"], { role: "accountant", memberId: 7 });
  assert.deepEqual(kpiViewFor(team, undefined, people)!.view, { kind: "all" });

  const owner: KpiViewer = { isOwner: true, role: "admin", memberId: null, perms: new Set() };
  const r = kpiViewFor(owner, undefined, people)!;
  assert.deepEqual(r.view, { kind: "business" });
  assert.equal(r.canBusiness, true);
  assert.equal(r.canTeam, true);
  assert.equal(r.self, "owner");
  assert.deepEqual(kpiViewFor(owner, "all", people)!.view, { kind: "all" });
  for (const k of ["owner", "m3", "m5", "n:Old Name"]) {
    assert.deepEqual(kpiViewFor(owner, k, people)!.view, { kind: "person", key: k }, k);
  }
});

test("kpiViewFor: no relevant permission → null", () => {
  const v = { isOwner: false, role: "sales", memberId: 5, perms: new Set(["invoices"]) };
  for (const p of ["all", "m5", undefined]) assert.equal(kpiViewFor(v, p, people), null, String(p));
});

test("canSeeMoney", () => {
  assert.equal(canSeeMoney(viewer(["kpis_own"])), false);
  assert.equal(canSeeMoney(viewer(["kpis_own", "financials"])), true);
  assert.equal(canSeeMoney({ isOwner: true, role: "admin", memberId: null, perms: new Set() }), true);
  assert.equal(canSeeMoney({ isOwner: false, role: "admin", memberId: 2, perms: new Set() }), true);
});

// Edge cases.

test("kpiViewFor: owner (no member row) gets self owner and passes with an empty perm set", () => {
  const r = kpiViewFor({ isOwner: true, role: "admin", memberId: null, perms: new Set() }, "owner", people)!;
  assert.equal(r.self, "owner");
  assert.deepEqual(r.view, { kind: "person", key: "owner" });
});

test("kpiViewFor: role admin without explicit perms still gets everything", () => {
  const v: KpiViewer = { isOwner: false, role: "admin", memberId: 2, perms: new Set() };
  const r = kpiViewFor(v, undefined, people)!;
  assert.deepEqual(r.view, { kind: "business" });
  assert.equal(r.canBusiness, true);
  assert.equal(r.canTeam, true);
  assert.equal(r.self, "m2");
  assert.deepEqual(kpiViewFor(v, "all", people)!.view, { kind: "all" });
  assert.deepEqual(kpiViewFor(v, "m3", people)!.view, { kind: "person", key: "m3" });
});

test("kpiViewFor: a team viewer may open keys that are not in people", () => {
  const v = viewer(["kpis_team"]);
  assert.deepEqual(kpiViewFor(v, "n:Kamau & Sons Rep", people)!.view, { kind: "person", key: "n:Kamau & Sons Rep" });
  assert.deepEqual(kpiViewFor(v, "m999", people)!.view, { kind: "person", key: "m999" });
  assert.deepEqual(kpiViewFor(v, "n:Somebody", [])!.view, { kind: "person", key: "n:Somebody" });
});

test("kpiViewFor: malformed or non-person keys fall back to the landing view", () => {
  const v = viewer(["reports", "kpis_team"]);
  for (const p of ["none", "unlinked", "m", "mabc", "m-1", "m1.5", "n:", "n:   ", "ALL", " all"]) {
    assert.deepEqual(kpiViewFor(v, p, people)!.view, { kind: "business" }, p);
  }
});

test("kpiViewFor: empty or missing staff lands on the landing view", () => {
  for (const p of ["", undefined]) {
    assert.deepEqual(kpiViewFor(viewer(["reports", "kpis_team"]), p, people)!.view, { kind: "business" }, String(p));
    assert.deepEqual(kpiViewFor(viewer(["kpis_team"]), p, people)!.view, { kind: "all" }, String(p));
    assert.deepEqual(kpiViewFor(viewer(["kpis_own"]), p, people)!.view, { kind: "person", key: "m5" }, String(p));
  }
});

test("kpiViewFor: kpis_own with no member row and not owner has no self", () => {
  // Without reports there is nothing to show: null (the page redirects home).
  assert.equal(kpiViewFor(viewer(["kpis_own"], { memberId: null }), undefined, people), null);
  assert.equal(kpiViewFor(viewer(["kpis_own"], { memberId: null }), "m5", people), null);
  // With reports they fall back to Whole business.
  const r = kpiViewFor(viewer(["reports", "kpis_own"], { memberId: null }), "m5", people)!;
  assert.deepEqual(r.view, { kind: "business" });
  assert.equal(r.self, null);
  // With kpis_team they land on All staff and may still pick anyone.
  const t = kpiViewFor(viewer(["kpis_own", "kpis_team"], { memberId: null }), undefined, people)!;
  assert.deepEqual(t.view, { kind: "all" });
  assert.equal(t.self, null);
});

test("kpiViewFor: canOwn tells reports-only and reports + own apart", () => {
  assert.equal(kpiViewFor(viewer(["reports"]), undefined, people)!.canOwn, false);
  assert.equal(kpiViewFor(viewer(["reports"]), undefined, people)!.self, "m5"); // self kept for the title
  assert.equal(kpiViewFor(viewer(["reports", "kpis_own"]), undefined, people)!.canOwn, true);
  assert.equal(kpiViewFor(viewer(["reports", "kpis_own"], { memberId: null }), undefined, people)!.canOwn, false);
  assert.equal(kpiViewFor({ isOwner: true, role: "admin", memberId: null, perms: new Set() }, undefined, people)!.canOwn, true);
  assert.equal(kpiViewFor(viewer(["kpis_team"]), undefined, people)!.canOwn, false);
  assert.equal(kpiViewFor(viewer(["kpis_own"]), undefined, people)!.canOwn, true);
});

test("kpiViewFor: member keys are capped at 9 digits", () => {
  const v = viewer(["kpis_team"]);
  assert.deepEqual(kpiViewFor(v, "m123456789", people)!.view, { kind: "person", key: "m123456789" });
  assert.deepEqual(kpiViewFor(v, "m1234567890", people)!.view, { kind: "all" });
  assert.deepEqual(kpiViewFor(v, "m" + "9".repeat(5000), people)!.view, { kind: "all" });
  assert.deepEqual(kpiViewFor(v, "m012", people)!.view, { kind: "all" });
});

test("memberIdOf: numeric id for member keys, null otherwise", () => {
  assert.equal(memberIdOf("m12"), 12);
  assert.equal(memberIdOf("m123456789"), 123456789);
  assert.equal(memberIdOf("owner"), null);
  assert.equal(memberIdOf("n:Old Name"), null);
  assert.equal(memberIdOf("none"), null);
  assert.equal(memberIdOf("unlinked"), null);
});

test("parseStaffSearch keeps staff, including names with spaces and &", () => {
  const r = parseStaffSearch({ staff: "n:Kamau & Sons" });
  assert.equal(r.staff, "n:Kamau & Sons");
  const q = new URLSearchParams({ staff: r.staff! }).toString();
  assert.equal(parseStaffSearch(Object.fromEntries(new URLSearchParams(q))).staff, "n:Kamau & Sons");
  assert.equal(parseStaffSearch({ sort: "drop table" }).sort, "staff-sales");
  assert.equal(parseStaffSearch({ dir: "sideways" }).dir, "desc");
  assert.equal(parseStaffSearch({ staff: "" }).staff, undefined);
});

test("parseStaffSearch accepts team columns and asc", () => {
  const r = parseStaffSearch({ staff: "all", sort: "staff-win-rate", dir: "asc" });
  assert.deepEqual(r, { staff: "all", sort: "staff-win-rate", dir: "asc" });
  assert.equal(parseStaffSearch({ sort: "staff-gross-profit" }).sort, "staff-sales");
});

test("personLabeler: names from people, name-only keys, owner and member fallbacks, fixed row labels", () => {
  const label = personLabeler([
    { key: "owner", name: "Acme Ltd", active: true, memberId: null },
    { key: "m4", name: "Jane", active: true, memberId: 4 },
    { key: "m5", name: "  ", active: false, memberId: 5 },
  ]);
  assert.equal(label("owner"), "Acme Ltd");
  assert.equal(label("m4"), "Jane");
  assert.equal(label("m5"), "Member 5");
  assert.equal(label("m9"), "Member 9");
  assert.equal(label("n:Tom & Co"), "Tom & Co");
  assert.equal(label("none"), "Not recorded");
  assert.equal(label("unlinked"), "Not linked to an invoice");
  assert.equal(personLabeler([])("owner"), "Owner");
});

test("buildStaffSnapshots: a deposit paid before its invoice date still counts for the invoice's creator", () => {
  const early: StaffFacts = {
    invoices: [{ id: 50, person: "m5", date: "2026-12-03", subtotalCents: 10_000, totalCents: 11_600, creditedCents: 0, cogsCents: 0 }],
    payments: [{ invoiceId: 50, date: "2026-11-28", amountCents: 5_000 }],
    quotes: [],
  };
  const nov = buildStaffSnapshots(early, { from: "2026-11-01", to: "2026-11-30" });
  assert.equal(nov.get("m5")!.cashCollectedCents, 5_000);
  assert.equal(nov.get("unlinked"), undefined);
  assert.equal(nov.get("m5")!.invoiceCount, 0);
  assert.equal(nov.get("m5")!.owedEndCents, 0); // the invoice isn't dated by the end of November yet
});
