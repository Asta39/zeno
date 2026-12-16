import { test } from "node:test";
import assert from "node:assert/strict";
import { quoteJoins, quoteEnrolmentsToStop, quoteStillOpen, quoteSchedule, followedUpRecently, withQuoteNumber, quoteFieldMisused, triggerOf, shouldLeave, SEQUENCE_TEMPLATES, validateSteps, smsStepParts, type QuoteFacts } from "../sequences";

const TODAY = "2026-12-16";
const ON = "2026-12-10T08:30:00.000Z"; // the sequence was switched on
const q = (o: Partial<QuoteFacts>): QuoteFacts => ({ id: 1, number: "QT-0001", contactId: 10, date: "2026-12-12", status: "open", validUntil: "2027-01-11", ...o });

test("quote_sent is a trigger that doesn't stop on a purchase", () => {
  const t = triggerOf("quote_sent");
  assert.ok(t);
  assert.equal(t.label, "A quote is sent");
  assert.equal(t.stopsOnPurchase, false);
  // Buying something else doesn't end a quote follow-up; the quote's own status does.
  assert.equal(shouldLeave("quote_sent", "2026-12-12", "2026-12-14"), false);
});

test("quoteJoins: a quote dated before the sequence was switched on doesn't join", () => {
  assert.deepEqual(quoteJoins(ON, TODAY, [q({ date: "2026-12-09" })], new Set()), []);
  assert.deepEqual(quoteJoins(ON, TODAY, [q({ date: "2026-12-10" })], new Set()), [{ contactId: 10, quoteId: 1 }]);
});

test("quoteJoins: a future-dated quote waits until its date", () => {
  assert.deepEqual(quoteJoins(ON, TODAY, [q({ date: "2026-12-20" })], new Set()), []);
});

test("quoteJoins: only open quotes still inside their valid-until date join", () => {
  for (const status of ["draft", "issuing", "accepted", "declined", "converting", "converted", "merging", "merged", "void"]) {
    assert.deepEqual(quoteJoins(ON, TODAY, [q({ status })], new Set()), [], status);
  }
  assert.deepEqual(quoteJoins(ON, TODAY, [q({ validUntil: "2026-12-15" })], new Set()), []);
  assert.deepEqual(quoteJoins(ON, TODAY, [q({ validUntil: TODAY })], new Set()), [{ contactId: 10, quoteId: 1 }]);
  assert.deepEqual(quoteJoins(ON, TODAY, [q({ validUntil: null })], new Set()), [{ contactId: 10, quoteId: 1 }]);
});

test("quoteJoins: two open quotes for one customer → one join, the oldest", () => {
  const quotes = [q({ id: 7, date: "2026-12-14" }), q({ id: 5, date: "2026-12-11" }), q({ id: 6, date: "2026-12-11" }), q({ id: 8, contactId: 11, date: "2026-12-15" })];
  assert.deepEqual(quoteJoins(ON, TODAY, quotes, new Set()), [{ contactId: 10, quoteId: 5 }, { contactId: 11, quoteId: 8 }]);
});

test("quoteJoins: a customer already in an active follow-up of this sequence isn't added again", () => {
  assert.deepEqual(quoteJoins(ON, TODAY, [q({}), q({ id: 2, contactId: 11 })], new Set([10])), [{ contactId: 11, quoteId: 2 }]);
});

test("quoteJoins: a quote that already had its follow-up is passed over for the customer's next open quote", () => {
  const quotes = [q({ id: 5, date: "2026-12-11" }), q({ id: 7, date: "2026-12-14" })];
  assert.deepEqual(quoteJoins(ON, TODAY, quotes, new Set(), new Set([5])), [{ contactId: 10, quoteId: 7 }]);
  assert.deepEqual(quoteJoins(ON, TODAY, quotes, new Set(), new Set([5, 7])), []);
});

test("quoteStillOpen: open and not past its valid-until date", () => {
  assert.equal(quoteStillOpen(q({}), TODAY), true);
  assert.equal(quoteStillOpen(q({ validUntil: null }), TODAY), true);
  assert.equal(quoteStillOpen(q({ validUntil: TODAY }), TODAY), true);
  assert.equal(quoteStillOpen(q({ validUntil: "2026-12-15" }), TODAY), false);
  for (const status of ["accepted", "declined", "converting", "converted", "merging", "merged", "void", "draft"]) {
    assert.equal(quoteStillOpen(q({ status }), TODAY), false, status);
  }
  assert.equal(quoteStillOpen(undefined, TODAY), false);
});

test("withQuoteNumber fills {quote_number}, and only that", () => {
  assert.equal(withQuoteNumber("Hi {first_name}, did quote {quote_number} arrive? {quote_number}", "QT-0042"), "Hi {first_name}, did quote QT-0042 arrive? QT-0042");
  assert.equal(withQuoteNumber("No field here", "QT-0042"), "No field here");
});

test("quoteFieldMisused: {quote_number} needs the quote-sent trigger", () => {
  const steps = [{ channel: "sms" as const, delayDays: 3, subject: null, body: "Hi {first_name}, any questions on {quote_number}?" }];
  assert.equal(quoteFieldMisused("quote_sent", steps), null);
  assert.match(quoteFieldMisused("new_lead", steps) ?? "", /quote_number/);
  assert.match(quoteFieldMisused("first_purchase", [{ channel: "email", delayDays: 0, subject: "About {quote_number}", body: "Hello there" }]) ?? "", /quote_number/);
  assert.equal(quoteFieldMisused("new_lead", [{ channel: "sms", delayDays: 0, subject: null, body: "Hi {first_name}" }]), null);
});

test("the quote follow-up template is valid and uses the quote trigger", () => {
  const t = SEQUENCE_TEMPLATES.find((x) => x.trigger === "quote_sent");
  assert.ok(t);
  assert.equal(validateSteps(t.steps), null);
  assert.equal(quoteFieldMisused(t.trigger, t.steps), null);
});

test("quoteSchedule: steps count from the quote's date", () => {
  assert.deepEqual(quoteSchedule("2026-12-01", "2026-12-01", [{ delayDays: 3 }, { delayDays: 7 }]), { nextStep: 0, nextDue: "2026-12-04" });
  assert.deepEqual(quoteSchedule("2026-12-01", "2026-12-04", [{ delayDays: 3 }, { delayDays: 7 }]), { nextStep: 0, nextDue: "2026-12-04" });
});

test("quoteSchedule: steps already past when the quote joins are skipped, not sent late", () => {
  assert.deepEqual(quoteSchedule("2026-12-02", "2026-12-06", [{ delayDays: 3 }, { delayDays: 7 }]), { nextStep: 1, nextDue: "2026-12-09" });
  assert.equal(quoteSchedule("2026-12-02", "2026-12-10", [{ delayDays: 3 }, { delayDays: 7 }]), null);
  assert.equal(quoteSchedule("2026-12-02", "2026-12-10", []), null);
});

test("two quotes, A on Dec 1 and B on Dec 2: B follows on once A's stream ends, on B's own clock", () => {
  const steps = [{ delayDays: 3 }, { delayDays: 7 }];
  const on = "2026-11-30T09:00:00.000Z";
  const A = q({ id: 1, date: "2026-12-01" });
  const B = q({ id: 2, date: "2026-12-02" });
  // Dec 1: A joins, first step on Dec 4.
  assert.deepEqual(quoteJoins(on, "2026-12-01", [A], new Set()), [{ contactId: 10, quoteId: 1 }]);
  assert.deepEqual(quoteSchedule(A.date, "2026-12-01", steps), { nextStep: 0, nextDue: "2026-12-04" });
  // Dec 2–8: A's stream is active, B waits.
  assert.deepEqual(quoteJoins(on, "2026-12-08", [A, B], new Set([10]), new Set([1])), []);
  // Dec 9: A's stream finished on Dec 8. B joins; its day-3 step (Dec 5) is skipped and day 7 (Dec 9) goes that day.
  assert.deepEqual(quoteJoins(on, "2026-12-09", [A, B], new Set(), new Set([1])), [{ contactId: 10, quoteId: 2 }]);
  assert.deepEqual(quoteSchedule(B.date, "2026-12-09", steps), { nextStep: 1, nextDue: "2026-12-09" });
});

test("followedUpRecently: within NUDGE_DAYS (6) Nairobi days of the last follow-up", () => {
  assert.equal(followedUpRecently(null, TODAY), false);
  assert.equal(followedUpRecently(TODAY, TODAY), true);
  assert.equal(followedUpRecently("2026-12-15", TODAY), true); // a manual text yesterday
  assert.equal(followedUpRecently("2026-12-11", TODAY), true); // 5 days ago
  assert.equal(followedUpRecently("2026-12-10", TODAY), false); // 6 days ago
});

test("quoteEnrolmentsToStop: active follow-ups whose quote is no longer open, for this customer", () => {
  const open = [q({ id: 1 }), q({ id: 2, contactId: 11, validUntil: "2026-12-15" }), q({ id: 3, contactId: 99 })];
  const had = [
    { id: 10, contactId: 10, quoteId: 1, status: "active" }, // still open: keeps going
    { id: 11, contactId: 11, quoteId: 2, status: "active" }, // expired yesterday
    { id: 12, contactId: 12, quoteId: 4, status: "active" }, // accepted (no longer in the open list)
    { id: 13, contactId: 13, quoteId: 3, status: "active" }, // the quote moved to another customer
    { id: 14, contactId: 14, quoteId: null, status: "active" }, // no quote at all
    { id: 15, contactId: 15, quoteId: 5, status: "done" }, // already finished: left alone
  ];
  assert.deepEqual(quoteEnrolmentsToStop(had, open, TODAY), [11, 12, 13, 14]);
});

test("A on Dec 1 accepted Dec 5, B on Dec 5: B joins on Dec 6 and its day-3 step (Dec 8) is sent", () => {
  const steps = [{ delayDays: 3 }, { delayDays: 7 }];
  const on = "2026-11-30T09:00:00.000Z";
  const B = q({ id: 2, date: "2026-12-05" });
  // Dec 6: A's follow-up is still active (its day-7 step is due Dec 8) but A was accepted, so only B is open.
  const had = [{ id: 1, contactId: 10, quoteId: 1, status: "active" }];
  const stop = quoteEnrolmentsToStop(had, [B], "2026-12-06");
  assert.deepEqual(stop, [1]);
  const active = new Set(had.filter((e) => e.status === "active" && !stop.includes(e.id)).map((e) => e.contactId));
  assert.deepEqual(quoteJoins(on, "2026-12-06", [B], active, new Set([1])), [{ contactId: 10, quoteId: 2 }]);
  assert.deepEqual(quoteSchedule(B.date, "2026-12-06", steps), { nextStep: 0, nextDue: "2026-12-08" });
});

test("smsStepParts: a sequence SMS is counted with its opt-out link, merge fields at their longest", () => {
  const v = { business: "Duka", promoCode: null, link: "zenobooks.co.ke/s/zzzzz.AAAAAAAA" };
  // 42 characters of "\nOpt out: <link>" ride along with every text.
  assert.equal(smsStepParts("x".repeat(118), v), 1);
  assert.equal(smsStepParts("x".repeat(119), v), 2);
  // {first_name} counts as a long name, {quote_number} as a long number.
  assert.equal(smsStepParts("Hi {first_name}, any news on {quote_number}?", v), 1);
  assert.ok(smsStepParts("{business} " + "x".repeat(100), { ...v, business: "B".repeat(60) }) === 2);
});

test("validateSteps: an SMS step must fit 3 SMS with its opt-out link", () => {
  const v = { business: "Duka", promoCode: null, link: "zenobooks.co.ke/s/zzzzz.AAAAAAAA" };
  const step = (n: number) => [{ channel: "sms" as const, delayDays: 0, subject: null, body: "x".repeat(n) }];
  // 3 parts is 459 GSM characters, less the 42 of the opt-out line.
  assert.equal(validateSteps(step(417), v), null);
  assert.match(validateSteps(step(418), v) ?? "", /opt-out link.*4 SMS.*3/);
});
