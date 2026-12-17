/**
 * Automatic follow-ups: who joins a sequence, when each step is due, when
 * someone leaves, and whether a step may go to them. Pure, so it's tested.
 */
import { addDays } from "@/lib/email-marketing";
import { smsParts, worstCase, withOptOut, MAX_SMS_PARTS, OPT_OUT_PLACEHOLDER } from "@/lib/sms-marketing";

export const SEQUENCE_TRIGGERS = [
  { key: "new_lead", label: "A new lead is added", hint: "A customer contact added after you turn this on (by hand or through a form) who hasn't bought yet. They leave the moment they buy.", stopsOnPurchase: true },
  { key: "first_purchase", label: "Someone buys for the first time", hint: "Their first invoice is dated after you turn this on. Good for a thank-you and a second-order nudge.", stopsOnPurchase: false },
  { key: "lapsed_60", label: "A customer hasn't bought for 60 days", hint: "Someone who has bought before reaches 60 days since their last invoice. They leave when they buy again.", stopsOnPurchase: true },
  { key: "lapsed_90", label: "A customer hasn't bought for 90 days", hint: "As above, at 90 days.", stopsOnPurchase: true },
  { key: "quote_sent", label: "A quote is sent", hint: "Their quote is sent after you turn this on. They leave once it's accepted, declined, invoiced or expires.", stopsOnPurchase: false },
] as const;
export type TriggerKey = (typeof SEQUENCE_TRIGGERS)[number]["key"];
export const triggerOf = (key: string) => SEQUENCE_TRIGGERS.find((t) => t.key === key);

export const MAX_STEPS = 6;
export const MAX_DELAY_DAYS = 120;

export interface StepInput { channel: "email" | "sms"; delayDays: number; subject: string | null; body: string }

/** What an SMS step is filled with: the business name, the promo code and a sample opt-out link on this host. */
export interface SmsStepContext { business: string; promoCode: string | null; link: string }

/** A long quote number, for counting {quote_number} before a quote fills it. */
const WORST_QUOTE_NUMBER = "QT-000000";

/**
 * How many SMS a sequence text can run to: merge fields at their longest
 * (as SMS campaigns count them) and the opt-out line every marketing text
 * ends with.
 */
export function smsStepParts(body: string, v: SmsStepContext): number {
  return smsParts(withOptOut(worstCase(withQuoteNumber(body.trim(), WORST_QUOTE_NUMBER), v), v.link));
}

/**
 * Steps must be in time order (day 0, 3, 7…), within limits, with what each
 * channel needs. SMS steps must fit MAX_SMS_PARTS with their opt-out link,
 * counted with `sms` (the save passes the org's own; the default has no
 * business name and the standard link).
 */
export function validateSteps(steps: StepInput[], sms: SmsStepContext = { business: "", promoCode: null, link: OPT_OUT_PLACEHOLDER }): string | null {
  if (steps.length === 0) return "Add at least one message";
  if (steps.length > MAX_STEPS) return `Keep it to ${MAX_STEPS} messages or fewer`;
  let prev = -1;
  for (const [i, s] of steps.entries()) {
    const n = i + 1;
    if (!Number.isInteger(s.delayDays) || s.delayDays < 0 || s.delayDays > MAX_DELAY_DAYS) return `Message ${n}: the day must be between 0 and ${MAX_DELAY_DAYS}`;
    if (s.delayDays < prev) return `Message ${n} is set before message ${i}. Put them in day order.`;
    if (s.delayDays === prev) return `Messages ${i} and ${n} are on the same day. Space them out.`;
    prev = s.delayDays;
    if (s.channel !== "email" && s.channel !== "sms") return `Message ${n}: pick email or SMS`;
    if (s.body.trim().length < 5) return `Message ${n} is empty`;
    if (s.channel === "email" && !s.subject?.trim()) return `Message ${n}: add a subject`;
    if (s.channel === "sms") {
      const parts = smsStepParts(s.body, sms);
      if (parts > MAX_SMS_PARTS) return `Message ${n}: with the opt-out link this text can run to ${parts} SMS. Keep it to ${MAX_SMS_PARTS}.`;
    }
  }
  return null;
}

export interface ContactFacts {
  id: number;
  createdAt: string; // ISO
  firstInvoice: string | null; // date
  lastInvoice: string | null; // date
}

/**
 * Who should join today. Only events that happen after the sequence was
 * turned on count, so switching one on never blasts the whole back-catalogue.
 */
export function whoJoins(trigger: string, activatedAt: string, today: string, people: ContactFacts[]): number[] {
  const since = activatedAt.slice(0, 10);
  const out: number[] = [];
  for (const p of people) {
    let joins = false;
    if (trigger === "new_lead") joins = p.createdAt >= activatedAt && !p.firstInvoice;
    else if (trigger === "first_purchase") joins = !!p.firstInvoice && p.firstInvoice >= since && p.firstInvoice <= today;
    else if (trigger === "lapsed_60" || trigger === "lapsed_90") {
      if (p.lastInvoice) {
        const crossed = addDays(p.lastInvoice, trigger === "lapsed_60" ? 60 : 90);
        joins = crossed >= since && crossed <= today;
      }
    }
    if (joins) out.push(p.id);
  }
  return out;
}

export interface QuoteFacts { id: number; number: string; contactId: number; date: string; status: string; validUntil: string | null }

/** Still waiting on the customer: sent ("open") and not past its valid-until date. */
export function quoteStillOpen(q: QuoteFacts | undefined, today: string): boolean {
  return !!q && q.status === "open" && (!q.validUntil || q.validUntil >= today);
}

/**
 * Quote follow-ups to start today, one per quote. Only quotes dated from the
 * day the sequence was turned on (and not in the future) that are still open.
 * A customer already in an active follow-up of this sequence isn't added
 * again, and one with several open quotes starts with the oldest, so nobody
 * gets two streams at once. Quotes that already had a follow-up in this
 * sequence (`enrolledQuoteIds`) are passed over, so the next one can start.
 */
export function quoteJoins(
  activatedAt: string, today: string, quotes: QuoteFacts[], activeContactIds: Set<number>, enrolledQuoteIds: Set<number> = new Set(),
): { contactId: number; quoteId: number }[] {
  const since = activatedAt.slice(0, 10);
  const oldest = new Map<number, QuoteFacts>();
  for (const q of quotes) {
    if (!quoteStillOpen(q, today) || q.date < since || q.date > today) continue;
    if (activeContactIds.has(q.contactId) || enrolledQuoteIds.has(q.id)) continue;
    const cur = oldest.get(q.contactId);
    if (!cur || q.date < cur.date || (q.date === cur.date && q.id < cur.id)) oldest.set(q.contactId, q);
  }
  return [...oldest.values()].map((q) => ({ contactId: q.contactId, quoteId: q.id }));
}

/**
 * Active follow-ups (of one "A quote is sent" sequence) whose quote is no
 * longer open for that customer: decided, expired, voided or gone. They are
 * stopped before anyone joins, so the customer's next open quote can start at
 * once rather than wait for the old quote's next step day. `openQuotes` is
 * every quote with status open; anything missing from it isn't open.
 */
export function quoteEnrolmentsToStop(
  enrolments: { id: number; contactId: number; quoteId: number | null; status: string }[], openQuotes: QuoteFacts[], today: string,
): number[] {
  const byId = new Map(openQuotes.map((q) => [q.id, q]));
  return enrolments
    .filter((e) => {
      if (e.status !== "active") return false;
      const q = e.quoteId === null ? undefined : byId.get(e.quoteId);
      return !quoteStillOpen(q && q.contactId === e.contactId ? q : undefined, today);
    })
    .map((e) => e.id);
}

/**
 * Where a quote follow-up starts. Step days count from the quote's date, not
 * the day it joined; steps whose day has already passed are skipped rather
 * than sent late. Null when every step is already past.
 */
export function quoteSchedule(quoteDate: string, today: string, steps: { delayDays: number }[]): { nextStep: number; nextDue: string } | null {
  for (const [i, st] of steps.entries()) {
    const due = addDays(quoteDate.slice(0, 10), st.delayDays);
    if (due >= today) return { nextStep: i, nextDue: due };
  }
  return null;
}

/** Kept here too: the runner and its tests read it from the sequence rules. */
export { followedUpRecently } from "@/lib/deals-board";

/** Fill {quote_number}; the other merge fields are left for applyMerge. */
export const withQuoteNumber = (text: string, number: string) => text.replace(/\{quote_number\}/g, number);

/** {quote_number} only means something when a quote started the follow-up. */
export function quoteFieldMisused(trigger: string, steps: StepInput[]): string | null {
  if (trigger === "quote_sent") return null;
  const used = steps.some((s) => /\{quote_number\}/.test(`${s.subject ?? ""} ${s.body}`));
  return used ? "{quote_number} only works when the follow-up starts with \"A quote is sent\"" : null;
}

/** The date a step is due: its day counts from the day they joined. */
export const dueDate = (enrolledAt: string, step: { delayDays: number }) => addDays(enrolledAt.slice(0, 10), step.delayDays);

/** Leave when the goal is met: they bought on or after the day they joined. */
export function shouldLeave(trigger: string, enrolledAt: string, lastInvoice: string | null): boolean {
  if (!triggerOf(trigger)?.stopsOnPurchase) return false;
  return !!lastInvoice && lastInvoice >= enrolledAt.slice(0, 10);
}

export type Eligibility = { ok: true; to: string } | { ok: false; reason: string };

/**
 * May this step go to this person? Email needs "granted" consent and a real
 * address; SMS needs a phone and no opt-out (as with SMS campaigns).
 */
export function canReceive(channel: string, c: { consent: string; email: string | null; phone: string | null }): Eligibility {
  if (c.consent === "opted_out") return { ok: false, reason: "opted out" };
  if (channel === "email") {
    if (c.consent !== "granted") return { ok: false, reason: "hasn't agreed to marketing email" };
    const e = (c.email ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return { ok: false, reason: "no email address" };
    return { ok: true, to: e };
  }
  if (!c.phone) return { ok: false, reason: "no phone number" };
  return { ok: true, to: c.phone };
}

/** Starter sequences a marketer can begin from. */
export const SEQUENCE_TEMPLATES: { key: string; name: string; trigger: TriggerKey; steps: StepInput[] }[] = [
  {
    key: "welcome-lead", name: "Welcome a new lead", trigger: "new_lead",
    steps: [
      { channel: "sms", delayDays: 0, subject: null, body: "Hi {first_name}, thanks for getting in touch with {business}. We'll call you shortly. Reply here any time." },
      { channel: "email", delayDays: 2, subject: "What {business} can do for you", body: "Hi {first_name},\n\nThanks for your interest. Here's what most of our customers start with, and what it costs.\n\n(Add your two or three best offers here.)\n\nJust reply to this email with any question.\n\n{business}" },
      { channel: "sms", delayDays: 6, subject: null, body: "Hi {first_name}, still thinking it over? Use code {promo_code} for 10% off your first order this week. {business}" },
    ],
  },
  {
    key: "thank-first", name: "Thank a first-time buyer", trigger: "first_purchase",
    steps: [
      { channel: "email", delayDays: 1, subject: "Thank you, {first_name}", body: "Hi {first_name},\n\nThank you for your first order with {business}. If anything wasn't right, reply and tell us; we'll fix it.\n\n{business}" },
      { channel: "sms", delayDays: 21, subject: null, body: "Hi {first_name}, ready for your next order? Use {promo_code} for 10% off this month. {business}" },
    ],
  },
  {
    key: "quote-follow-up", name: "Follow up a sent quote", trigger: "quote_sent",
    steps: [
      { channel: "sms", delayDays: 3, subject: null, body: "Hi {first_name}, just checking you got quote {quote_number} from {business}. Any questions, reply here or call us." },
      { channel: "sms", delayDays: 7, subject: null, body: "Hi {first_name}, quote {quote_number} from {business} is still open. Shall we go ahead? Reply here and we'll get started." },
    ],
  },
  {
    key: "win-back", name: "Win back a quiet customer", trigger: "lapsed_60",
    steps: [
      { channel: "email", delayDays: 0, subject: "We miss you, {first_name}", body: "Hi {first_name},\n\nIt's been a while. Here's 15% off your next order with code {promo_code}, valid for two weeks.\n\n{business}" },
      { channel: "sms", delayDays: 10, subject: null, body: "Hi {first_name}, your 15% off code {promo_code} at {business} ends soon." },
    ],
  },
];
