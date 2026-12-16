import { test } from "node:test";
import assert from "node:assert/strict";
import { campaignResults, quoteResults, type MarketingData, type MkContact, type MkQuote } from "../marketing-data";
import { channelReport } from "../channels";

const RANGE = { from: "2026-11-17", to: "2026-12-16" };

function data(extra: Partial<MarketingData>): MarketingData {
  return { contacts: [], invoices: [], firstInvoice: new Map(), spendByDay: [], spendDocs: [], sms: [], clicks: [], formSignups: [], posts: [], followers: [], sends: [], quotes: [], ...extra };
}

const contact = (id: number, source: MkContact["source"], campaignId: number | null = null): MkContact => ({
  id, name: `C${id}`, phone: null, createdAt: "2026-06-01", source, campaignId, consent: "unknown",
  assignedMemberId: null, nextFollowUpAt: null, archived: false,
});

let quoteId = 0;
const quote = (contactId: number, extra: Partial<MkQuote> = {}): MkQuote => ({
  id: ++quoteId, contactId, date: "2026-12-01", status: "open", netCents: 10_000, campaignId: null, validUntil: "2026-12-31", invoice: null, ...extra,
});

test("channelReport puts quotes sent, open quote value and sales won from quotes under the customer's channel", () => {
  const d = data({
    contacts: [contact(1, "Instagram"), contact(2, "Referral")],
    quotes: [
      // Instagram: two sent in range (one still open), one draft, one old open quote.
      quote(1, { netCents: 40_000 }),
      quote(1, { status: "converted", netCents: 25_000, invoice: { status: "paid", date: "2026-12-05", netCents: 26_000 } }),
      quote(1, { status: "draft", netCents: 99_000 }),
      quote(1, { date: "2026-09-01", validUntil: null, netCents: 5_000 }),
      // Referral: one expired open quote (not open any more), one whose invoice was voided,
      // and one converted before the range with the invoice dated in it.
      quote(2, { date: "2026-11-20", validUntil: "2026-12-10", netCents: 7_000 }),
      quote(2, { status: "converted", netCents: 8_000, invoice: { status: "void", date: "2026-12-02", netCents: 8_000 } }),
      quote(2, { status: "converted", date: "2026-11-01", netCents: 3_000, invoice: { status: "open", date: "2026-11-20", netCents: 3_000 } }),
    ],
  });
  const rows = channelReport(d, RANGE, new Map());
  const ig = rows.find((r) => r.source === "Instagram")!;
  assert.equal(ig.quotesSent, 2);
  assert.equal(ig.openQuoteCents, 45_000);
  assert.equal(ig.wonFromQuotesCents, 26_000);
  const ref = rows.find((r) => r.source === "Referral")!;
  assert.equal(ref.quotesSent, 2);
  assert.equal(ref.openQuoteCents, 0);
  assert.equal(ref.wonFromQuotesCents, 3_000);
});

test("channelReport lists a channel that only has quotes in the period", () => {
  const d = data({ contacts: [contact(1, "TikTok")], quotes: [quote(1)] });
  const tt = channelReport(d, RANGE, new Map()).find((r) => r.source === "TikTok");
  assert.ok(tt);
  assert.equal(tt.leads, 0);
  assert.equal(tt.quotesSent, 1);
});

test("open quote value is as of the end of the range", () => {
  const d = data({
    contacts: [contact(1, "Instagram")],
    quotes: [quote(1, { date: "2026-10-20", validUntil: "2026-11-20", netCents: 6_000 }), quote(1, { date: "2026-12-10", netCents: 1_000 })],
  });
  const ig = channelReport(d, { from: "2026-10-01", to: "2026-10-31" }, new Map()).find((r) => r.source === "Instagram")!;
  // Valid on 31 October; the December quote didn't exist yet.
  assert.equal(ig.openQuoteCents, 6_000);
  assert.equal(ig.quotesSent, 1);
});

test("campaignResults credits a quote's own campaign over its contact's", () => {
  const d = data({
    contacts: [contact(1, "Instagram", 5), contact(2, "Referral", 5)],
    quotes: [
      quote(1, { campaignId: 9, netCents: 40_000 }),
      quote(1, { status: "converted", netCents: 20_000, invoice: { status: "partial", date: "2026-12-04", netCents: 20_000 } }),
      quote(2, { netCents: 7_000 }),
      quote(2, { status: "draft", campaignId: 9 }),
    ],
  });
  const r = campaignResults(d, new Map(), new Map(), "2026-12-16");
  const own = r.get(9)!;
  assert.equal(own.quotesSent, 1);
  assert.equal(own.openQuoteCents, 40_000);
  assert.equal(own.wonFromQuotesCents, 0);
  const viaContact = r.get(5)!;
  assert.equal(viaContact.quotesSent, 2);
  assert.equal(viaContact.openQuoteCents, 7_000);
  assert.equal(viaContact.wonFromQuotesCents, 20_000);
  // Quotes don't change the lead and sales figures campaigns already had.
  assert.equal(viaContact.leads, 2);
  assert.equal(viaContact.revenueCents, 0);
});

test("quoteResults leaves out drafts, quotes after the range and invoices that weren't issued", () => {
  const qs = [
    quote(1, { status: "draft" }),
    quote(1, { date: "2026-12-20" }),
    quote(1, { status: "converted", invoice: { status: "draft", date: "2026-12-05", netCents: 9_000 } }),
    quote(1, { status: "converted", invoice: { status: "paid", date: "2026-12-20", netCents: 9_000 } }),
  ];
  const r = quoteResults(qs, RANGE);
  assert.equal(r.quotesSent, 2);
  assert.equal(r.openQuoteCents, 0);
  assert.equal(r.wonFromQuotesCents, 0);
});

test("merged and void quotes don't count as quotes sent", () => {
  // Two quotes merged into one combined open quote count once; a voided quote not at all.
  const qs = [
    quote(1, { status: "merged" }),
    quote(1, { status: "merged" }),
    quote(1, { netCents: 20_000 }),
    quote(1, { status: "void" }),
  ];
  const r = quoteResults(qs, RANGE);
  assert.equal(r.quotesSent, 1);
  assert.equal(r.openQuoteCents, 20_000);
});
