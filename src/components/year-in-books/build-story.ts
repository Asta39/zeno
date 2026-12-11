/**
 * Turns a recap into the slides the player shows. Slides with no data are
 * skipped, so a small business gets a shorter story rather than empty ones.
 */
import type { OrgRecap, PersonalRecap } from "@/lib/year-in-books";
import type { ShareCard, Slide, Story, Tile } from "./types";

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const GRADIENTS = {
  year: "radial-gradient(60% 40% at 85% 8%, #F6F8C8 0, #CFDC00 22%, #5E6400 45%, transparent 70%), radial-gradient(70% 45% at 0% 100%, #F2A93B 0, #6A2A08 35%, transparent 65%)",
  list: "radial-gradient(70% 45% at 50% 0%, #F2FFD8 0, #CFDC00 18%, #3F8F2E 40%, #123020 60%, transparent 75%)",
  type: "radial-gradient(55% 40% at 50% 38%, #FFF0C2 0, #F2A93B 20%, #B8501A 38%, #3A1605 55%, transparent 72%)",
};

/** Cover tiles: a gradient picked from the name, so every customer gets its own. */
const TILE_PAIRS: [string, string][] = [
  ["#E9F27A", "#5E6400"], ["#F6C27A", "#7A3510"], ["#C4D24A", "#285E20"], ["#B9E0D0", "#14514A"],
  ["#F2D06B", "#8A5A00"], ["#E8B4A0", "#6A2A08"], ["#D7E89A", "#3F6B12"], ["#F4E3B0", "#7A6000"],
];
export function tileFor(name: string): Tile {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [c1, c2] = TILE_PAIRS[h % TILE_PAIRS.length];
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, "").trim().split(/\s+/).filter(Boolean);
  const initials = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2)).toUpperCase();
  return { initials, c1, c2 };
}

const fmt = (n: number) => Math.round(n).toLocaleString("en-KE");
const pct = (x: number) => `${Math.round(x * 100)}%`;

/** KSh 14.2M / KSh 820K / KSh 4,200. Split into parts for the count-up. */
function kshParts(cents: number): { value: number; decimals: number; suffix: string; text: string } {
  const ksh = cents / 100;
  if (ksh >= 1e6) { const v = Math.round(ksh / 1e5) / 10; return { value: v, decimals: 1, suffix: "M", text: `KSh ${v.toFixed(1)}M` }; }
  if (ksh >= 1e4) { const v = Math.round(ksh / 1e3); return { value: v, decimals: 0, suffix: "K", text: `KSh ${v}K` }; }
  return { value: Math.round(ksh), decimals: 0, suffix: "", text: `KSh ${fmt(ksh)}` };
}
export const ksh = (cents: number) => kshParts(cents).text;

const bars = (values: number[], labels: string[], label: string) => {
  const max = Math.max(...values, 1);
  return { labels, values: values.map((v) => Math.max(0.04, v / max)), peak: values.indexOf(Math.max(...values)), label };
};

/* ------------------------------------------------------------------- org */

/** showMoney false: people without the financials permission get counts, never amounts. */
export function orgStory(r: OrgRecap, showMoney: boolean): Story {
  const s: Slide[] = [];
  s.push({ type: "intro", bg: "doorway", kicker: r.orgName, title: `Your ${r.year} in Books`, body: "A year of invoices, customers and money coming in. **Let's look back.**" });

  if (showMoney) {
    const k = kshParts(r.invoicedCents);
    s.push({ type: "big", bg: "blobsYellow", kick: `In ${r.year} you invoiced`, big: { prefix: "KSh ", value: k.value, decimals: k.decimals, suffix: k.suffix },
      body: `Across **${fmt(r.invoiceCount)} invoices**. That's ${r.perDay >= 1 ? `**${r.perDay.toFixed(1)}** every day` : `about **${Math.max(1, Math.round(r.perDay * 7))}** a week`}.` });
  } else {
    s.push({ type: "big", bg: "blobsYellow", kick: `In ${r.year} you sent`, big: { value: r.invoiceCount, group: true }, after: "invoices",
      body: r.perDay >= 1 ? `That's **${r.perDay.toFixed(1)}** every day.` : undefined });
  }

  if (r.bestMonth !== null) {
    s.push({ type: "big", bg: "plumeLime", kick: "Your busiest month was", big: { text: MONTHS[r.bestMonth] },
      bars: bars(r.monthlyCents, MONTHS.map((m) => m[0]), "Invoiced each month"),
      body: showMoney ? `**${ksh(r.bestMonthCents)}** invoiced in one month.` : undefined });
  }

  if (r.topCustomers.length >= 3) {
    s.push({ type: "words", bg: "mistTeal", title: `${fmt(r.customerCount)} customers bought from you.`, body: "A few of them kept coming back." });
    s.push({ type: "list", bg: "blobsAmber", title: "Your top customers",
      rows: r.topCustomers.map((c) => ({ tile: tileFor(c.name), name: c.name, detail: `${fmt(c.invoices)} invoice${c.invoices === 1 ? "" : "s"}`, right: showMoney ? ksh(c.cents) : undefined })) });
  }

  if (r.daysToPaid !== null) {
    const faster = r.daysToPaidLastYear !== null && r.daysToPaidLastYear > r.daysToPaid ? r.daysToPaidLastYear - r.daysToPaid : null;
    s.push({ type: "big", bg: "ringTeal", kick: "On average, customers paid you in", big: { value: r.daysToPaid, suffix: r.daysToPaid === 1 ? " day" : " days" },
      body: [faster ? `**${faster} days faster** than ${r.year - 1}.` : "", r.fastestPayer ? `Fastest payer: **${r.fastestPayer}**.` : ""].filter(Boolean).join(" ") || undefined });
  }

  if (r.mpesaShare !== null && r.mpesaShare > 0.05) {
    const chips = [`**${pct(r.mpesaShare)}** M-Pesa`, r.bankShare && r.bankShare >= 0.005 ? `**${pct(r.bankShare)}** bank` : "", r.cashShare && r.cashShare >= 0.005 ? `**${pct(r.cashShare)}** cash` : ""].filter(Boolean);
    s.push({ type: "big", bg: "blobsLime", kick: showMoney ? "of your money came in by M-Pesa" : "of payments came in by M-Pesa", big: { value: Math.round(r.mpesaShare * 100), suffix: "%" },
      chips, body: r.busiestWeekday !== null ? `**${DAYS[r.busiestWeekday]}** was your busiest M-Pesa day.` : undefined });
  }

  if (r.bestSellers.length >= 3) {
    s.push({ type: "list", bg: "blobsTeal", title: "Your best sellers",
      rows: r.bestSellers.map((b) => ({ tile: tileFor(b.name), name: b.name, detail: `${fmt(b.qty)} sold`, right: showMoney ? ksh(b.cents) : undefined })) });
  }

  if (showMoney && r.expenseTop.length >= 2) {
    s.push({ type: "pct", bg: "plumeAmber", kick: `Where the money went (${ksh(r.expenseCents)})`, rows: r.expenseTop.map((e) => ({ value: pct(e.share), label: e.name })) });
  }

  if (r.etimsSigned > 0) {
    s.push({ type: "big", bg: "ringAmber", kick: "Invoices signed with KRA eTIMS", big: { value: r.etimsSigned, group: true }, body: "Signed and sent to KRA as you invoiced." });
  }

  if (r.peoplePaid > 0) {
    s.push({ type: "big", bg: "highYellow", kick: "You ran payroll for", big: { value: r.peoplePaid, suffix: r.peoplePaid === 1 ? " person" : " people" },
      body: `Across **${r.payrollRuns}** payroll run${r.payrollRuns === 1 ? "" : "s"}.` });
  }

  s.push({ type: "reveal", bg: "mixTeal", kick: "Your business type", answer: r.archetype.name, body: r.archetype.line });
  s.push({ type: "share", bg: "share" });

  const top = r.topCustomers[0]?.name;
  const cards: ShareCard[] = [
    { title: [`My ${r.year}`, "in Books"], gradient: GRADIENTS.year, rows: [
      showMoney ? { label: "Invoiced", value: ksh(r.invoicedCents), hidden: `${fmt(r.invoiceCount)} invoices` } : { label: "Invoices", value: fmt(r.invoiceCount) },
      ...(top ? [{ label: "Top customer", value: top }] : []),
      ...(r.daysToPaid !== null ? [{ label: "Paid in", value: `${r.daysToPaid} days` }] : []),
      ...(r.mpesaShare ? [{ label: "Via M-Pesa", value: pct(r.mpesaShare) }] : []),
      ...(r.bestMonth !== null ? [{ label: "Best month", value: MONTHS[r.bestMonth] }] : []),
    ] },
    ...(r.topCustomers.length >= 3 ? [{ title: ["My top", "customers"] as [string, string], gradient: GRADIENTS.list,
      rows: r.topCustomers.map((c, k) => ({ label: String(k + 1), value: c.name })) }] : []),
    { title: ["My business", "type"], gradient: GRADIENTS.type, feature: r.archetype.name, rows: [
      ...(r.daysToPaid !== null ? [{ label: "Paid in", value: `${r.daysToPaid} days` }] : []),
      { label: "Invoices", value: fmt(r.invoiceCount) },
    ] },
  ];

  return {
    pill: [r.orgName, `${r.year} in Books`],
    backHref: "/home",
    slides: s,
    share: { kicker: "Share your year", cards, hideToggle: showMoney, cardUrl: `/api/year-in-books/card?kind=org&year=${r.year}` },
  };
}

/* -------------------------------------------------------------- personal */

const hourLabel = (h: number) => (h === 0 ? "12am" : h < 12 ? `${h}am` : h === 12 ? "12pm" : `${h - 12}pm`);
const clock = (hm: string) => { const [h, m] = hm.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")}${h < 12 ? "am" : "pm"}`; };
const shortDate = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3)}`;

export function personalStory(r: PersonalRecap): Story {
  const s: Slide[] = [];
  s.push({ type: "intro", bg: "doorway", kicker: r.orgName, title: r.firstName ? `${r.firstName}, your ${r.year} at work` : `Your ${r.year} at work`, body: "Just yours. **No one else sees this.**" });

  s.push({ type: "big", bg: "blobsYellow", kick: "You showed up on", big: { value: r.activeDays, suffix: " days" },
    bars: bars(r.activeByMonth, MONTHS.map((m) => m[0]), "Active days each month"),
    body: `That's **${pct(r.workingDayShare)}** of working days.` });

  if (r.thingsDone > 0) {
    const counts = [
      { n: r.invoicesRaised, label: "invoices raised" }, { n: r.bankLinesMatched, label: "bank lines matched" },
      { n: r.billsRecorded, label: "bills and expenses recorded" }, { n: r.paymentsLogged, label: "payments logged" },
      { n: r.quotesRaised, label: "quotes sent" },
    ].filter((c) => c.n > 0).sort((a, b) => b.n - a.n).slice(0, 4);
    s.push({ type: "big", bg: "plumeLime", kick: "You got done", big: { value: r.thingsDone, group: true }, after: "things",
      counts: counts.map((c) => ({ value: fmt(c.n), label: c.label })) });
  }

  if (r.topModules.length >= 2) {
    s.push({ type: "list", bg: "blobsAmber", title: `You lived in ${r.topModules[0].label}`,
      rows: r.topModules.map((m) => ({ tile: tileFor(m.label), name: m.label, detail: `${fmt(m.count)} actions`, right: pct(m.share) })) });
  }

  if (r.powerHour !== null && r.topWeekday !== null) {
    s.push({ type: "big", bg: "ringTeal", kick: "Your power hour", big: { text: hourLabel(r.powerHour) },
      bars: bars(r.weekdayShares, DAYS.map((d) => d[0]), "Work by weekday"), body: `**${DAYS[r.topWeekday]}s** were your busiest day.` });
  }

  if (r.streak && r.streak.days >= 5) {
    s.push({ type: "big", bg: "blobsLime", kick: "Your longest streak", big: { value: r.streak.days, suffix: " days" },
      body: `Working days in a row, **${shortDate(r.streak.from)} to ${shortDate(r.streak.to)}**.` });
  }

  if (r.customersServed >= 3 && r.topCustomer) {
    s.push({ type: "big", bg: "mistTeal", kick: "You invoiced", big: { value: r.customersServed, suffix: " customers" },
      body: `Most of all **${r.topCustomer.name}**: ${fmt(r.topCustomer.invoices)} invoice${r.topCustomer.invoices === 1 ? "" : "s"}.` });
  }

  if (r.hoursClocked >= 10) {
    s.push({ type: "big", bg: "highYellow", kick: "On the clock", big: { value: r.hoursClocked, group: true, suffix: " hours" },
      body: r.earliestStart && Number(r.earliestStart.time.split(":")[0]) < 9 ? `Earliest start: **${clock(r.earliestStart.time)}** on ${shortDate(r.earliestStart.date)}.` : undefined });
  }

  if (r.questionsAsked >= 5) {
    s.push({ type: "big", bg: "blobsTeal", kick: "You asked Zeno", big: { value: r.questionsAsked, group: true, suffix: " questions" },
      body: r.topQuestion ? `Your favourite: **“${r.topQuestion}”**` : undefined });
  }

  if (r.daysOff > 0) {
    s.push({ type: "big", bg: "plumeAmber", kick: "You took", big: { value: r.daysOff, suffix: r.daysOff === 1 ? " day off" : " days off" },
      body: `${r.longestBreak && r.longestBreak.days >= 3 ? `Longest break: **${r.longestBreak.days} days** in ${MONTHS[r.longestBreak.month]}. ` : ""}Rest counts.` });
  }

  s.push({ type: "reveal", bg: "mixTeal", kick: "Your work style", answer: r.workStyle.name, body: r.workStyle.line });
  s.push({ type: "share", bg: "share" });

  const cards: ShareCard[] = [
    { title: [`My ${r.year}`, "at work"], gradient: GRADIENTS.year, rows: [
      { label: "Days active", value: fmt(r.activeDays) },
      { label: "Things done", value: fmt(r.thingsDone) },
      ...(r.powerHour !== null ? [{ label: "Power hour", value: hourLabel(r.powerHour) }] : []),
      ...(r.streak ? [{ label: "Longest streak", value: `${r.streak.days} days` }] : []),
    ] },
    ...(r.topModules.length >= 2 ? [{ title: ["Where I", "lived"] as [string, string], gradient: GRADIENTS.list,
      rows: r.topModules.map((m) => ({ label: m.label, value: pct(m.share) })) }] : []),
    { title: ["My work", "style"], gradient: GRADIENTS.type, feature: r.workStyle.name, rows: [
      { label: "Days active", value: fmt(r.activeDays) },
    ] },
  ];

  return {
    pill: [r.firstName || "You", `${r.year} at ${r.orgName}`],
    backHref: "/home",
    slides: s,
    share: { kicker: "Share your year", cards, hideToggle: false, note: "Cards show your activity only. Time off and anything about money never appear.", cardUrl: `/api/year-in-books/card?kind=personal&year=${r.year}` },
  };
}
