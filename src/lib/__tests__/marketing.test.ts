import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeSource, cleanPromoCode } from "../marketing";
import {
  marketingSnapshot,
  monthlyMarketingSnapshots,
  segmentCustomers,
  campaignResults,
  promoResults,
  sourceBreakdown,
  smsReachedProvider,
  MARKETING_KPIS,
  type MarketingData,
  type MkContact,
  type MkInvoice,
} from "../marketing-data";
import { compareKpis } from "../kpis";

const contact = (id: number, createdAt: string, extra: Partial<MkContact> = {}): MkContact => ({
  id, name: `C${id}`, phone: "0700000000", createdAt, source: null, campaignId: null, consent: "unknown",
  assignedMemberId: null, nextFollowUpAt: null, archived: false, ...extra,
});
let invId = 0;
const inv = (contactId: number | null, date: string, net: number, extra: Partial<MkInvoice> = {}): MkInvoice => ({
  id: ++invId, contactId, date, netCents: net, campaignId: null, promoCodeId: null, ...extra,
});

function build(contacts: MkContact[], invoices: MkInvoice[], extra: Partial<MarketingData> = {}): MarketingData {
  const sorted = [...invoices].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id));
  const firstInvoice = new Map<number, string>();
  for (const i of sorted) if (i.contactId && !firstInvoice.has(i.contactId)) firstInvoice.set(i.contactId, i.date);
  return { contacts, invoices: sorted, firstInvoice, spendByDay: [], spendDocs: [], sms: [], clicks: [], formSignups: [], posts: [], followers: [], sends: [], quotes: [], ...extra };
}

test("normalizeSource maps the spellings people actually type", () => {
  assert.equal(normalizeSource("Refferals"), "Referral");
  assert.equal(normalizeSource("REFERAL"), "Referral");
  assert.equal(normalizeSource("WALK-INS"), "Walk-in");
  assert.equal(normalizeSource("Walkin"), "Walk-in");
  assert.equal(normalizeSource("facebook"), "Facebook");
  assert.equal(normalizeSource("IG"), "Instagram");
  assert.equal(normalizeSource("Print / billboard"), "Print / billboard");
  assert.equal(normalizeSource("my cousin's shop"), "Other");
  assert.equal(normalizeSource("  "), null);
  assert.equal(normalizeSource(null), null);
});

test("cleanPromoCode upper-cases and strips spaces", () => {
  assert.equal(cleanPromoCode(" wanjiku 10 "), "WANJIKU10");
});

test("marketingSnapshot splits new and returning customers", () => {
  const data = build(
    [
      contact(1, "2026-09-10", { source: "Instagram" }), // old customer, buys again in Nov
      contact(2, "2026-11-03", { source: "Referral" }), // new lead, buys in Nov after 4 days
      contact(3, "2026-11-20"), // new lead, never buys
      contact(4, "2026-05-01"), // bought in Jun only: lapsed by end of Nov
    ],
    [
      inv(1, "2026-10-15", 10_000),
      inv(1, "2026-11-05", 20_000),
      inv(2, "2026-11-07", 50_000),
      inv(2, "2026-11-25", 5_000),
      inv(4, "2026-06-01", 7_000),
      inv(null, "2026-11-10", 1_000), // walk-in sale with no contact
    ],
    { spendByDay: [{ date: "2026-11-02", cents: 30_000 }, { date: "2026-10-30", cents: 99_999 }] },
  );
  const s = marketingSnapshot(data, { from: "2026-11-01", to: "2026-11-30" });
  assert.equal(s.newLeads, 2);
  assert.equal(s.leadsWithSource, 1);
  assert.equal(s.convertedLeads, 1);
  assert.equal(s.newCustomers, 1);
  assert.equal(s.medianDaysToFirstPurchase, 4);
  assert.equal(s.newCustomerRevenueCents, 55_000);
  assert.equal(s.firstOrderTotalCents, 50_000);
  assert.equal(s.returningRevenueCents, 20_000);
  assert.equal(s.revenueCents, 76_000);
  assert.equal(s.invoiceCount, 3);
  assert.equal(s.activeCustomers, 2);
  assert.equal(s.returningCustomers, 1);
  // Prior window is October: customer 1 bought then and again in November.
  assert.equal(s.priorBuyers, 1);
  assert.equal(s.retainedBuyers, 1);
  assert.equal(s.lapsedCustomers, 1);
  assert.equal(s.everBuyers, 3);
  assert.equal(s.lifetimeRevenueCents, 93_000);
  assert.equal(s.spendCents, 30_000);

  const kpi = (key: string) => MARKETING_KPIS.find((k) => k.key === key)!.value(s);
  assert.equal(kpi("cac"), 30_000);
  assert.equal(kpi("cost-per-lead"), 15_000);
  assert.equal(kpi("lead-conversion"), 50);
  assert.equal(kpi("retention-rate"), 100);
  assert.equal(kpi("purchase-frequency"), 1.5);
});

test("ratios with nothing to divide by are null, not zero", () => {
  const s = marketingSnapshot(build([], []), { from: "2026-11-01", to: "2026-11-30" });
  for (const key of ["cac", "cost-per-lead", "lead-conversion", "retention-rate", "return-on-spend", "ltv-cac", "sms-delivery"]) {
    assert.equal(MARKETING_KPIS.find((k) => k.key === key)!.value(s), null, key);
  }
  const rows = compareKpis(s, s, MARKETING_KPIS);
  assert.equal(rows.length, MARKETING_KPIS.length);
  assert.equal(new Set(MARKETING_KPIS.map((k) => k.key)).size, MARKETING_KPIS.length);
});

test("monthly snapshots match a direct snapshot of the same month", () => {
  const data = build(
    [contact(1, "2026-01-05"), contact(2, "2026-06-10"), contact(3, "2026-11-11")],
    [inv(1, "2026-02-01", 100), inv(1, "2026-07-09", 200), inv(2, "2026-06-12", 300), inv(3, "2026-11-12", 400), inv(2, "2026-12-03", 500)],
    { spendByDay: [{ date: "2026-06-01", cents: 1000 }, { date: "2026-12-02", cents: 50 }] },
  );
  for (const m of monthlyMarketingSnapshots(data, "2026-12-15", 12)) {
    assert.deepEqual(m.snapshot, marketingSnapshot(data, m.range), m.month);
  }
});

test("segments follow recency and frequency", () => {
  const asOf = "2026-12-15";
  const data = build(
    [contact(1, "2025-01-01"), contact(2, "2026-12-01"), contact(3, "2025-01-01"), contact(4, "2025-01-01"), contact(5, "2026-12-10"), contact(6, "2025-01-01", { archived: true })],
    [
      inv(1, "2026-11-01", 1), inv(1, "2026-11-20", 1), inv(1, "2026-12-10", 1), // 3 orders, last 5 days ago
      inv(2, "2026-12-05", 1), // single order 10 days ago
      inv(3, "2026-07-01", 1), inv(3, "2026-08-01", 1), // 2 orders, last ~4.5 months ago
      inv(4, "2025-06-01", 1), // over a year ago
      inv(6, "2026-12-01", 1),
    ],
  );
  const seg = new Map(segmentCustomers(data, asOf).map((m) => [m.contact.id, m.segment]));
  assert.equal(seg.get(1), "champions");
  assert.equal(seg.get(2), "new");
  assert.equal(seg.get(3), "at_risk");
  assert.equal(seg.get(4), "lost");
  assert.equal(seg.get(5), "never_bought");
  assert.equal(seg.has(6), false, "archived contacts are left out");
});

test("each invoice credits one campaign: its own tag beats the customer's first touch", () => {
  const data = build(
    [contact(1, "2026-11-01", { campaignId: 10 }), contact(2, "2026-11-01"), contact(3, "2026-11-01", { campaignId: 10 })],
    [
      inv(1, "2026-11-02", 1_000), // via lead → campaign 10
      inv(1, "2026-11-03", 2_000, { campaignId: 20 }), // tagged → campaign 20
      inv(2, "2026-11-04", 4_000, { promoCodeId: 7 }), // promo of campaign 20
      inv(2, "2026-11-05", 8_000), // no credit
    ],
    {
      spendDocs: [{ id: 1, type: "expense", number: "EXP-1", date: "2026-11-01", netCents: 500, campaignId: 20, contactName: "Meta" }],
      sms: [{ date: "2026-11-01", ok: true, smsCampaignId: 99 }, { date: "2026-11-01", ok: false, smsCampaignId: 99 }],
    },
  );
  const r = campaignResults(data, new Map([[7, 20]]), new Map([[99, 10]]), "2026-11-30");
  assert.deepEqual(
    { leads: r.get(10)!.leads, won: r.get(10)!.customersWon, rev: r.get(10)!.revenueCents, sms: r.get(10)!.smsSent },
    { leads: 2, won: 1, rev: 1_000, sms: 1 },
  );
  assert.equal(r.get(20)!.revenueCents, 6_000);
  assert.equal(r.get(20)!.revenueFromTagsCents, 6_000);
  assert.equal(r.get(20)!.spendCents, 500);
  assert.deepEqual(promoResults(data).get(7), { invoices: 1, revenueCents: 4_000, customers: 1 });
});

test("source breakdown counts leads, first purchases and sales per source", () => {
  const data = build(
    [contact(1, "2026-11-01", { source: "Instagram" }), contact(2, "2026-11-02"), contact(3, "2026-01-01", { source: "Instagram" })],
    [inv(1, "2026-11-03", 100), inv(3, "2026-02-01", 50), inv(3, "2026-11-04", 70)],
  );
  const rows = sourceBreakdown(data, { from: "2026-11-01", to: "2026-11-30" });
  const ig = rows.find((r) => r.source === "Instagram")!;
  assert.deepEqual({ leads: ig.leads, customers: ig.customers, rev: ig.revenueCents }, { leads: 1, customers: 1, rev: 170 });
  assert.equal(rows.find((r) => r.source === "Not known")!.leads, 1);
});

test("smsReachedProvider: only texts that went to the SMS provider count as attempted", () => {
  const at = "2026-11-01T09:00:00.000Z";
  assert.equal(smsReachedProvider({ status: "sent", sentAt: at, logged: true }), true);
  // No answer from the provider: it was attempted (and may have arrived).
  assert.equal(smsReachedProvider({ status: "unknown", sentAt: at, logged: false }), true);
  assert.equal(smsReachedProvider({ status: "sending", sentAt: at, logged: false }), true);
  // The provider said no: a marketing_sends row was written.
  assert.equal(smsReachedProvider({ status: "failed", sentAt: at, logged: true }), true);
  // Failed before sending (opted out, contact removed, too long): no marketing_sends row.
  assert.equal(smsReachedProvider({ status: "failed", sentAt: at, logged: false }), false);
  assert.equal(smsReachedProvider({ status: "pending", sentAt: null, logged: false }), false);
  // The old one-shot sender always called the provider and left failed rows without a sent_at.
  assert.equal(smsReachedProvider({ status: "failed", sentAt: null, logged: false }), true);
});
