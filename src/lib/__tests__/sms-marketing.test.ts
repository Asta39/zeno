import { test } from "node:test";
import assert from "node:assert/strict";
import { isGsm7, smsParts, worstCase, withOptOut, costLine, OPT_OUT_PLACEHOLDER } from "../sms-marketing";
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
