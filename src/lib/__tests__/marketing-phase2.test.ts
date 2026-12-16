import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseCsv, mapColumns, parseMetricsCsv, parseExportDate, guessFormat, normalizePostUrl, matchImport,
  checkCaption, countHashtags, engagementRate, monthGrid, shiftMonth, followerGrowth, canMoveTo, needsApprovalFirst, whatWorks, timeOfDay,
  type AnalysedPost,
} from "../social";
import { validateDestination, redirectTarget, isBot, deviceOf, referrerHost, cleanKePhone, cleanCustomCode, slugify, randomCode, attributeLead } from "../leads";
import { applyMerge, firstName, unfilledFields, textToHtml, renderEmail, abSplit, abVerdict, normCdf, cleanDomain, emailResults, addDays } from "../email-marketing";
import { signUnsubscribe, verifyUnsubscribe } from "../unsubscribe-token";
import { whoJoins, dueDate, shouldLeave, canReceive, validateSteps, SEQUENCE_TEMPLATES } from "../sequences";
import { channelReport } from "../channels";
import { marketingSnapshot, netFollowerGrowth, type MarketingData, type MkPost } from "../marketing-data";

// ── Social ──────────────────────────────────────────────────────────────────

test("parseCsv handles quotes, escaped quotes and newlines inside fields", () => {
  const rows = parseCsv('a,b,c\r\n"x, y","say ""hi""","line1\nline2"\n\n1,2,3');
  assert.deepEqual(rows, [["a", "b", "c"], ["x, y", 'say "hi"', "line1\nline2"], ["1", "2", "3"]]);
});

test("mapColumns reads Meta and TikTok header spellings", () => {
  const cols = mapColumns(["Permalink", "Publish time", "Description", "Post type", "Reach", "Likes", "Comments", "Shares", "Saves"]);
  assert.equal(cols.url, 0);
  assert.equal(cols.postedAt, 1);
  assert.equal(cols.title, 2);
  assert.equal(cols.format, 3);
  assert.equal(cols.reach, 4);
  assert.equal(cols.saves, 8);
  const tt = mapColumns(["Video link", "Create time", "Video title", "Total views", "Total likes", "Total comments", "Total shares"]);
  assert.equal(tt.views, 3);
  assert.equal(tt.likes, 4);
});

test("Facebook's combined reactions+comments+shares column isn't counted as likes", () => {
  assert.equal(mapColumns(["Reactions, comments and shares", "Comments"]).likes, undefined);
});

test("parseMetricsCsv skips a title line, parses numbers with commas and US dates", () => {
  const csv = 'Instagram posts export\nPermalink,Publish time,Post type,Reach,Likes\nhttps://www.instagram.com/p/abc/,11/03/2026 18:05,IG reel,"1,204",88\nhttps://www.instagram.com/p/def/,11/04/2026 09:00,IG image,-,-';
  const out = parseMetricsCsv(csv);
  assert.equal(out.rows.length, 1); // the second row has no numbers
  assert.equal(out.rows[0].postedAt, "2026-11-03T18:05");
  assert.equal(out.rows[0].format, "reel");
  assert.equal(out.rows[0].metrics.reach, 1204);
  assert.ok(out.missing.includes("saves"));
  assert.throws(() => parseMetricsCsv("Name,Age\nA,3"), /result columns/);
});

test("parseExportDate and guessFormat", () => {
  assert.equal(parseExportDate("2026-11-03 8:05"), "2026-11-03T08:05");
  assert.equal(parseExportDate("2026-11-03"), "2026-11-03T00:00");
  assert.equal(parseExportDate("yesterday"), null);
  assert.equal(guessFormat("Carousel album"), "carousel");
  assert.equal(guessFormat("Status update"), "text");
  assert.equal(guessFormat(""), null);
});

test("matchImport matches by link first, then same account and minute, never twice", () => {
  const posts = [
    { id: 1, postUrl: "https://instagram.com/p/abc", accountId: 5, postedAt: "2026-11-03T18:05" },
    { id: 2, postUrl: null, accountId: 5, postedAt: "2026-11-04T09:00" },
  ];
  const rows = [
    { url: "https://www.instagram.com/p/abc/?igsh=xyz", postedAt: null, title: "", format: null, metrics: {} },
    { url: null, postedAt: "2026-11-04T09:00", title: "", format: null, metrics: {} },
    { url: null, postedAt: "2026-11-04T09:00", title: "", format: null, metrics: {} },
  ];
  const { matched, unmatched } = matchImport(rows, posts, 5);
  assert.deepEqual(matched.map((m) => m.postId), [1, 2]);
  assert.equal(unmatched.length, 1);
  assert.equal(normalizePostUrl("https://m.facebook.com/x/posts/1/"), "facebook.com/x/posts/1");
});

test("checkCaption flags platform limits", () => {
  assert.equal(countHashtags("#one #two not#three #four"), 3);
  const ig = checkCaption("Hi #a #b #c #d #e #f", "instagram");
  assert.equal(ig.hashtags, 6);
  assert.equal(ig.problems.length, 1);
  assert.equal(checkCaption("x".repeat(281), "x").problems.length, 1);
  assert.equal(checkCaption("x".repeat(281), "facebook").problems.length, 0);
});

test("engagementRate uses reach, then views, then impressions", () => {
  assert.equal(engagementRate({ reach: 200, likes: 10, comments: 5, shares: 3, saves: 2 } as never), 0.1);
  assert.equal(engagementRate({ views: 100, likes: 5 } as never), 0.05);
  assert.equal(engagementRate({ likes: 5 } as never), null);
});

test("approvals: only approvers move posts to approved or scheduled", () => {
  assert.equal(canMoveTo("approved", false), false);
  assert.equal(canMoveTo("scheduled", false), false);
  assert.equal(canMoveTo("in_review", false), true);
  assert.equal(canMoveTo("approved", true), true);
  assert.equal(needsApprovalFirst("drafting", "posted", false), true);
  assert.equal(needsApprovalFirst("approved", "posted", false), false);
});

test("monthGrid gives Monday-first weeks covering the month", () => {
  const g = monthGrid("2026-12");
  assert.equal(g[0][0], "2026-11-30"); // 1 Dec 2026 is a Tuesday
  assert.ok(g.every((w) => w.length === 7));
  assert.equal(g.at(-1)!.includes("2026-12-31"), true);
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
});

test("followerGrowth starts from the last count before the period", () => {
  const counts = [{ date: "2026-10-28", followers: 1000 }, { date: "2026-11-15", followers: 1100 }, { date: "2026-11-30", followers: 1150 }];
  assert.deepEqual(followerGrowth(counts, "2026-11-01", "2026-11-30"), { start: 1000, end: 1150, change: 150, rate: 0.15 });
});

test("whatWorks compares settled organic posts with 3+ per group", () => {
  const mk = (postedAt: string, format: string, reach: number, likes: number, paid = false): AnalysedPost =>
    ({ platform: "instagram", postedAt, format, paid, reach, likes, impressions: null, views: null, comments: 0, shares: 0, saves: 0 } as AnalysedPost);
  const posts = [
    mk("2026-11-02T08:00", "reel", 100, 10), mk("2026-11-09T08:00", "reel", 100, 12), mk("2026-11-16T08:00", "reel", 100, 11),
    mk("2026-11-03T19:00", "carousel", 100, 4), mk("2026-11-10T19:00", "carousel", 100, 5), mk("2026-11-17T19:00", "carousel", 100, 3),
    mk("2026-11-20T08:00", "reel", 100, 90, true), // paid: left out
    mk("2026-12-12T08:00", "reel", 100, 90), // too recent: left out
  ];
  const [w] = whatWorks(posts, "2026-12-15");
  assert.equal(w.posts, 6);
  assert.equal(w.format?.label, "Reel / short video");
  assert.equal(w.format?.rate, 0.11);
  assert.equal(w.time?.label, "Morning (5–11)");
  assert.equal(w.day?.label, "Monday"); // 2, 9, 16 Nov are Mondays; 3, 10, 17 Tuesdays
  assert.ok(w.day!.vsRest! > 1);
});

test("timeOfDay buckets", () => {
  assert.equal(timeOfDay("05:00"), "Morning (5–11)");
  assert.equal(timeOfDay("14:59"), "Midday (11–3)");
  assert.equal(timeOfDay("19:30"), "Evening (3–8)");
  assert.equal(timeOfDay("02:00"), "Night (8–5)");
});

// ── Leads ───────────────────────────────────────────────────────────────────

test("validateDestination allows web addresses and this org's own pages only", () => {
  assert.equal(validateDestination("https://wa.me/254712345678", "luna"), "https://wa.me/254712345678");
  assert.equal(validateDestination("/p/luna/f/quote", "luna"), "/p/luna/f/quote");
  assert.throws(() => validateDestination("/p/other/f/quote", "luna"));
  assert.throws(() => validateDestination("javascript:alert(1)", "luna"));
  assert.throws(() => validateDestination("lunagraphics", "luna"));
  // A full link to our own page (what "Copy link" gives) is stored as a path, so clicks carry ref=.
  assert.equal(validateDestination("https://zenobooks.co.ke/p/luna/f/quote?ref=old", "luna", ["zenobooks.co.ke"]), "/p/luna/f/quote");
  assert.equal(validateDestination("http://localhost:3000/p/luna/join/", "luna", ["localhost"]), "/p/luna/join");
  // Another org's page on our host stays a plain external address, never a path to it.
  assert.equal(validateDestination("https://zenobooks.co.ke/p/other/join", "luna", ["zenobooks.co.ke"]), "https://zenobooks.co.ke/p/other/join");
});

test("redirectTarget adds ref to own pages and UTMs to other sites without overriding", () => {
  const own = redirectTarget({ code: "abc1234", destination: "/p/luna/join", source: "Instagram", medium: "bio" }, "https://app.zeno.test");
  assert.equal(own, "https://app.zeno.test/p/luna/join?ref=abc1234");
  const ext = redirectTarget({ code: "x", destination: "https://shop.example.com/?utm_source=keep", source: "Instagram", medium: "bio", campaignName: "Xmas Sale" }, "https://app");
  const u = new URL(ext);
  assert.equal(u.searchParams.get("utm_source"), "keep");
  assert.equal(u.searchParams.get("utm_medium"), "bio");
  assert.equal(u.searchParams.get("utm_campaign"), "xmas-sale");
});

test("isBot, deviceOf, referrerHost", () => {
  assert.equal(isBot("WhatsApp/2.23.20 A"), true);
  assert.equal(isBot("facebookexternalhit/1.1"), true);
  assert.equal(isBot(null), true);
  assert.equal(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148 Instagram 300.0"), false);
  assert.equal(deviceOf("Mozilla/5.0 (Linux; Android 14) Mobile"), "mobile");
  assert.equal(referrerHost("https://l.instagram.com/?u=x"), "instagram.com");
  assert.equal(referrerHost("not a url"), null);
});

test("cleanKePhone accepts common Kenyan shapes", () => {
  assert.equal(cleanKePhone("0712 345 678"), "254712345678");
  assert.equal(cleanKePhone("+254 712-345-678"), "254712345678");
  assert.equal(cleanKePhone("110345678"), "254110345678");
  assert.equal(cleanKePhone("0201234567"), null); // landline
  assert.equal(cleanKePhone("12345"), null);
});

test("codes and slugs", () => {
  assert.equal(cleanCustomCode(" Xmas Poster! "), "xmasposter");
  assert.equal(cleanCustomCode("ab"), null);
  assert.equal(slugify("Get a Quote!"), "get-a-quote");
  assert.equal(slugify("!!!"), "form");
  assert.match(randomCode(), /^[a-hj-km-np-z2-9]{7}$/);
});

test("attributeLead: what the person said wins, the link fills gaps, campaign from link first", () => {
  const link = { code: "abc", label: "Bio", source: "Instagram", marketingCampaignId: 7 };
  const a = attributeLead({ formTitle: "Quote", answer: "my friend told me", link, utmSource: null, formCampaignId: 3 });
  assert.equal(a.source, "Other");
  assert.equal(a.campaignId, 7);
  const b = attributeLead({ formTitle: "Quote", answer: "", link, utmSource: null, formCampaignId: 3 });
  assert.equal(b.source, "Instagram");
  const c = attributeLead({ formTitle: "Quote", answer: null, link: null, utmSource: "fb", formCampaignId: 3 });
  assert.equal(c.source, "Facebook");
  assert.equal(c.campaignId, 3);
  assert.equal(attributeLead({ formTitle: "Q", answer: null, link: null, utmSource: null, formCampaignId: null }).source, "Website");
});

// ── Email ───────────────────────────────────────────────────────────────────

test("merge fields fill in, with a friendly fallback for business names", () => {
  const v = { name: "Wanjiku Kamau", business: "Luna", promoCode: "XMAS10" };
  assert.equal(applyMerge("Hi {first_name}, {name}. {business} code {promo_code} {unknown}", v), "Hi Wanjiku, Wanjiku Kamau. Luna code XMAS10 {unknown}");
  assert.equal(firstName("The Print Shop Ltd"), "there");
  assert.equal(firstName("   "), "there");
  assert.deepEqual(unfilledFields("Use {promo_code}", { promoCode: null }), ["{promo_code}"]);
  assert.deepEqual(unfilledFields("Use {promo_code}", { promoCode: "X" }), []);
});

test("textToHtml escapes HTML, keeps paragraphs, bold and links", () => {
  const h = textToHtml("Hi <b>you</b>\n\n**Sale** at https://luna.co.ke/sale.\nBye");
  assert.ok(h.includes("&lt;b&gt;you&lt;/b&gt;"));
  assert.ok(h.includes("<strong>Sale</strong>"));
  assert.ok(h.includes('<a href="https://luna.co.ke/sale"'));
  assert.ok(h.includes("<br>Bye"));
  assert.equal((h.match(/<p /g) ?? []).length, 2);
});

test("renderEmail always carries the unsubscribe link", () => {
  const r = renderEmail({ body: "Hi {first_name}", merge: { name: "Ann", business: "Luna", promoCode: null }, businessName: "Luna", logoUrl: null, unsubscribeUrl: "https://z/u/t", footerAddress: "Nairobi" });
  assert.ok(r.html.includes('href="https://z/u/t"'));
  assert.ok(r.text.includes("Unsubscribe: https://z/u/t"));
  assert.ok(r.text.startsWith("Hi Ann"));
});

test("unsubscribe tokens verify, and tampering fails", () => {
  const t = signUnsubscribe(12, 345, "secret");
  assert.deepEqual(verifyUnsubscribe(t, "secret"), { orgId: 12, contactId: 345 });
  assert.equal(verifyUnsubscribe(t, "other"), null);
  assert.equal(verifyUnsubscribe(t.replace("12.345", "12.346"), "secret"), null);
  assert.equal(verifyUnsubscribe("garbage", "secret"), null);
});

test("abSplit is an even, repeatable split", () => {
  const items = Array.from({ length: 101 }, (_, i) => i);
  const a = abSplit(items, 42);
  assert.equal(a.filter((x) => x.variant === "A").length, 51);
  assert.deepEqual(a, abSplit(items, 42));
  assert.notDeepEqual(a.map((x) => x.item), abSplit(items, 43).map((x) => x.item));
  assert.deepEqual(new Set(a.map((x) => x.item)).size, 101);
});

test("abVerdict needs enough people and 95% confidence", () => {
  const s = (sent: number, buyers: number) => ({ sent, buyers, revenueCents: 0, unsubscribes: 0 });
  assert.equal(abVerdict(s(20, 5), s(20, 1)).winner, null);
  assert.equal(abVerdict(s(500, 50), s(500, 48)).winner, null);
  const v = abVerdict(s(500, 60), s(500, 25));
  assert.equal(v.winner, "A");
  assert.ok(v.confidence! > 0.99);
  assert.ok(Math.abs(normCdf(1.96) - 0.975) < 0.001);
});

test("cleanDomain", () => {
  assert.equal(cleanDomain("https://www.LunaGraphics.co.ke/about"), "lunagraphics.co.ke");
  assert.equal(cleanDomain("luna"), null);
  assert.equal(cleanDomain("bad_domain.com"), null);
});

test("emailResults counts buyers, sales, redemptions and unsubscribes in 14 days, per subject", () => {
  const r = emailResults({
    sentAt: "2026-11-01T09:00:00Z",
    promoCodeId: 9,
    sends: [{ contactId: 1, variant: "A", status: "sent" }, { contactId: 2, variant: "B", status: "sent" }, { contactId: 3, variant: "B", status: "failed" }, { contactId: 4, variant: "A", status: "sent" }],
    invoices: [
      { contactId: 1, date: "2026-11-03", netCents: 1000, promoCodeId: 9 },
      { contactId: 1, date: "2026-11-05", netCents: 500, promoCodeId: null },
      { contactId: 2, date: "2026-11-20", netCents: 9999, promoCodeId: 9 }, // after 14 days
      { contactId: 3, date: "2026-11-02", netCents: 700, promoCodeId: null }, // email failed
    ],
    optOuts: [{ contactId: 4, at: "2026-11-02T10:00:00Z" }, { contactId: 2, at: "2026-10-01T00:00:00Z" }],
  });
  assert.equal(r.to, "2026-11-15");
  assert.deepEqual(r.A, { sent: 2, buyers: 1, revenueCents: 1500, unsubscribes: 1, redemptions: 1 });
  assert.deepEqual(r.B, { sent: 1, buyers: 0, revenueCents: 0, unsubscribes: 0, redemptions: 0 });
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

// ── Follow-ups ──────────────────────────────────────────────────────────────

test("whoJoins only catches events after the sequence was turned on", () => {
  const people = [
    { id: 1, createdAt: "2026-12-01T10:00:00Z", firstInvoice: null, lastInvoice: null }, // lead before activation
    { id: 2, createdAt: "2026-12-10T10:00:00Z", firstInvoice: null, lastInvoice: null }, // new lead
    { id: 3, createdAt: "2026-12-10T10:00:00Z", firstInvoice: "2026-12-11", lastInvoice: "2026-12-11" }, // new, already bought
    { id: 4, createdAt: "2026-01-01T00:00:00Z", firstInvoice: "2026-02-01", lastInvoice: "2026-10-12" }, // hits 60 days on 12-11
    { id: 5, createdAt: "2026-01-01T00:00:00Z", firstInvoice: "2026-02-01", lastInvoice: "2026-08-01" }, // went quiet long before
  ];
  const on = "2026-12-05T08:00:00Z";
  assert.deepEqual(whoJoins("new_lead", on, "2026-12-15", people), [2]);
  assert.deepEqual(whoJoins("first_purchase", on, "2026-12-15", people), [3]);
  assert.deepEqual(whoJoins("lapsed_60", on, "2026-12-15", people), [4]);
  assert.deepEqual(whoJoins("lapsed_90", on, "2026-12-15", people), []);
});

test("steps fall due by day from joining; buying ends lead and win-back sequences", () => {
  assert.equal(dueDate("2026-12-10", { delayDays: 3 }), "2026-12-13");
  assert.equal(shouldLeave("new_lead", "2026-12-10", "2026-12-12"), true);
  assert.equal(shouldLeave("new_lead", "2026-12-10", "2026-12-01"), false);
  assert.equal(shouldLeave("first_purchase", "2026-12-10", "2026-12-12"), false);
});

test("canReceive: email needs granted consent, SMS only skips opt-outs", () => {
  assert.deepEqual(canReceive("email", { consent: "granted", email: "A@B.co", phone: null }), { ok: true, to: "a@b.co" });
  assert.equal(canReceive("email", { consent: "unknown", email: "a@b.co", phone: null }).ok, false);
  assert.equal(canReceive("sms", { consent: "unknown", email: null, phone: "+254712345678" }).ok, true);
  assert.equal(canReceive("sms", { consent: "opted_out", email: null, phone: "+254712345678" }).ok, false);
  assert.equal(canReceive("sms", { consent: "granted", email: null, phone: null }).ok, false);
});

test("validateSteps keeps messages in day order with what each channel needs", () => {
  assert.equal(validateSteps([]), "Add at least one message");
  assert.match(validateSteps([{ channel: "sms", delayDays: 3, subject: null, body: "Hello there" }, { channel: "sms", delayDays: 1, subject: null, body: "Hello again" }])!, /day order/);
  assert.match(validateSteps([{ channel: "email", delayDays: 0, subject: "", body: "Hello there" }])!, /subject/);
  assert.match(validateSteps([{ channel: "sms", delayDays: 0, subject: null, body: "x".repeat(500) }])!, /Keep it to 3/);
  for (const t of SEQUENCE_TEMPLATES) assert.equal(validateSteps(t.steps), null, t.key);
});

// ── Channels and snapshot ───────────────────────────────────────────────────

function data(extra: Partial<MarketingData>): MarketingData {
  return { contacts: [], invoices: [], firstInvoice: new Map(), spendByDay: [], spendDocs: [], sms: [], clicks: [], formSignups: [], posts: [], followers: [], sends: [], quotes: [], ...extra };
}
const post = (id: number, platform: string, postedAt: string, reach: number | null, likes: number | null): MkPost =>
  ({ id, platform, postedAt, format: "post", paid: false, reach, impressions: null, views: null, likes, comments: 0, shares: 0, saves: 0, linkClicks: null, leads: null });

test("channelReport lines up leads, customers, sales, spend, clicks and posts per source", () => {
  const contact = (id: number, createdAt: string, source: "Instagram" | "Referral" | null) =>
    ({ id, name: `C${id}`, phone: null, createdAt, source, campaignId: null, consent: "unknown", assignedMemberId: null, nextFollowUpAt: null, archived: false });
  const d = data({
    contacts: [contact(1, "2026-11-02", "Instagram"), contact(2, "2026-11-05", "Instagram"), contact(3, "2026-11-06", "Referral"), contact(4, "2026-11-07", null)],
    invoices: [{ id: 1, contactId: 1, date: "2026-11-10", netCents: 5000, campaignId: null, promoCodeId: null }, { id: 2, contactId: 3, date: "2026-11-12", netCents: 2000, campaignId: null, promoCodeId: null }],
    firstInvoice: new Map([[1, "2026-11-10"], [3, "2026-11-12"]]),
    spendDocs: [{ id: 1, type: "bill", number: "B1", date: "2026-11-03", netCents: 3000, campaignId: 8, contactName: null }],
    clicks: [{ date: "2026-11-04", linkId: 1, source: "Instagram", n: 40 }, { date: "2026-10-04", linkId: 1, source: "Instagram", n: 99 }],
    formSignups: [{ date: "2026-11-05", newContact: true, source: "Instagram" }],
    posts: [post(1, "instagram", "2026-11-01T10:00", 1000, 50), post(2, "instagram", "2026-11-08T10:00", null, null)],
    followers: [{ accountId: 1, platform: "instagram", date: "2026-10-30", followers: 500 }, { accountId: 1, platform: "instagram", date: "2026-11-29", followers: 560 }],
  });
  const rows = channelReport(d, { from: "2026-11-01", to: "2026-11-30" }, new Map([[8, "Instagram"]]));
  const ig = rows.find((r) => r.source === "Instagram")!;
  assert.equal(ig.leads, 2);
  assert.equal(ig.newCustomers, 1);
  assert.equal(ig.conversion, 0.5);
  assert.equal(ig.revenueCents, 5000);
  assert.equal(ig.spendCents, 3000);
  assert.equal(ig.costPerCustomerCents, 3000);
  assert.equal(ig.clicks, 40);
  assert.equal(ig.formSignups, 1);
  assert.equal(ig.posts, 2);
  assert.equal(ig.reach, 1000);
  assert.equal(ig.engagementRate, 0.05);
  assert.equal(ig.followerGrowth, 60);
  assert.equal(rows.at(-1)!.source, "Not recorded");
});

test("snapshot counts Phase 2 activity in the period", () => {
  const d = data({
    clicks: [{ date: "2026-11-04", linkId: 1, source: null, n: 7 }],
    formSignups: [{ date: "2026-11-05", newContact: true, source: null }, { date: "2026-11-06", newContact: false, source: null }],
    posts: [post(1, "tiktok", "2026-11-01T10:00", 200, 20)],
    sends: [{ date: "2026-11-02", channel: "email", kind: "campaign", ok: true }, { date: "2026-11-02", channel: "email", kind: "campaign", ok: false }, { date: "2026-11-03", channel: "sms", kind: "followup", ok: true }],
  });
  const s = marketingSnapshot(d, { from: "2026-11-01", to: "2026-11-30" });
  assert.equal(s.linkClicks, 7);
  assert.equal(s.formSignups, 2);
  assert.equal(s.formNewLeads, 1);
  assert.equal(s.postsPublished, 1);
  assert.equal(s.socialReach, 200);
  assert.equal(s.socialEngagements, 20);
  assert.equal(s.emailsSent, 1);
  assert.equal(s.followUpsSent, 1);
  assert.equal(s.followerGrowth, null);
  assert.equal(netFollowerGrowth([{ accountId: 1, platform: "x", date: "2026-11-02", followers: 10 }, { accountId: 1, platform: "x", date: "2026-11-20", followers: 4 }], { from: "2026-11-01", to: "2026-11-30" }), -6);
});
