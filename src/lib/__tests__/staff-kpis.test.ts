import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ROLE_PERMS, MODULES } from "../access";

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
