import { test } from "node:test";
import assert from "node:assert/strict";
import { isGsm7, smsParts, worstCase, withOptOut, costLine, textable, OPT_OUT_PLACEHOLDER, campaignStatusAfterBatch, renderForRecipient, sendStatus, openQuoteContacts, sampleOptOutLink } from "../sms-marketing";
import { signShortOptOut, verifyShortOptOut } from "../unsubscribe-token";

test("smsParts: GSM-7 is 160 in one part, 153 per part after that", () => {
  assert.equal(smsParts(""), 0);
  assert.equal(smsParts("a"), 1);
  assert.equal(smsParts("a".repeat(160)), 1);
  assert.equal(smsParts("a".repeat(161)), 2);
  assert.equal(smsParts("a".repeat(306)), 2);
  assert.equal(smsParts("a".repeat(307)), 3);
});

test("smsParts: GSM extension characters take two septets", () => {
  assert.ok(isGsm7("Price: 100€ [incl. VAT] {ok} ~ | ^ \\"));
  assert.equal(smsParts("a".repeat(158) + "€"), 1); // 160 septets
  assert.equal(smsParts("a".repeat(159) + "€"), 2); // 161 septets
  // An escape pair is never split across parts: 152 + "€" can't fit in 153.
  assert.equal(smsParts("a".repeat(152) + "€" + "a".repeat(152)), 3);
  assert.equal(smsParts("a".repeat(151) + "€" + "a".repeat(153)), 2);
});

test("smsParts: emoji and non-GSM text count as UCS-2 (70 / 67)", () => {
  const seventy = "😀" + "a".repeat(68);
  assert.equal(seventy.length, 70);
  assert.equal(isGsm7(seventy), false);
  assert.equal(smsParts(seventy), 1);
  assert.equal(smsParts(seventy + "a"), 2);
  assert.equal(smsParts("“" + "a".repeat(133)), 2); // 134 = 67 × 2
  assert.equal(smsParts("“" + "a".repeat(134)), 3);
  // A surrogate pair is never split across parts.
  assert.equal(smsParts("a".repeat(66) + "😀" + "a".repeat(66)), 3);
});

test("isGsm7: the real GSM 03.38 alphabet", () => {
  assert.equal(isGsm7("“hi”"), false);
  assert.equal(isGsm7("it’s"), false);
  assert.equal(isGsm7("Hi Wanjiku, KSh 1,500 off! @ £ $ ¥ è é ù ì ò Ç Ø ø Å å Δ _ Φ Γ Λ Ω Π Ψ Σ Θ Ξ Æ æ ß É ¡ Ä Ö Ñ Ü § ¿ ä ö ñ ü à ¤\n\r"), true);
  assert.equal(isGsm7("ç"), false);
  assert.equal(isGsm7("\t"), false);
  assert.equal(isGsm7(""), true);
});

test("worstCase fills merge fields at their longest likely length", () => {
  assert.equal(worstCase("Hi {first_name}", { business: "Luna", promoCode: null }).length, 14);
  assert.equal(worstCase("{business} {promo_code}", { business: "Luna Graphics", promoCode: "XMAS10" }), "Luna Graphics XMAS10");
  assert.ok(worstCase("{name}", { business: "", promoCode: null }).length >= 11);
});

test("withOptOut appends the opt-out line", () => {
  assert.equal(withOptOut("Hello", "zenobooks.co.ke/s/9ix.Ab3dE9xQ"), "Hello\nOpt out: zenobooks.co.ke/s/9ix.Ab3dE9xQ");
  assert.equal(withOptOut("x", OPT_OUT_PLACEHOLDER).length, 1 + "\nOpt out: ".length + OPT_OUT_PLACEHOLDER.length);
  assert.ok(isGsm7(OPT_OUT_PLACEHOLDER));
});

test("costLine: people × parts, and KSh only with a price", () => {
  assert.deepEqual(costLine(412, 2, 80), { sms: 824, cents: 65920 });
  assert.deepEqual(costLine(412, 2, null), { sms: 824, cents: null });
  assert.deepEqual(costLine(0, 1, 80), { sms: 0, cents: 0 });
});

test("short opt-out codes round-trip and reject tampering", () => {
  const code = signShortOptOut(12345, "s");
  assert.match(code, /^9ix\.[A-Za-z0-9_-]{8}$/);
  assert.equal(verifyShortOptOut(code, "s"), 12345);
  assert.equal(verifyShortOptOut(code, "other"), null);
  const sig = code.split(".")[1];
  const flipped = (sig[0] === "A" ? "B" : "A") + sig.slice(1);
  assert.equal(verifyShortOptOut(`9ix.${flipped}`, "s"), null);
  assert.equal(verifyShortOptOut(`9iy.${sig}`, "s"), null);
  assert.equal(verifyShortOptOut(`09ix.${sig}`, "s"), null);
  assert.equal(verifyShortOptOut("abc", "s"), null);
  assert.equal(verifyShortOptOut("", "s"), null);
  assert.equal(verifyShortOptOut(signShortOptOut(1, "s"), "s"), 1);
});

const row = (id: number, phone: string | null, consent = "granted", name = `C${id}`) => ({ id, name, phone, consent });

test("textable: Kenyan mobiles are normalised, whatever the spacing or prefix", () => {
  const r = textable([row(1, "0712 345 678"), row(2, "+254 112 345678"), row(3, "712345678")]);
  assert.deepEqual(r.recipients, [
    { contactId: 1, name: "C1", phone: "254712345678" },
    { contactId: 2, name: "C2", phone: "254112345678" },
  ]);
  assert.equal(r.duplicatePhone, 1); // contact 3 has contact 1's number
  assert.equal(r.optedOut, 0);
  assert.equal(r.noPhone, 0);
});

test("textable: landlines, blanks and junk count as no phone", () => {
  const r = textable([row(1, "020 1234567"), row(2, null), row(3, ""), row(4, "   "), row(5, "07123")]);
  assert.deepEqual(r.recipients, []);
  assert.equal(r.noPhone, 5);
  assert.equal(r.optedOut, 0);
});

test("textable: only opted_out is skipped; unknown and granted are both texted", () => {
  const r = textable([row(1, "0711000001", "opted_out"), row(2, "0711000002", "unknown"), row(3, "0711000003", "granted")]);
  assert.deepEqual(r.recipients.map((x) => x.contactId), [2, 3]);
  assert.equal(r.optedOut, 1);
  assert.equal(r.noPhone, 0);
});

test("textable: an opted-out contact with no phone counts as opted out, not no phone", () => {
  const r = textable([row(1, null, "opted_out")]);
  assert.equal(r.optedOut, 1);
  assert.equal(r.noPhone, 0);
});

test("textable: two contacts sharing a phone get one text, the lowest id wins", () => {
  const r = textable([row(9, "+254711000001", "granted", "Later"), row(4, "0711 000 001", "unknown", "Earlier")]);
  assert.deepEqual(r.recipients, [{ contactId: 4, name: "Earlier", phone: "254711000001" }]);
  assert.equal(r.duplicatePhone, 1);
  assert.equal(r.optedOut, 0);
  assert.equal(r.noPhone, 0);
});

test("textable: a number an opted-out contact holds is never texted, through any contact", () => {
  const r = textable([row(1, "0711 000 001", "opted_out"), row(2, "+254711000001", "unknown")]);
  assert.deepEqual(r.recipients, []);
  assert.equal(r.optedOut, 2);
  assert.equal(r.noPhone, 0);
  assert.equal(r.duplicatePhone, 0);
  // Order doesn't matter: the opted-out contact having the higher id still blocks the number.
  const s = textable([row(1, "0711000001", "granted"), row(2, "0711000001", "opted_out"), row(3, "0711000002", "unknown")]);
  assert.deepEqual(s.recipients.map((x) => x.contactId), [3]);
  assert.equal(s.optedOut, 2);
});

const counts = (c: Partial<Record<"pending" | "sending" | "sent" | "failed" | "unknown", number>>) =>
  ({ pending: 0, sending: 0, sent: 0, failed: 0, unknown: 0, ...c });

test("campaignStatusAfterBatch: rows still pending or being sent keep it sending", () => {
  assert.equal(campaignStatusAfterBatch(counts({ pending: 5, sent: 20 })), "sending");
  assert.equal(campaignStatusAfterBatch(counts({ sending: 3, sent: 20 })), "sending");
  assert.equal(campaignStatusAfterBatch(counts({ pending: 1, failed: 4 })), "sending");
});

test("campaignStatusAfterBatch: nothing left with some sent is sent", () => {
  assert.equal(campaignStatusAfterBatch(counts({ sent: 3, failed: 1 })), "sent");
});

test("campaignStatusAfterBatch: nothing sent, only failures and unknowns, is failed", () => {
  assert.equal(campaignStatusAfterBatch(counts({ failed: 2, unknown: 1 })), "failed");
  assert.equal(campaignStatusAfterBatch(counts({ failed: 2 })), "failed");
});

test("campaignStatusAfterBatch: unknown rows may have been delivered, so they aren't a failure", () => {
  assert.equal(campaignStatusAfterBatch(counts({ unknown: 2 })), "sent");
});

test("textable: a blocked number from outside the audience still stops the text", () => {
  // The opted-out contact holding 0711000001 isn't among these rows (another group, archived, a supplier…).
  const blocked = new Set(["254711000001"]);
  const r = textable([row(5, "+254 711 000 001", "granted"), row(6, "0711000002", "unknown")], blocked);
  assert.deepEqual(r.recipients.map((x) => x.contactId), [6]);
  assert.equal(r.optedOut, 1);
  assert.equal(r.noPhone, 0);
  assert.equal(r.duplicatePhone, 0);
  // Without the set, the same rows are both texted.
  assert.equal(textable([row(5, "+254 711 000 001", "granted"), row(6, "0711000002", "unknown")]).recipients.length, 2);
});

const LINK = "zenobooks.co.ke/s/9ix.Ab3dE9xQ";
const rv = (name: string, template = "Hi {first_name}, 10% off at {business} this week.") =>
  renderForRecipient(template, { name, business: "Luna Graphics", promoCode: null, link: LINK });

test("renderForRecipient: an ordinary name is merged in, with the opt-out line", () => {
  assert.deepEqual(rv("Jane Wanjiru"), { text: `Hi Jane, 10% off at Luna Graphics this week.\nOpt out: ${LINK}` });
});

test("renderForRecipient: a curly apostrophe (O’Brien) would make the text UCS-2, so the name becomes 'there'", () => {
  const r = rv("Sean O’Brien");
  assert.ok("text" in r);
  assert.ok(r.text.startsWith("Hi Sean,"), "first name alone is GSM, so it stays");
  const r2 = rv("O’Brien Kamau");
  assert.ok("text" in r2);
  assert.ok(r2.text.startsWith("Hi there,"));
  assert.equal(isGsm7(r2.text), true);
});

test("renderForRecipient: Zoë isn't GSM-7, so the name becomes 'there'", () => {
  const r = rv("Zoë Akinyi");
  assert.ok("text" in r);
  assert.ok(r.text.startsWith("Hi there,"));
  assert.equal(isGsm7(r.text), true);
});

test("renderForRecipient: a template that is already UCS-2 keeps a non-GSM name", () => {
  const r = rv("Zoë Akinyi", "Hi {first_name} 😀 see you soon");
  assert.ok("text" in r);
  assert.ok(r.text.startsWith("Hi Zoë"));
});

test("renderForRecipient: a long company name that pushes past 3 parts falls back to 'there'", () => {
  const template = "Dear {name}, " + "x".repeat(380);
  const long = "Kariuki and Sons Hardware and General Supplies Limited of Nairobi";
  assert.ok(smsParts(withOptOut(template.replace("{name}", long), LINK)) > 3);
  const r = rv(long, template);
  assert.ok("text" in r);
  assert.ok(r.text.startsWith("Dear there,"));
  assert.ok(smsParts(r.text) <= 3);
});

test("renderForRecipient: still over 3 parts even with 'there' is an error, not a send", () => {
  assert.deepEqual(rv("Jane", "Hi {first_name} " + "x".repeat(500)), { error: "Message too long for this contact" });
});

test("sendStatus: a timed-out send is 'unknown' (it may have been delivered), never 'failed'", () => {
  assert.equal(sendStatus({ ok: true, providerRef: "m1" }), "sent");
  assert.equal(sendStatus({ ok: false, error: "Advanta error (500)" }), "failed");
  assert.equal(sendStatus({ ok: false, error: "The operation was aborted due to timeout", uncertain: true }), "unknown");
});

test("openQuoteContacts: customers with a quote in Quote sent, minus anyone followed up about one in the last 6 days", () => {
  const today = "2026-12-16";
  const oq = (id: number, contactId: number, validUntil: string | null = "2027-01-10") => ({ id, contactId, date: "2026-12-01", status: "open", validUntil });
  const quotes = [
    oq(1, 10), oq(2, 10), // 10: quote 1 was followed up 2 days ago → left out
    oq(3, 11), // 11: followed up 6 days ago → back in
    oq(4, 12, "2026-12-15"), // 12: only an expired quote → not in Quote sent
    oq(5, 13), // 13: no follow-up on this open quote
  ];
  const last = new Map([[1, "2026-12-14"], [3, "2026-12-10"]]);
  assert.deepEqual(openQuoteContacts(quotes, last, today).sort(), [11, 13]);
  assert.deepEqual(openQuoteContacts(quotes, new Map(), today).sort(), [10, 11, 13]);
});

test("sampleOptOutLink: as long as a real link on that host", () => {
  assert.equal(sampleOptOutLink("zenobooks.co.ke"), OPT_OUT_PLACEHOLDER);
  // A 5-character contact id and an 8-character signature, like a real code.
  assert.equal(sampleOptOutLink("app.example.com").length, `app.example.com/s/${signShortOptOut(36 ** 5 - 1, "s")}`.length);
});
