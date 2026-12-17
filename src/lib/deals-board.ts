// Deals board rules. Pure: the board is read live from quotes, invoices and
// contacts, so every column is a rule over those rows. Loaders pass amounts as
// KES ex-VAT subtotalCents, never a foreign-currency price.

export const NUDGE_DAYS = 6,
  LEAD_WINDOW_DAYS = 30,
  LOST_WINDOW_DAYS = 30,
  DECIDED_WINDOW_DAYS = 90,
  DEFAULT_VALID_DAYS = 30;

/**
 * marketing_sends statuses that count as "already followed up" about a quote:
 * sent, still going out, or `unknown` (the provider never answered, so the
 * text may have been delivered). Only a plain `failed` lets it be sent again.
 */
export const FOLLOWED_UP_STATUSES = ["sent", "sending", "unknown"] as const;

export type Column = "leads" | "sent" | "accepted" | "won" | "lost";

export const COLUMN_LABEL: Record<Column, string> = {
  leads: "New leads", sent: "Quote sent", accepted: "Accepted", won: "Won", lost: "Lost",
};

export interface BoardInvoice { id: number; number: string; status: string; date: string; netCents: number; totalCents: number; paidCents: number }

export interface BoardQuote {
  id: number; number: string; contactId: number; contactName: string; date: string; validUntil: string | null;
  status: string; decidedAt: string | null; netCents: number; campaignId: number | null; ownerIds: number[]; invoice: BoardInvoice | null;
  /** Nairobi date of the last follow-up SMS that went through, if any. */
  lastFollowUpAt?: string | null;
}

export interface BoardLead {
  contactId: number; name: string; createdAt: string; ownerId: number | null; source: string | null;
  campaignId: number | null; hasInvoice: boolean; quotes: { id: number; number: string; status: string }[];
}

export interface Attribution { source: string | null; campaignId: number | null }
/** `contactId` narrows the board to one customer (their contact page). */
export interface BoardFilters { source?: string; campaignId?: number; ownerId?: number; contactId?: number }
export type Tag = "invoice_drafted" | "invoice_voided" | "expired" | "draft_quote" | null;

/** Invoice statuses the reports count as issued. */
const ISSUED = new Set(["open", "partial", "paid", "closed"]);

const day = (d: string) => d.slice(0, 10);

function toUtc(d: string): number {
  const [y, m, dd] = day(d).split("-").map(Number);
  return Date.UTC(y, m - 1, dd);
}

/** Whole days from `from` to `to` (positive when `to` is later). */
function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
}

function addDays(date: string, n: number): string {
  return new Date(toUtc(date) + n * 86_400_000).toISOString().slice(0, 10);
}

const sameMonth = (a: string, b: string) => day(a).slice(0, 7) === day(b).slice(0, 7);

/** Within the last `window` days of today (inclusive), and not in the future. */
function withinDays(d: string, today: string, window: number): boolean {
  const age = daysBetween(d, today);
  return age >= 0 && age <= window;
}

/** The fields the quote-outcome rule reads; a BoardQuote has them all. */
export type DecidableQuote = { status: string; date: string; decidedAt: string | null; validUntil: string | null; invoice: { status: string } | null };

const isExpired = (q: DecidableQuote, today: string) => q.status === "open" && q.validUntil !== null && day(q.validUntil) < day(today);

/** How a quote was decided and the date it counts from, or null if it is still undecided. */
export function quoteDecision(q: DecidableQuote, today: string): { won: boolean; on: string } | null {
  if (isExpired(q, today)) return { won: false, on: day(q.validUntil!) };
  const on = day(q.decidedAt ?? q.date);
  if (q.status === "declined") return { won: false, on };
  if (q.status === "converted" && q.invoice) {
    if (q.invoice.status === "void") return { won: false, on };
    if (ISSUED.has(q.invoice.status)) return { won: true, on };
  }
  return null;
}

export function quoteColumn(q: BoardQuote, today: string): { column: Exclude<Column, "leads">; tag: Tag } | null {
  switch (q.status) {
    case "open":
      if (!isExpired(q, today)) return { column: "sent", tag: null };
      return withinDays(q.validUntil!, today, LOST_WINDOW_DAYS) ? { column: "lost", tag: "expired" } : null;
    case "accepted":
      return { column: "accepted", tag: null };
    case "declined":
      return withinDays(q.decidedAt ?? q.date, today, LOST_WINDOW_DAYS) ? { column: "lost", tag: null } : null;
    case "converted": {
      const inv = q.invoice;
      if (!inv) return null;
      if (inv.status === "draft") return { column: "accepted", tag: "invoice_drafted" };
      if (inv.status === "void") {
        return withinDays(q.decidedAt ?? q.date, today, LOST_WINDOW_DAYS) ? { column: "lost", tag: "invoice_voided" } : null;
      }
      if (ISSUED.has(inv.status)) return sameMonth(inv.date, today) ? { column: "won", tag: null } : null;
      return null;
    }
    default:
      return null;
  }
}

/** Quote statuses that move a contact off New leads. Draft, void and merged quotes don't. */
export const LIVE_QUOTE = new Set(["open", "accepted", "declined", "converted", "issuing", "converting"]);

/**
 * Someone already texted about this quote within NUDGE_DAYS (Nairobi days),
 * e.g. a manual follow-up from Deals: an automatic step is skipped and the
 * open-quote SMS audience leaves the customer out. Same window as the manual
 * Send follow-up.
 */
export const followedUpRecently = (lastSentOn: string | null, today: string) => !!lastSentOn && addDays(lastSentOn, NUDGE_DAYS) > today;

/** A customer added in the last 30 days with no invoice and no live quote. */
export function isNewLead(l: BoardLead, today: string): boolean {
  if (l.hasInvoice) return false;
  if (l.quotes.some((x) => LIVE_QUOTE.has(x.status))) return false;
  return withinDays(l.createdAt, today, LEAD_WINDOW_DAYS);
}

/**
 * Days without a reply for a quote in Quote sent, counted from the quote's
 * date or its last follow-up, whichever is later, once that is NUDGE_DAYS
 * ago; otherwise null.
 */
export function needsNudge(q: BoardQuote, today: string): number | null {
  if (quoteColumn(q, today)?.column !== "sent") return null;
  const since = q.lastFollowUpAt && day(q.lastFollowUpAt) > day(q.date) ? q.lastFollowUpAt : q.date;
  const days = daysBetween(since, today);
  return days >= NUDGE_DAYS ? days : null;
}

/** The source is always the contact's; a quote's own campaign overrides the contact's. */
export function attribution(q: BoardQuote, contact: Attribution): Attribution {
  return { source: contact.source, campaignId: q.campaignId ?? contact.campaignId };
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

export function headline(quotes: BoardQuote[], today: string): {
  openCents: number; openCount: number; wonThisMonthCents: number; winRate: number | null; medianDaysToYes: number | null;
} {
  let openCents = 0, openCount = 0, wonThisMonthCents = 0, decided = 0, won = 0;
  const daysToYes: number[] = [];
  for (const q of quotes) {
    const col = quoteColumn(q, today)?.column;
    if (col === "sent") { openCents += q.netCents; openCount++; }
    if (col === "won") wonThisMonthCents += q.invoice!.netCents;

    const d = quoteDecision(q, today);
    if (!d || !withinDays(d.on, today, DECIDED_WINDOW_DAYS)) continue;
    decided++;
    if (d.won) {
      won++;
      daysToYes.push(Math.max(0, daysBetween(q.date, q.invoice!.date)));
    }
  }
  return {
    openCents, openCount, wonThisMonthCents,
    winRate: decided ? won / decided : null,
    medianDaysToYes: median(daysToYes),
  };
}

/** The default valid-until date for a quote: DEFAULT_VALID_DAYS after its date. */
export function defaultValidUntil(date: string): string {
  return addDays(date, DEFAULT_VALID_DAYS);
}
