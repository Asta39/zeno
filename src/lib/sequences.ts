/**
 * Automatic follow-ups: who joins a sequence, when each step is due, when
 * someone leaves, and whether a step may go to them. Pure, so it's tested.
 */
import { addDays } from "@/lib/email-marketing";

export const SEQUENCE_TRIGGERS = [
  { key: "new_lead", label: "A new lead is added", hint: "A customer contact added after you turn this on (by hand or through a form) who hasn't bought yet. They leave the moment they buy.", stopsOnPurchase: true },
  { key: "first_purchase", label: "Someone buys for the first time", hint: "Their first invoice is dated after you turn this on. Good for a thank-you and a second-order nudge.", stopsOnPurchase: false },
  { key: "lapsed_60", label: "A customer hasn't bought for 60 days", hint: "Someone who has bought before reaches 60 days since their last invoice. They leave when they buy again.", stopsOnPurchase: true },
  { key: "lapsed_90", label: "A customer hasn't bought for 90 days", hint: "As above, at 90 days.", stopsOnPurchase: true },
] as const;
export type TriggerKey = (typeof SEQUENCE_TRIGGERS)[number]["key"];
export const triggerOf = (key: string) => SEQUENCE_TRIGGERS.find((t) => t.key === key);

export const MAX_STEPS = 6;
export const MAX_DELAY_DAYS = 120;
export const SMS_MAX = 320; // two SMS pages

export interface StepInput { channel: "email" | "sms"; delayDays: number; subject: string | null; body: string }

/** Steps must be in time order (day 0, 3, 7…), within limits, with what each channel needs. */
export function validateSteps(steps: StepInput[]): string | null {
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
    if (s.channel === "sms" && s.body.trim().length > SMS_MAX) return `Message ${n}: SMS must be ${SMS_MAX} characters or fewer`;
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
    key: "win-back", name: "Win back a quiet customer", trigger: "lapsed_60",
    steps: [
      { channel: "email", delayDays: 0, subject: "We miss you, {first_name}", body: "Hi {first_name},\n\nIt's been a while. Here's 15% off your next order with code {promo_code}, valid for two weeks.\n\n{business}" },
      { channel: "sms", delayDays: 10, subject: null, body: "Hi {first_name}, your 15% off code {promo_code} at {business} ends soon." },
    ],
  },
];
