import { test } from "node:test";
import assert from "node:assert/strict";
import {
  quoteColumn, isNewLead, FOLLOWED_UP_STATUSES, needsNudge, attribution, headline, defaultValidUntil,
  NUDGE_DAYS, LEAD_WINDOW_DAYS, LOST_WINDOW_DAYS, DECIDED_WINDOW_DAYS, DEFAULT_VALID_DAYS,
  type BoardQuote, type BoardInvoice, type BoardLead,
} from "../deals-board";

const TODAY = "2026-12-16";

function inv(overrides: Partial<BoardInvoice> = {}): BoardInvoice {
  return { id: 100, number: "INV-0100", status: "open", date: "2026-12-03", netCents: 50_000, totalCents: 58_000, paidCents: 0, ...overrides };
}

function q(overrides: Partial<BoardQuote> = {}): BoardQuote {
  return {
    id: 1, number: "QT-0001", contactId: 10, contactName: "Wanjiku Traders", date: "2026-12-05", validUntil: "2026-12-20",
    status: "open", decidedAt: null, netCents: 100_000, campaignId: null, ownerIds: [], invoice: null, ...overrides,
  };
}

function lead(overrides: Partial<BoardLead> = {}): BoardLead {
  return { contactId: 10, name: "Otieno Hardware", createdAt: "2026-12-10", ownerId: null, source: null, campaignId: null, hasInvoice: false, quotes: [], ...overrides };
}

test("constants match the plan", () => {
  assert.equal(NUDGE_DAYS, 6);
  assert.equal(LEAD_WINDOW_DAYS, 30);
  assert.equal(LOST_WINDOW_DAYS, 30);
  assert.equal(DECIDED_WINDOW_DAYS, 90);
  assert.equal(DEFAULT_VALID_DAYS, 30);
});

// ── quoteColumn ─────────────────────────────────────────────────────────────

test("quoteColumn: an open quote still valid is in Quote sent", () => {
  assert.deepEqual(quoteColumn(q({ validUntil: "2026-12-20" }), TODAY), { column: "sent", tag: null });
});

test("quoteColumn: an open quote valid until today is still sent", () => {
  assert.deepEqual(quoteColumn(q({ validUntil: TODAY }), TODAY), { column: "sent", tag: null });
});

test("quoteColumn: an open quote past valid-until is Lost, tagged expired, within 30 days", () => {
  const expired = q({ validUntil: "2026-12-10", date: "2026-11-20" });
  assert.deepEqual(quoteColumn(expired, TODAY), { column: "lost", tag: "expired" });
  assert.equal(quoteColumn({ ...expired, validUntil: "2026-10-01" }, TODAY), null);
});

test("quoteColumn: an open quote with no valid-until never expires", () => {
  assert.deepEqual(quoteColumn(q({ validUntil: null, date: "2025-03-01" }), TODAY), { column: "sent", tag: null });
});

test("quoteColumn: accepted quotes are Accepted", () => {
  assert.deepEqual(quoteColumn(q({ status: "accepted" }), TODAY), { column: "accepted", tag: null });
});

test("quoteColumn: a converted quote with a draft invoice stays Accepted, tagged invoice drafted", () => {
  assert.deepEqual(quoteColumn(q({ status: "converted", invoice: inv({ status: "draft" }) }), TODAY), { column: "accepted", tag: "invoice_drafted" });
});

test("quoteColumn: a converted quote with an issued invoice this month is Won; last month is off the board", () => {
  assert.deepEqual(quoteColumn(q({ status: "converted", invoice: inv({ status: "open", date: "2026-12-03" }) }), TODAY), { column: "won", tag: null });
  for (const status of ["partial", "paid", "closed"]) {
    assert.deepEqual(quoteColumn(q({ status: "converted", invoice: inv({ status, date: "2026-12-01" }) }), TODAY), { column: "won", tag: null });
  }
  assert.equal(quoteColumn(q({ status: "converted", invoice: inv({ status: "open", date: "2026-11-28" }) }), TODAY), null);
});

test("quoteColumn: a converted quote whose invoice was voided is Lost, tagged invoice voided (never Won)", () => {
  assert.deepEqual(quoteColumn(q({ status: "converted", invoice: inv({ status: "void", date: "2026-12-03" }) }), TODAY), { column: "lost", tag: "invoice_voided" });
});

test("quoteColumn: declined quotes are Lost for 30 days from the decision", () => {
  assert.deepEqual(quoteColumn(q({ status: "declined", decidedAt: "2026-12-01" }), TODAY), { column: "lost", tag: null });
  assert.equal(quoteColumn(q({ status: "declined", decidedAt: "2026-10-01" }), TODAY), null);
});

test("quoteColumn: a declined quote with no decision date falls back to the quote date", () => {
  assert.deepEqual(quoteColumn(q({ status: "declined", decidedAt: null, date: "2026-12-05" }), TODAY), { column: "lost", tag: null });
  assert.equal(quoteColumn(q({ status: "declined", decidedAt: null, date: "2026-09-05" }), TODAY), null);
});

test("quoteColumn: a decision timestamp is read by its date", () => {
  assert.deepEqual(quoteColumn(q({ status: "declined", decidedAt: "2026-12-01T09:30:00.000Z" }), TODAY), { column: "lost", tag: null });
});

test("quoteColumn: draft quotes are not on the board", () => {
  assert.equal(quoteColumn(q({ status: "draft" }), TODAY), null);
});

// ── isNewLead ───────────────────────────────────────────────────────────────

test("isNewLead: a recent contact with nothing yet is a new lead", () => {
  assert.equal(isNewLead(lead({ createdAt: "2026-12-10" }), TODAY), true);
  assert.equal(isNewLead(lead({ createdAt: "2026-12-10T08:00:00.000Z" }), TODAY), true);
});

test("isNewLead: an open quote moves the contact off New leads", () => {
  assert.equal(isNewLead(lead({ quotes: [{ id: 1, number: "QT-0001", status: "open" }] }), TODAY), false);
});

test("isNewLead: a contact with only a draft quote is still a new lead", () => {
  assert.equal(isNewLead(lead({ quotes: [{ id: 1, number: "QT-0001", status: "draft" }] }), TODAY), true);
});

test("isNewLead: merged and draft quotes don't hide a new lead", () => {
  assert.equal(isNewLead(lead({ createdAt: "2026-12-10", quotes: [
    { id: 1, number: "QT-0001", status: "merged" }, { id: 2, number: "QT-0002", status: "draft" },
  ] }), TODAY), true);
});

test("isNewLead: a void quote doesn't hide a new lead", () => {
  assert.equal(isNewLead(lead({ quotes: [{ id: 1, number: "QT-0001", status: "void" }] }), TODAY), true);
});

test("isNewLead: contacts older than 30 days or with an invoice are not new leads", () => {
  assert.equal(isNewLead(lead({ createdAt: "2026-11-01" }), TODAY), false);
  assert.equal(isNewLead(lead({ hasInvoice: true }), TODAY), false);
});

// ── needsNudge ──────────────────────────────────────────────────────────────

test("needsNudge: an open quote 6 or more days old needs a follow-up", () => {
  assert.equal(needsNudge(q({ date: "2026-12-10" }), TODAY), 6);
  assert.equal(needsNudge(q({ date: "2026-12-01" }), TODAY), 15);
  assert.equal(needsNudge(q({ date: "2026-12-11" }), TODAY), null);
});

test("needsNudge: only quotes in Quote sent are nudged", () => {
  assert.equal(needsNudge(q({ status: "accepted", date: "2026-12-01" }), TODAY), null);
  assert.equal(needsNudge(q({ date: "2026-11-20", validUntil: "2026-12-10" }), TODAY), null); // expired
});

test("needsNudge: counts from the last follow-up when it is later than the quote", () => {
  assert.equal(needsNudge(q({ date: "2026-12-01", lastFollowUpAt: "2026-12-13" }), TODAY), null);
  assert.equal(needsNudge(q({ date: "2026-12-01", lastFollowUpAt: "2026-12-10" }), TODAY), 6);
  assert.equal(needsNudge(q({ date: "2026-12-01", lastFollowUpAt: null }), TODAY), 15);
  assert.equal(needsNudge(q({ date: "2026-12-10", lastFollowUpAt: "2026-12-01" }), TODAY), 6); // older than the quote: ignored
});

// ── attribution ─────────────────────────────────────────────────────────────

test("attribution: the quote's campaign overrides the contact's; the source is the contact's", () => {
  assert.deepEqual(attribution(q({ campaignId: 7 }), { source: "instagram", campaignId: 3 }), { source: "instagram", campaignId: 7 });
  assert.deepEqual(attribution(q({ campaignId: null }), { source: "referral", campaignId: 3 }), { source: "referral", campaignId: 3 });
  assert.deepEqual(attribution(q({ campaignId: null }), { source: null, campaignId: null }), { source: null, campaignId: null });
});

// ── headline ────────────────────────────────────────────────────────────────

test("headline: open sums only the Quote sent column; won sums the Won invoices' net", () => {
  const quotes = [
    q({ id: 1, netCents: 10_000 }),
    q({ id: 2, netCents: 20_000, validUntil: null }),
    q({ id: 3, netCents: 40_000, status: "accepted" }),
    q({ id: 4, netCents: 80_000, validUntil: "2026-12-10", date: "2026-11-20" }), // expired
    q({ id: 5, netCents: 99_000, status: "converted", invoice: inv({ netCents: 95_000, date: "2026-12-03" }) }),
    q({ id: 6, netCents: 70_000, status: "converted", invoice: inv({ netCents: 65_000, date: "2026-11-28" }) }), // last month
    q({ id: 7, netCents: 30_000, status: "converted", invoice: inv({ netCents: 30_000, status: "void" }) }),
    q({ id: 8, netCents: 30_000, status: "converted", invoice: inv({ netCents: 30_000, status: "draft" }) }),
    q({ id: 9, netCents: 500, status: "draft" }),
  ];
  const h = headline(quotes, TODAY);
  assert.equal(h.openCents, 30_000);
  assert.equal(h.openCount, 2);
  assert.equal(h.wonThisMonthCents, 95_000);
});

test("headline: win rate is converted over decided in the last 90 days", () => {
  const quotes = [
    q({ id: 1, status: "converted", decidedAt: "2026-12-01", invoice: inv({ date: "2026-12-01" }) }),
    q({ id: 2, status: "converted", decidedAt: "2026-11-10", invoice: inv({ date: "2026-11-10", status: "paid" }) }),
    q({ id: 3, status: "converted", decidedAt: "2026-10-01", invoice: inv({ date: "2026-10-01", status: "closed" }) }),
    q({ id: 4, status: "declined", decidedAt: "2026-11-15" }),
    q({ id: 5, status: "open", date: "2026-11-01", validUntil: "2026-12-01" }), // expired by date
    q({ id: 6, status: "declined", decidedAt: "2026-08-01" }), // outside 90 days
    q({ id: 7, status: "open" }), // not decided
    q({ id: 8, status: "accepted" }), // not decided
  ];
  assert.equal(headline(quotes, TODAY).winRate, 0.6);
});

test("headline: with no decided quotes the win rate is null", () => {
  assert.equal(headline([q(), q({ status: "accepted" })], TODAY).winRate, null);
  assert.equal(headline([], TODAY).winRate, null);
});

test("headline: a converted quote whose invoice was voided counts as lost in the win rate", () => {
  const quotes = [
    q({ id: 1, status: "converted", decidedAt: "2026-12-01", invoice: inv({ date: "2026-12-01" }) }),
    q({ id: 2, status: "converted", decidedAt: "2026-12-02", invoice: inv({ date: "2026-12-02", status: "void" }) }),
  ];
  const h = headline(quotes, TODAY);
  assert.equal(h.winRate, 0.5);
  assert.equal(h.wonThisMonthCents, 50_000);
});

test("headline: median days to yes runs from quote date to issued invoice date", () => {
  const quotes = [
    q({ id: 1, status: "converted", date: "2026-11-20", decidedAt: "2026-11-24", invoice: inv({ date: "2026-11-24" }) }), // 4
    q({ id: 2, status: "converted", date: "2026-11-20", decidedAt: "2026-11-30", invoice: inv({ date: "2026-11-30" }) }), // 10
    q({ id: 3, status: "converted", date: "2026-11-20", decidedAt: "2026-12-10", invoice: inv({ date: "2026-12-10" }) }), // 20
    q({ id: 4, status: "converted", date: "2026-11-01", decidedAt: "2026-11-02", invoice: inv({ date: "2026-11-02", status: "void" }) }), // ignored
    q({ id: 5, status: "converted", date: "2026-11-01", decidedAt: "2026-11-02", invoice: inv({ date: "2026-11-02", status: "draft" }) }), // ignored
  ];
  assert.equal(headline(quotes, TODAY).medianDaysToYes, 10);
  assert.equal(headline([q()], TODAY).medianDaysToYes, null);
});

test("headline: a foreign-currency quote sums exactly the KES netCents given", () => {
  // The loader passes KES subtotalCents; a USD 1,000 quote at 129.5 is KES 129,500.
  const quotes = [
    q({ id: 1, netCents: 12_950_000 }),
    q({ id: 2, netCents: 333 }),
    q({ id: 3, status: "converted", invoice: inv({ netCents: 12_950_001, date: "2026-12-03" }) }),
  ];
  const h = headline(quotes, TODAY);
  assert.equal(h.openCents, 12_950_333);
  assert.equal(h.wonThisMonthCents, 12_950_001);
});

// ── defaultValidUntil ───────────────────────────────────────────────────────

test("defaultValidUntil is 30 days after the quote date", () => {
  assert.equal(defaultValidUntil("2026-12-16"), "2027-01-15");
  assert.equal(defaultValidUntil("2026-02-01"), "2026-03-03");
});

test("FOLLOWED_UP_STATUSES: a sent, in-flight or unanswered (timed-out) text all count as a follow-up", () => {
  assert.deepEqual([...FOLLOWED_UP_STATUSES].sort(), ["sending", "sent", "unknown"]);
});
