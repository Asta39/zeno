/**
 * Public demo sandbox: pure checks only (no database).
 * Run: npx tsx --test src/lib/__tests__/demo.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { isDemoOrg, isDemoGuest, maskPhone, DemoBlockedError, demoLockedDocIds, DEMO_GUEST_PERMS } from "../demo";
import { shiftDateString, shiftBackupDates, daysBetween } from "../demo-dates";
import { getSimulatedGateway } from "../payments/gateway";

test("isDemoOrg is off unless DEMO_ORG_ID is set, and matches only that org", () => {
  delete process.env.DEMO_ORG_ID;
  assert.equal(isDemoOrg(42), false);
  process.env.DEMO_ORG_ID = "42";
  assert.equal(isDemoOrg(42), true);
  assert.equal(isDemoOrg(7), false);
  assert.equal(isDemoOrg(undefined), false);
  process.env.DEMO_ORG_ID = "not-a-number";
  assert.equal(isDemoOrg(42), false);
});

test("isDemoGuest: only the demo_guest role in the demo org, never the owner", () => {
  process.env.DEMO_ORG_ID = "42";
  assert.equal(isDemoGuest({ orgId: 42, role: "demo_guest", isOwner: false }), true);
  assert.equal(isDemoGuest({ orgId: 42, role: "admin", isOwner: true }), false);
  assert.equal(isDemoGuest({ orgId: 42, role: "demo_guest", isOwner: true }), false);
  assert.equal(isDemoGuest({ orgId: 7, role: "demo_guest", isOwner: false }), false);
  assert.equal(isDemoGuest(null), false);
});

test("guest permissions leave out settings, staff, payouts and bulk SMS", () => {
  for (const p of ["settings", "staff", "can_payout", "campaigns"]) {
    assert.ok(!(DEMO_GUEST_PERMS as readonly string[]).includes(p), p);
  }
  assert.ok((DEMO_GUEST_PERMS as readonly string[]).includes("invoices"));
});

test("blocked message names the action and points to the trial", () => {
  const e = new DemoBlockedError("deleting documents");
  assert.match(e.message, /demo company, so deleting documents is switched off/);
  assert.match(e.message, /free trial/);
});

test("tour documents are locked by id", () => {
  process.env.DEMO_TOUR_QUOTE_ID = "11";
  process.env.DEMO_TOUR_INVOICE_ID = "12";
  assert.deepEqual([...demoLockedDocIds()].sort(), [11, 12]);
  delete process.env.DEMO_TOUR_INVOICE_ID;
  assert.deepEqual([...demoLockedDocIds()], [11]);
});

test("maskPhone keeps only the first 4 and last 3 digits", () => {
  assert.equal(maskPhone("0712345678"), "0712 *** 678");
  assert.equal(maskPhone("254712345678"), "0712 *** 678");
  assert.equal(maskPhone("+254 712 345 678"), "0712 *** 678");
  assert.equal(maskPhone("12"), "the customer's phone");
});

test("simulated gateway: prompt returns a DEMO ref, payouts and C2B refuse", async () => {
  const gw = getSimulatedGateway("mpesa_daraja");
  const r = await gw.requestPayment({ phone: "0712345678", amountCents: 4_500_000, accountRef: "INV-0412", description: "x" });
  assert.match(r.providerRef, /^DEMO-/);
  await assert.rejects(gw.payOut({ destination: "0712345678", destinationType: "phone", amountCents: 100, reason: "x" }), /demo company/);
  await assert.rejects(gw.registerC2b!(), /demo company/);
});

test("shiftDateString moves dates and timestamps, leaves other strings", () => {
  assert.equal(shiftDateString("2026-12-04", 3), "2026-12-07");
  assert.equal(shiftDateString("2026-12-30", 3), "2027-01-02");
  assert.equal(shiftDateString("2026-12-04T09:14:00.000Z", 1), "2026-12-05T09:14:00.000Z");
  assert.equal(shiftDateString("2026-12-04T09:14:00Z", 1), "2026-12-05T09:14:00Z");
  assert.equal(shiftDateString("INV-0412", 5), "INV-0412");
  assert.equal(shiftDateString("2026-11", 5), "2026-11");
  assert.equal(shiftDateString("2026-12-04", 0), "2026-12-04");
});

test("shiftBackupDates shifts every table and the org row, without mutating the input", () => {
  const backup = {
    orgId: 42,
    generatedAt: "2026-12-08T00:00:00.000Z",
    org: { id: 42, created_at: "2026-08-01T10:00:00.000Z", name: "Kamau Print & Brand" },
    tables: { documents: [{ id: 1, date: "2026-12-01", due_date: "2026-12-04", number: "INV-0412", total_cents: 9_000_000 }] },
    rowCounts: { documents: 1 },
  };
  const out = shiftBackupDates(backup, 10);
  assert.equal(out.tables.documents[0].date, "2026-12-11");
  assert.equal(out.tables.documents[0].due_date, "2026-12-14");
  assert.equal(out.tables.documents[0].number, "INV-0412");
  assert.equal(out.tables.documents[0].total_cents, 9_000_000);
  assert.equal(out.org!.created_at, "2026-08-11T10:00:00.000Z");
  assert.equal(backup.tables.documents[0].date, "2026-12-01");
});

test("daysBetween counts calendar days", () => {
  assert.equal(daysBetween("2026-12-08T23:59:00Z", "2026-12-09T00:01:00Z"), 1);
  assert.equal(daysBetween("2026-12-08", "2026-12-08"), 0);
  assert.equal(daysBetween("2026-12-31", "2027-01-30"), 30);
});
