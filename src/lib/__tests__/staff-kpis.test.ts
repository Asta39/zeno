import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ROLE_PERMS, MODULES } from "../access";
import { quoteDecision } from "../deals-board";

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
