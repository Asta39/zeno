import { db, accounts, journalEntries, journalLines, documents, contacts, campaigns, campaignRecipients, marketingCampaigns, promoCodes, trackedLinks, trackedLinkClicks, leadFormSubmissions, socialPosts, socialAccounts, socialFollowerCounts, marketingSends } from "@/db";
import { currentOrgId } from "@/lib/org";
import { and, desc, eq, inArray, isNotNull, isNull, lte, notInArray, sql } from "drizzle-orm";
import { addDays, daysBetween, monthRanges, type KpiDef, type Range } from "./kpis";
import { LIVE_QUOTE, attribution, quoteColumn, type BoardQuote } from "./deals-board";
import { MARKETING_ACCOUNT_CODE, normalizeSource, type LeadSource } from "./marketing";
import { engagements, hasMetrics } from "./social";

/**
 * Marketing analytics: leads, customers, attributed revenue, marketing
 * spend, retention, segments and campaign results.
 *
 * One loader (`loadMarketingData`) pulls everything an org has up to a date;
 * everything else is pure, so the scorecard (two periods), the 12-month trend,
 * the overview and the segments all count the same thing the same way.
 *
 * Revenue here is invoice value net of VAT and discounts (documents.subtotalCents),
 * for issued invoices only (no drafts, voids or templates). Credit notes are
 * not netted off, so it can run slightly above the P&L figure.
 */

// ── Data ────────────────────────────────────────────────────────────────────

export interface MkContact {
  id: number;
  name: string;
  phone: string | null;
  /** YYYY-MM-DD */
  createdAt: string;
  source: LeadSource | null;
  campaignId: number | null;
  consent: string;
  assignedMemberId: number | null;
  nextFollowUpAt: string | null;
  archived: boolean;
}

export interface MkInvoice {
  id: number;
  contactId: number | null;
  date: string;
  netCents: number;
  campaignId: number | null;
  promoCodeId: number | null;
}

/** A quote (templates excluded). Amounts are the KES ex-VAT subtotalCents. */
export interface MkQuote {
  id: number;
  contactId: number;
  date: string;
  status: string;
  netCents: number;
  campaignId: number | null;
  validUntil: string | null;
  /** The most recent invoice made from it, if any. */
  invoice: { status: string; date: string; netCents: number } | null;
}

export interface MkSpendDoc {
  id: number;
  type: string;
  number: string;
  date: string;
  netCents: number;
  campaignId: number;
  contactName: string | null;
}

export interface MarketingData {
  /** Customers (kind customer or both), archived included so history still counts. */
  contacts: MkContact[];
  /** Issued invoices up to `to`, oldest first. */
  invoices: MkInvoice[];
  /** Net movement on the marketing expense account (6050), per day. */
  spendByDay: { date: string; cents: number }[];
  /** Bills and expenses tagged with a campaign. */
  spendDocs: MkSpendDoc[];
  /** One row per SMS a campaign sent to the provider (see smsReachedProvider). */
  sms: { date: string; ok: boolean; smsCampaignId: number }[];
  /** First invoice date per contact. */
  firstInvoice: Map<number, string>;
  /** Tracked-link clicks per day and link (crawlers excluded). */
  clicks: { date: string; linkId: number; source: LeadSource | null; n: number }[];
  /** Lead-form sign-ups. */
  formSignups: { date: string; newContact: boolean; source: LeadSource | null }[];
  /** Published social posts. */
  posts: MkPost[];
  /** Follower counts per social account. */
  followers: { accountId: number; platform: string; date: string; followers: number }[];
  /** Marketing emails and follow-up messages that got an answer from the
   *  provider (not skipped ones, nor `unknown` texts the SMS provider never
   *  answered: they may or may not have arrived, so they count as neither). Sequence
   *  steps and quote follow-ups are "followup"; SMS-campaign sends are left
   *  out, as `sms` counts them. */
  sends: { date: string; channel: string; kind: "campaign" | "followup"; ok: boolean }[];
  /** Quotes dated up to `to`, drafts included, oldest first. */
  quotes: MkQuote[];
}

export interface MkPost {
  id: number;
  platform: string;
  /** YYYY-MM-DDTHH:MM */
  postedAt: string;
  format: string | null;
  paid: boolean;
  reach: number | null;
  impressions: number | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  linkClicks: number | null;
  leads: number | null;
}

/** Social platform key → the lead source it feeds. */
export const PLATFORM_SOURCE: Record<string, LeadSource> = {
  instagram: "Instagram", tiktok: "TikTok", facebook: "Facebook", linkedin: "LinkedIn", x: "X (Twitter)", youtube: "YouTube", whatsapp: "WhatsApp", threads: "Instagram",
};

const INVOICE_EXCLUDED = ["draft", "void"];
const SPEND_EXCLUDED = ["draft", "void", "pending_approval"];

export async function loadMarketingData(to: string): Promise<MarketingData> {
  const orgId = currentOrgId();
  const [contactRows, invoiceRows, spendRows, spendDocRows, smsRows] = await Promise.all([
    db.select({
        id: contacts.id, name: contacts.displayName, phone: contacts.phone, createdAt: contacts.createdAt,
        source: contacts.source, campaignId: contacts.marketingCampaignId, consent: contacts.marketingConsent,
        assignedMemberId: contacts.assignedMemberId, nextFollowUpAt: contacts.nextFollowUpAt, archived: contacts.archived,
      })
      .from(contacts)
      .where(and(eq(contacts.orgId, orgId), inArray(contacts.kind, ["customer", "both"]))),
    db.select({
        id: documents.id, contactId: documents.contactId, date: documents.date, netCents: documents.subtotalCents,
        campaignId: documents.marketingCampaignId, promoCodeId: documents.promoCodeId,
      })
      .from(documents)
      .where(and(eq(documents.orgId, orgId), eq(documents.type, "invoice"), eq(documents.isTemplate, false),
        notInArray(documents.status, INVOICE_EXCLUDED), lte(documents.date, to)))
      .orderBy(documents.date, documents.id),
    db.select({
        date: journalEntries.date,
        cents: sql<number>`coalesce(sum(${journalLines.debitCents}), 0) - coalesce(sum(${journalLines.creditCents}), 0)`,
      })
      .from(journalLines)
      .innerJoin(journalEntries, eq(journalLines.entryId, journalEntries.id))
      .innerJoin(accounts, eq(journalLines.accountId, accounts.id))
      .where(and(eq(journalLines.orgId, orgId), eq(accounts.code, MARKETING_ACCOUNT_CODE), lte(journalEntries.date, to)))
      .groupBy(journalEntries.date),
    db.select({
        id: documents.id, type: documents.type, number: documents.number, date: documents.date,
        netCents: documents.subtotalCents, campaignId: documents.marketingCampaignId, contactName: contacts.displayName,
      })
      .from(documents)
      .leftJoin(contacts, eq(documents.contactId, contacts.id))
      .where(and(eq(documents.orgId, orgId), inArray(documents.type, ["bill", "expense"]), eq(documents.isTemplate, false),
        notInArray(documents.status, SPEND_EXCLUDED), isNotNull(documents.marketingCampaignId), lte(documents.date, to))),
    db.select({
        sentAt: campaignRecipients.sentAt, status: campaignRecipients.status, smsCampaignId: campaigns.id, campaignSentAt: campaigns.sentAt,
        // The batch sender writes a marketing_sends row for every text the provider answered.
        logged: sql<boolean>`exists (select 1 from marketing_sends ms where ms.org_id = ${orgId} and ms.sms_campaign_id = ${campaigns.id} and ms.contact_id = ${campaignRecipients.contactId})`,
      })
      .from(campaignRecipients)
      .innerJoin(campaigns, eq(campaignRecipients.campaignId, campaigns.id))
      .where(eq(campaigns.orgId, orgId)),
  ]);

  const [clickRows, signupRows, postRows, followerRows, sendRows, quoteRows, quoteInvoiceRows] = await Promise.all([
    db.select({ date: sql<string>`substr(${trackedLinkClicks.at}, 1, 10)`, linkId: trackedLinkClicks.linkId, source: trackedLinks.source, n: sql<number>`count(*)::int` })
      .from(trackedLinkClicks).innerJoin(trackedLinks, eq(trackedLinks.id, trackedLinkClicks.linkId))
      .where(and(eq(trackedLinkClicks.orgId, orgId), lte(trackedLinkClicks.at, `${to}T23:59:59`)))
      .groupBy(sql`substr(${trackedLinkClicks.at}, 1, 10)`, trackedLinkClicks.linkId, trackedLinks.source),
    db.select({ at: leadFormSubmissions.createdAt, newContact: leadFormSubmissions.newContact, source: contacts.source })
      .from(leadFormSubmissions).leftJoin(contacts, eq(contacts.id, leadFormSubmissions.contactId))
      .where(and(eq(leadFormSubmissions.orgId, orgId), lte(leadFormSubmissions.createdAt, `${to}T23:59:59`))),
    db.select({
        id: socialPosts.id, platform: socialAccounts.platform, postedAt: socialPosts.postedAt, format: socialPosts.format, paid: socialPosts.paid,
        reach: socialPosts.reach, impressions: socialPosts.impressions, views: socialPosts.views, likes: socialPosts.likes, comments: socialPosts.comments,
        shares: socialPosts.shares, saves: socialPosts.saves, linkClicks: socialPosts.linkClicks, leads: socialPosts.leads,
      })
      .from(socialPosts).innerJoin(socialAccounts, eq(socialAccounts.id, socialPosts.accountId))
      .where(and(eq(socialPosts.orgId, orgId), eq(socialPosts.status, "posted"), isNotNull(socialPosts.postedAt), lte(socialPosts.postedAt, `${to}T23:59`))),
    db.select({ accountId: socialFollowerCounts.accountId, platform: socialAccounts.platform, date: socialFollowerCounts.date, followers: socialFollowerCounts.followers })
      .from(socialFollowerCounts).innerJoin(socialAccounts, eq(socialAccounts.id, socialFollowerCounts.accountId))
      .where(and(eq(socialFollowerCounts.orgId, orgId), lte(socialFollowerCounts.date, to))),
    db.select({ date: sql<string>`substr(${marketingSends.sentAt}, 1, 10)`, channel: marketingSends.channel, followup: sql<boolean>`(${marketingSends.sequenceStepId} is not null or ${marketingSends.quoteId} is not null)`, status: marketingSends.status, n: sql<number>`count(*)::int` })
      .from(marketingSends)
      .where(and(eq(marketingSends.orgId, orgId), lte(marketingSends.sentAt, `${to}T23:59:59`), inArray(marketingSends.status, ["sent", "failed"]),
        // SMS-campaign texts are counted in `sms`.
        isNull(marketingSends.smsCampaignId)))
      .groupBy(sql`substr(${marketingSends.sentAt}, 1, 10)`, marketingSends.channel, sql`(${marketingSends.sequenceStepId} is not null or ${marketingSends.quoteId} is not null)`, marketingSends.status),
    db.select({
        id: documents.id, contactId: documents.contactId, date: documents.date, status: documents.status,
        netCents: documents.subtotalCents, campaignId: documents.marketingCampaignId, validUntil: documents.dueDate,
      })
      .from(documents)
      .where(and(eq(documents.orgId, orgId), eq(documents.type, "quote"), eq(documents.isTemplate, false), lte(documents.date, to)))
      .orderBy(documents.date, documents.id),
    // Invoices made from a quote, newest first so the first per quote wins (as on the Deals board).
    db.select({ sourceDocId: documents.sourceDocId, status: documents.status, date: documents.date, netCents: documents.subtotalCents })
      .from(documents)
      .where(and(eq(documents.orgId, orgId), eq(documents.type, "invoice"), eq(documents.isTemplate, false), isNotNull(documents.sourceDocId),
        sql`EXISTS (SELECT 1 FROM documents q WHERE q.id = ${documents.sourceDocId} AND q.org_id = ${orgId} AND q.type = 'quote' AND q.is_template = false)`))
      .orderBy(desc(documents.id)),
  ]);

  const invoices: MkInvoice[] = invoiceRows.map((r) => ({ ...r, netCents: Number(r.netCents) }));
  const firstInvoice = new Map<number, string>();
  for (const inv of invoices) if (inv.contactId && !firstInvoice.has(inv.contactId)) firstInvoice.set(inv.contactId, inv.date);
  const invoiceByQuote = new Map<number, MkQuote["invoice"]>();
  for (const r of quoteInvoiceRows) {
    if (r.sourceDocId === null || invoiceByQuote.has(r.sourceDocId)) continue;
    invoiceByQuote.set(r.sourceDocId, { status: r.status, date: r.date, netCents: Number(r.netCents) });
  }

  return {
    contacts: contactRows.map((c) => ({ ...c, createdAt: c.createdAt.slice(0, 10), source: normalizeSource(c.source) })),
    invoices,
    firstInvoice,
    spendByDay: spendRows.map((r) => ({ date: r.date, cents: Number(r.cents) })),
    spendDocs: spendDocRows.map((r) => ({ ...r, netCents: Number(r.netCents), campaignId: r.campaignId! })),
    sms: smsRows
      .filter((r) => smsReachedProvider({ status: r.status, sentAt: r.sentAt, logged: Boolean(r.logged) }))
      .map((r) => ({ date: (r.sentAt ?? r.campaignSentAt ?? "").slice(0, 10), ok: r.status === "sent", smsCampaignId: r.smsCampaignId }))
      .filter((r) => r.date && r.date <= to),
    clicks: clickRows.map((r) => ({ date: r.date, linkId: r.linkId, source: normalizeSource(r.source), n: Number(r.n) })),
    formSignups: signupRows.map((r) => ({ date: r.at.slice(0, 10), newContact: r.newContact, source: normalizeSource(r.source) })),
    posts: postRows.map((r) => ({ ...r, postedAt: r.postedAt! })),
    followers: followerRows,
    sends: sendRows.flatMap((r) => Array.from({ length: Number(r.n) }, () => ({ date: r.date, channel: r.channel, kind: r.followup ? "followup" as const : "campaign" as const, ok: r.status === "sent" }))),
    quotes: quoteRows.map((r) => ({ ...r, contactId: r.contactId ?? 0, netCents: Number(r.netCents), invoice: invoiceByQuote.get(r.id) ?? null })),
  };
}

/**
 * Did this campaign text go to the SMS provider, so it counts as attempted?
 * `sent` and `sending` did, and so did `unknown` (no answer: it may have
 * arrived). A `failed` row did only if the provider answered, which the batch
 * sender records as a marketing_sends row (`logged`); rows it failed before
 * sending (opted out or removed since the start, too long for this contact)
 * have none. The old one-shot sender wrote no marketing_sends rows, but it
 * called the provider for every row and left failed ones with no sent_at, so
 * those count. `pending` hasn't gone yet.
 */
export function smsReachedProvider(r: { status: string; sentAt: string | null; logged: boolean }): boolean {
  if (r.status === "sent" || r.status === "sending" || r.status === "unknown") return true;
  if (r.status === "failed") return r.logged || r.sentAt === null;
  return false;
}

// ── Snapshot for one period ─────────────────────────────────────────────────

export interface MarketingSnapshot {
  days: number;
  newLeads: number;
  leadsWithSource: number;
  /** Leads created in the period who had bought by its end. */
  convertedLeads: number;
  newCustomers: number;
  /** Median days from contact created to first invoice, for this period's new customers. */
  medianDaysToFirstPurchase: number | null;
  newCustomerRevenueCents: number;
  returningRevenueCents: number;
  /** Every invoice in the period, including sales with no customer on them. */
  revenueCents: number;
  firstOrderTotalCents: number;
  invoiceCount: number;
  activeCustomers: number;
  /** Active customers who had bought before the period. */
  returningCustomers: number;
  /** Bought in the same-length window before, and again in this one. */
  priorBuyers: number;
  retainedBuyers: number;
  /** Had bought by period end, but not in the 90 days to it. */
  lapsedCustomers: number;
  everBuyers: number;
  lifetimeRevenueCents: number;
  spendCents: number;
  smsAttempted: number;
  smsDelivered: number;
  linkClicks: number;
  formSignups: number;
  formNewLeads: number;
  postsPublished: number;
  /** Reach (or views, or impressions) of posts published in the period that have numbers. */
  socialReach: number;
  socialEngagements: number;
  /** Net follower change across accounts with a count before and in the period; null without data. */
  followerGrowth: number | null;
  emailsSent: number;
  followUpsSent: number;
}

const inRange = (d: string, r: Range) => d >= r.from && d <= r.to;

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function marketingSnapshot(data: MarketingData, range: Range): MarketingSnapshot {
  const days = daysBetween(range.from, range.to);
  const prior: Range = { from: addDays(range.from, -days), to: addDays(range.from, -1) };
  const lapseCutoff = addDays(range.to, -90);

  const leads = data.contacts.filter((c) => inRange(c.createdAt, range));
  const convertedLeads = leads.filter((c) => {
    const f = data.firstInvoice.get(c.id);
    return f !== undefined && f <= range.to;
  }).length;
  const createdOn = new Map(data.contacts.map((c) => [c.id, c.createdAt]));

  let newCustomerRevenueCents = 0, returningRevenueCents = 0, revenueCents = 0, firstOrderTotalCents = 0, invoiceCount = 0, lifetimeRevenueCents = 0;
  const active = new Set<number>(), returning = new Set<number>(), priorSet = new Set<number>(), newCust = new Set<number>();
  const lastBuy = new Map<number, string>();
  const firstOrderCounted = new Set<number>();

  for (const inv of data.invoices) {
    if (inv.date > range.to) break;
    lifetimeRevenueCents += inv.netCents;
    if (inRange(inv.date, range)) revenueCents += inv.netCents;
    if (!inv.contactId) continue;
    lastBuy.set(inv.contactId, inv.date);
    if (inRange(inv.date, prior)) priorSet.add(inv.contactId);
    if (!inRange(inv.date, range)) continue;
    invoiceCount++;
    active.add(inv.contactId);
    const first = data.firstInvoice.get(inv.contactId)!;
    if (first >= range.from) {
      newCust.add(inv.contactId);
      newCustomerRevenueCents += inv.netCents;
      if (!firstOrderCounted.has(inv.contactId)) {
        firstOrderCounted.add(inv.contactId);
        firstOrderTotalCents += inv.netCents;
      }
    } else {
      returning.add(inv.contactId);
      returningRevenueCents += inv.netCents;
    }
  }

  const waits: number[] = [];
  for (const id of newCust) {
    const created = createdOn.get(id);
    const first = data.firstInvoice.get(id)!;
    // Contacts imported after their first sale would give a negative wait: skip them.
    if (created && created <= first) waits.push(daysBetween(created, first) - 1);
  }

  let retainedBuyers = 0;
  for (const id of priorSet) if (active.has(id)) retainedBuyers++;
  let lapsedCustomers = 0;
  for (const d of lastBuy.values()) if (d < lapseCutoff) lapsedCustomers++;

  const spendCents = data.spendByDay.reduce((s, r) => (inRange(r.date, range) ? s + r.cents : s), 0);
  const sms = data.sms.filter((r) => inRange(r.date, range));
  const posts = data.posts.filter((p) => inRange(p.postedAt.slice(0, 10), range));
  const measured = posts.filter(hasMetrics);
  const signups = data.formSignups.filter((r) => inRange(r.date, range));
  const sends = data.sends.filter((r) => r.ok && inRange(r.date, range));

  return {
    days,
    newLeads: leads.length,
    leadsWithSource: leads.filter((c) => c.source !== null).length,
    convertedLeads,
    newCustomers: newCust.size,
    medianDaysToFirstPurchase: median(waits),
    newCustomerRevenueCents,
    returningRevenueCents,
    revenueCents,
    firstOrderTotalCents,
    invoiceCount,
    activeCustomers: active.size,
    returningCustomers: returning.size,
    priorBuyers: priorSet.size,
    retainedBuyers,
    lapsedCustomers,
    everBuyers: lastBuy.size,
    lifetimeRevenueCents,
    spendCents,
    smsAttempted: sms.length,
    smsDelivered: sms.filter((r) => r.ok).length,
    linkClicks: data.clicks.reduce((n, r) => (inRange(r.date, range) ? n + r.n : n), 0),
    formSignups: signups.length,
    formNewLeads: signups.filter((r) => r.newContact).length,
    postsPublished: posts.length,
    socialReach: measured.reduce((n, p) => n + (p.reach || p.views || p.impressions || 0), 0),
    socialEngagements: measured.reduce((n, p) => n + engagements(p), 0),
    followerGrowth: netFollowerGrowth(data.followers, range),
    emailsSent: sends.filter((r) => r.channel === "email" && r.kind === "campaign").length,
    followUpsSent: sends.filter((r) => r.kind === "followup").length,
  };
}

/** Sum over accounts of (last count in range − last count before it); accounts without both are left out. */
export function netFollowerGrowth(counts: MarketingData["followers"], range: Range): number | null {
  const byAccount = new Map<number, { date: string; followers: number }[]>();
  for (const c of counts) byAccount.set(c.accountId, [...(byAccount.get(c.accountId) ?? []), c]);
  let total: number | null = null;
  for (const list of byAccount.values()) {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    const start = sorted.filter((c) => c.date < range.from).at(-1) ?? sorted.find((c) => inRange(c.date, range));
    const end = sorted.filter((c) => inRange(c.date, range)).at(-1);
    if (!start || !end || start === end) continue;
    total = (total ?? 0) + (end.followers - start.followers);
  }
  return total;
}

export function monthlyMarketingSnapshots(data: MarketingData, to: string, count = 12) {
  return monthRanges(to, count).map((m) => ({ ...m, snapshot: marketingSnapshot(data, m.range) }));
}

// ── KPI library ─────────────────────────────────────────────────────────────

const div = (n: number, d: number) => (d !== 0 ? n / d : null);
const pct = (v: number | null) => (v === null ? null : v * 100);
const cac = (s: MarketingSnapshot) => div(s.spendCents, s.newCustomers);
const revenuePerCustomer = (s: MarketingSnapshot) => div(s.lifetimeRevenueCents, s.everBuyers);

export const MARKETING_KPI_GROUPS = ["Leads & acquisition", "Revenue & return", "Retention & loyalty", "Social & lead capture", "Messaging"] as const;

type MDef = KpiDef<MarketingSnapshot>;

export const MARKETING_KPIS: MDef[] = [
  // Leads & acquisition
  { key: "new-leads", group: "Leads & acquisition", name: "New leads", formula: "Customer contacts added in the period", unit: "count", upIsGood: true, value: (s) => s.newLeads },
  { key: "source-known", group: "Leads & acquisition", name: "Leads with a known source", formula: "New leads with “How did they hear about us?” filled ÷ new leads × 100", unit: "pct", upIsGood: true, value: (s) => pct(div(s.leadsWithSource, s.newLeads)) },
  { key: "new-customers", group: "Leads & acquisition", name: "New customers", formula: "Customers whose first invoice falls in the period", unit: "count", upIsGood: true, value: (s) => s.newCustomers },
  { key: "lead-conversion", group: "Leads & acquisition", name: "Lead-to-customer rate", formula: "New leads who bought by period end ÷ new leads × 100", unit: "pct", upIsGood: true, value: (s) => pct(div(s.convertedLeads, s.newLeads)) },
  { key: "days-to-first-purchase", group: "Leads & acquisition", name: "Days to first purchase", formula: "Median days from contact added to first invoice, for new customers", unit: "days", upIsGood: false, value: (s) => s.medianDaysToFirstPurchase },
  { key: "cost-per-lead", group: "Leads & acquisition", name: "Cost per lead", formula: "Marketing spend ÷ new leads", unit: "money", upIsGood: false, financial: true, value: (s) => div(s.spendCents, s.newLeads) },
  { key: "cac", group: "Leads & acquisition", name: "Cost per new customer (CAC)", formula: "Marketing spend ÷ new customers", unit: "money", upIsGood: false, financial: true, value: cac },

  // Revenue & return
  { key: "marketing-spend", group: "Revenue & return", name: "Marketing spend", formula: `Net movement on Marketing & Advertising (${MARKETING_ACCOUNT_CODE})`, unit: "money", upIsGood: null, financial: true, value: (s) => s.spendCents },
  { key: "new-customer-revenue", group: "Revenue & return", name: "Revenue from new customers", formula: "Invoices (net of VAT) from customers who first bought in the period", unit: "money", upIsGood: true, financial: true, value: (s) => s.newCustomerRevenueCents },
  { key: "returning-revenue", group: "Revenue & return", name: "Revenue from returning customers", formula: "Invoices (net of VAT) from customers who had bought before", unit: "money", upIsGood: true, financial: true, value: (s) => s.returningRevenueCents },
  { key: "first-order-value", group: "Revenue & return", name: "Average first order", formula: "New customers' first invoices (net of VAT) ÷ new customers", unit: "money", upIsGood: true, financial: true, value: (s) => div(s.firstOrderTotalCents, s.newCustomers) },
  { key: "spend-share", group: "Revenue & return", name: "Marketing spend % of revenue", formula: "Marketing spend ÷ invoice revenue (net of VAT) × 100", unit: "pct", upIsGood: false, financial: true, value: (s) => pct(div(s.spendCents, s.revenueCents)) },
  { key: "return-on-spend", group: "Revenue & return", name: "New-customer revenue per shilling spent", formula: "Revenue from new customers ÷ marketing spend", unit: "ratio", upIsGood: true, financial: true, value: (s) => div(s.newCustomerRevenueCents, s.spendCents) },

  // Retention & loyalty
  { key: "active-customers", group: "Retention & loyalty", name: "Customers who bought", formula: "Customers with at least one invoice in the period", unit: "count", upIsGood: true, value: (s) => s.activeCustomers },
  { key: "returning-share", group: "Retention & loyalty", name: "Repeat customers", formula: "Customers who bought and had bought before ÷ customers who bought × 100", unit: "pct", upIsGood: true, value: (s) => pct(div(s.returningCustomers, s.activeCustomers)) },
  { key: "retention-rate", group: "Retention & loyalty", name: "Customer retention", formula: "Customers from the same-length window before who bought again ÷ those customers × 100", unit: "pct", upIsGood: true, value: (s) => pct(div(s.retainedBuyers, s.priorBuyers)) },
  { key: "purchase-frequency", group: "Retention & loyalty", name: "Invoices per customer", formula: "Invoices ÷ customers who bought", unit: "ratio", upIsGood: true, value: (s) => div(s.invoiceCount, s.activeCustomers) },
  { key: "lapsed-customers", group: "Retention & loyalty", name: "Lapsed customers", formula: "Customers with no invoice in the 90 days to period end", unit: "count", upIsGood: false, value: (s) => s.lapsedCustomers },
  { key: "revenue-per-customer", group: "Retention & loyalty", name: "Lifetime revenue per customer", formula: "All invoices to period end (net of VAT) ÷ customers who have ever bought", unit: "money", upIsGood: true, financial: true, value: revenuePerCustomer },
  { key: "ltv-cac", group: "Retention & loyalty", name: "Lifetime value to CAC", formula: "Lifetime revenue per customer ÷ cost per new customer (3 or more is healthy)", unit: "ratio", upIsGood: true, financial: true, value: (s) => { const c = cac(s); const v = revenuePerCustomer(s); return c && v !== null ? v / c : null; } },

  // Messaging
  // Social & lead capture
  { key: "link-clicks", group: "Social & lead capture", name: "Tracked link clicks", formula: "Clicks on your tracked links and QR codes (link previews and crawlers left out)", unit: "count", upIsGood: true, value: (s) => s.linkClicks },
  { key: "form-signups", group: "Social & lead capture", name: "Form sign-ups", formula: "Lead forms submitted (existing contacts included)", unit: "count", upIsGood: true, value: (s) => s.formSignups },
  { key: "form-new-leads", group: "Social & lead capture", name: "New leads from forms", formula: "Form sign-ups that created a new contact", unit: "count", upIsGood: true, value: (s) => s.formNewLeads },
  { key: "posts-published", group: "Social & lead capture", name: "Posts published", formula: "Social posts marked posted in the period", unit: "count", upIsGood: null, value: (s) => s.postsPublished },
  { key: "social-reach", group: "Social & lead capture", name: "Social reach", formula: "Reach (or views, or impressions) of posts published in the period, as entered or imported", unit: "count", upIsGood: true, value: (s) => s.socialReach },
  { key: "engagement-rate", group: "Social & lead capture", name: "Engagement rate", formula: "Likes, comments, shares and saves ÷ reach × 100, for posts with numbers", unit: "pct", upIsGood: true, value: (s) => pct(div(s.socialEngagements, s.socialReach)) },
  { key: "follower-growth", group: "Social & lead capture", name: "Follower growth", formula: "Net new followers across accounts with counts recorded", unit: "count", upIsGood: true, value: (s) => s.followerGrowth },

  // Messaging
  { key: "emails-sent", group: "Messaging", name: "Marketing emails sent", formula: "Email campaign messages accepted by the mail service", unit: "count", upIsGood: null, value: (s) => s.emailsSent },
  { key: "follow-ups-sent", group: "Messaging", name: "Follow-up messages sent", formula: "Follow-up sequence emails and SMS, plus quote follow-up texts, sent", unit: "count", upIsGood: null, value: (s) => s.followUpsSent },
  { key: "sms-sent", group: "Messaging", name: "Campaign SMS sent", formula: "Bulk-SMS messages attempted in the period", unit: "count", upIsGood: null, value: (s) => s.smsAttempted },
  { key: "sms-delivery", group: "Messaging", name: "SMS delivery rate", formula: "Accepted by the SMS provider ÷ attempted × 100", unit: "pct", upIsGood: true, value: (s) => pct(div(s.smsDelivered, s.smsAttempted)) },
];

export const marketingKpiByKey = (key: string) => MARKETING_KPIS.find((k) => k.key === key);

// ── Customer segments (recency × frequency) ─────────────────────────────────

export const SEGMENTS = [
  { key: "champions", name: "Champions", rule: "Bought in the last 30 days, 3 or more orders", action: "Thank them, ask for a review or a referral" },
  { key: "loyal", name: "Loyal", rule: "Bought in the last 90 days, 3 or more orders", action: "Early access, loyalty perks" },
  { key: "new", name: "New", rule: "First and only order in the last 30 days", action: "Welcome message, second-order offer" },
  { key: "promising", name: "Promising", rule: "Bought in the last 90 days, 1–2 orders", action: "Nudge towards a repeat order" },
  { key: "at_risk", name: "At risk", rule: "Last order 3–6 months ago, 2 or more orders", action: "Win-back offer before they go" },
  { key: "needs_attention", name: "Needs attention", rule: "Last order 3–6 months ago, 1 order", action: "Check in, ask what they need" },
  { key: "lapsed", name: "Lapsed", rule: "Last order 6–12 months ago", action: "Win-back code" },
  { key: "lost", name: "Lost", rule: "No order for over a year", action: "One last offer, then stop" },
  { key: "never_bought", name: "Never bought", rule: "Customer contacts with no invoice yet", action: "Follow up the lead" },
] as const;
export type SegmentKey = (typeof SEGMENTS)[number]["key"];
export const WIN_BACK: SegmentKey[] = ["at_risk", "needs_attention", "lapsed"];

export interface SegmentMember {
  contact: MkContact;
  segment: SegmentKey;
  orders: number;
  lastOrder: string | null;
  firstOrder: string | null;
  daysSinceLast: number | null;
  revenueCents: number;
  /** Top 20% of buyers by revenue = high, bottom 20% = low. */
  valueTier: "high" | "mid" | "low" | null;
}

export function segmentCustomers(data: MarketingData, asOf: string): SegmentMember[] {
  const stats = new Map<number, { orders: number; last: string; revenue: number }>();
  for (const inv of data.invoices) {
    if (!inv.contactId || inv.date > asOf) continue;
    const s = stats.get(inv.contactId) ?? { orders: 0, last: inv.date, revenue: 0 };
    s.orders++;
    s.last = inv.date > s.last ? inv.date : s.last;
    s.revenue += inv.netCents;
    stats.set(inv.contactId, s);
  }
  const revenues = [...stats.values()].map((s) => s.revenue).sort((a, b) => a - b);
  const q = (p: number) => revenues[Math.min(revenues.length - 1, Math.floor(p * revenues.length))];
  const hi = revenues.length ? q(0.8) : 0, lo = revenues.length ? q(0.2) : 0;

  const out: SegmentMember[] = [];
  for (const c of data.contacts) {
    if (c.archived) continue;
    const s = stats.get(c.id);
    if (!s) {
      out.push({ contact: c, segment: "never_bought", orders: 0, lastOrder: null, firstOrder: null, daysSinceLast: null, revenueCents: 0, valueTier: null });
      continue;
    }
    const since = daysBetween(s.last, asOf) - 1;
    const first = data.firstInvoice.get(c.id) ?? null;
    let segment: SegmentKey;
    if (since <= 30 && s.orders >= 3) segment = "champions";
    else if (since <= 90 && s.orders >= 3) segment = "loyal";
    else if (since <= 30 && s.orders === 1) segment = "new";
    else if (since <= 90) segment = "promising";
    else if (since <= 180) segment = s.orders >= 2 ? "at_risk" : "needs_attention";
    else if (since <= 365) segment = "lapsed";
    else segment = "lost";
    const valueTier = revenues.length < 5 ? null : s.revenue >= hi ? "high" : s.revenue <= lo ? "low" : "mid";
    out.push({ contact: c, segment, orders: s.orders, lastOrder: s.last, firstOrder: first, daysSinceLast: since, revenueCents: s.revenue, valueTier });
  }
  return out;
}

// ── Quotes ──────────────────────────────────────────────────────────────────

export interface QuoteFigures {
  /** Live quotes dated in the range: not drafts, and not void or merged into another quote. */
  quotesSent: number;
  /** The Deals board's "Quote sent" column as of the range's last day. */
  openQuoteCents: number;
  /** Issued invoices made from quotes, dated in the range (net of VAT). */
  wonFromQuotesCents: number;
}

/** Invoice statuses that count as issued (as on the Deals board). */
const ISSUED_INVOICE = new Set(["open", "partial", "paid", "closed"]);

/** The Deals board's view of a quote, for its column and attribution rules. */
function asBoardQuote(q: MkQuote): BoardQuote {
  return {
    id: q.id, number: "", contactId: q.contactId, contactName: "", date: q.date, validUntil: q.validUntil, status: q.status,
    decidedAt: null, netCents: q.netCents, campaignId: q.campaignId, ownerIds: [],
    invoice: q.invoice && { id: 0, number: "", status: q.invoice.status, date: q.invoice.date, netCents: q.invoice.netCents, totalCents: 0, paidCents: 0 },
  };
}

/** What one quote adds to a channel's or campaign's quote figures. */
function quoteFigures(q: MkQuote, range: Range): QuoteFigures {
  // A merged quote lives on as the combined quote, so only that one counts.
  const sent = LIVE_QUOTE.has(q.status) && inRange(q.date, range);
  const open = q.date <= range.to && quoteColumn(asBoardQuote(q), range.to)?.column === "sent";
  const won = q.invoice !== null && ISSUED_INVOICE.has(q.invoice.status) && inRange(q.invoice.date, range);
  return { quotesSent: sent ? 1 : 0, openQuoteCents: open ? q.netCents : 0, wonFromQuotesCents: won ? q.invoice!.netCents : 0 };
}

function addFigures(into: QuoteFigures, add: QuoteFigures) {
  into.quotesSent += add.quotesSent;
  into.openQuoteCents += add.openQuoteCents;
  into.wonFromQuotesCents += add.wonFromQuotesCents;
}

/** Quote figures for a set of quotes over a range. */
export function quoteResults(quotes: MkQuote[], range: Range): QuoteFigures {
  const out: QuoteFigures = { quotesSent: 0, openQuoteCents: 0, wonFromQuotesCents: 0 };
  for (const q of quotes) addFigures(out, quoteFigures(q, range));
  return out;
}

/**
 * Adds each quote's figures to the row `key` picks for it. The channel is
 * always the customer's source; the campaign is the quote's own, else the
 * customer's (the Deals board's attribution).
 */
export function addQuoteFigures(
  quotes: MkQuote[], contacts: MkContact[], range: Range,
  key: (a: { source: LeadSource | null; campaignId: number | null }) => QuoteFigures | null,
) {
  const byId = new Map(contacts.map((c) => [c.id, c]));
  for (const q of quotes) {
    const f = quoteFigures(q, range);
    if (!f.quotesSent && !f.openQuoteCents && !f.wonFromQuotesCents) continue;
    const c = byId.get(q.contactId);
    const a = attribution(asBoardQuote(q), { source: c?.source ?? null, campaignId: c?.campaignId ?? null });
    const row = key({ source: (a.source as LeadSource | null), campaignId: a.campaignId });
    if (row) addFigures(row, f);
  }
}

// ── Campaign results ────────────────────────────────────────────────────────

export interface CampaignResult extends QuoteFigures {
  campaignId: number;
  leads: number;
  /** Leads credited to the campaign who have bought since. */
  customersWon: number;
  spendCents: number;
  /** Invoices from the campaign's leads, plus invoices tagged with it or with one of its promo codes. */
  revenueCents: number;
  revenueFromLeadsCents: number;
  revenueFromTagsCents: number;
  attributedInvoices: number;
  smsSent: number;
}

/**
 * Results for every campaign in one pass, all time up to `asOf` (the day the
 * data was loaded to). `promoCampaign` maps promo code id → its campaign.
 */
export function campaignResults(
  data: MarketingData, promoCampaign: Map<number, number | null>, smsToCampaign: Map<number, number | null>, asOf: string,
): Map<number, CampaignResult> {
  const out = new Map<number, CampaignResult>();
  const get = (id: number) => {
    let r = out.get(id);
    if (!r) out.set(id, (r = {
      campaignId: id, leads: 0, customersWon: 0, spendCents: 0, revenueCents: 0, revenueFromLeadsCents: 0, revenueFromTagsCents: 0, attributedInvoices: 0, smsSent: 0,
      quotesSent: 0, openQuoteCents: 0, wonFromQuotesCents: 0,
    }));
    return r;
  };
  const leadCampaign = new Map<number, number>();
  for (const c of data.contacts) {
    if (!c.campaignId) continue;
    leadCampaign.set(c.id, c.campaignId);
    const r = get(c.campaignId);
    r.leads++;
    if (data.firstInvoice.has(c.id)) r.customersWon++;
  }
  for (const inv of data.invoices) {
    const viaLead = inv.contactId ? leadCampaign.get(inv.contactId) : undefined;
    const viaTag = inv.campaignId ?? (inv.promoCodeId ? promoCampaign.get(inv.promoCodeId) ?? null : null);
    // An invoice credits one campaign: its own tag wins over the customer's first touch.
    const credited = viaTag ?? viaLead;
    if (!credited) continue;
    const r = get(credited);
    r.revenueCents += inv.netCents;
    r.attributedInvoices++;
    if (viaTag) r.revenueFromTagsCents += inv.netCents;
    else r.revenueFromLeadsCents += inv.netCents;
  }
  for (const d of data.spendDocs) get(d.campaignId).spendCents += d.netCents;
  for (const s of data.sms) {
    const mc = smsToCampaign.get(s.smsCampaignId);
    if (mc && s.ok) get(mc).smsSent++;
  }
  addQuoteFigures(data.quotes, data.contacts, { from: "0000-01-01", to: asOf }, (a) => (a.campaignId ? get(a.campaignId) : null));
  return out;
}

/** Promo-code redemptions: invoices using each code and their net value. */
export function promoResults(data: MarketingData): Map<number, { invoices: number; revenueCents: number; customers: number }> {
  const out = new Map<number, { invoices: number; revenueCents: number; customers: Set<number> }>();
  for (const inv of data.invoices) {
    if (!inv.promoCodeId) continue;
    const r = out.get(inv.promoCodeId) ?? { invoices: 0, revenueCents: 0, customers: new Set<number>() };
    r.invoices++;
    r.revenueCents += inv.netCents;
    if (inv.contactId) r.customers.add(inv.contactId);
    out.set(inv.promoCodeId, r);
  }
  return new Map([...out].map(([k, v]) => [k, { invoices: v.invoices, revenueCents: v.revenueCents, customers: v.customers.size }]));
}

/** Lookups `campaignResults` needs: promo code → campaign, SMS blast → campaign. */
export async function campaignLinks() {
  const orgId = currentOrgId();
  const [pcs, sms, mcs] = await Promise.all([
    db.select({ id: promoCodes.id, campaignId: promoCodes.marketingCampaignId }).from(promoCodes).where(eq(promoCodes.orgId, orgId)),
    db.select({ id: campaigns.id, campaignId: campaigns.marketingCampaignId }).from(campaigns).where(eq(campaigns.orgId, orgId)),
    db.select().from(marketingCampaigns).where(eq(marketingCampaigns.orgId, orgId)),
  ]);
  return {
    promoCampaign: new Map(pcs.map((p) => [p.id, p.campaignId])),
    smsToCampaign: new Map(sms.map((s) => [s.id, s.campaignId])),
    campaigns: mcs,
  };
}

// ── Leads by source ─────────────────────────────────────────────────────────

export function sourceBreakdown(data: MarketingData, range: Range) {
  const rows = new Map<string, { source: string; leads: number; customers: number; revenueCents: number }>();
  const get = (k: string) => {
    let r = rows.get(k);
    if (!r) rows.set(k, (r = { source: k, leads: 0, customers: 0, revenueCents: 0 }));
    return r;
  };
  const sourceOf = new Map(data.contacts.map((c) => [c.id, c.source ?? "Not known"]));
  for (const c of data.contacts) if (inRange(c.createdAt, range)) get(c.source ?? "Not known").leads++;
  for (const [id, first] of data.firstInvoice) if (inRange(first, range) && sourceOf.has(id)) get(sourceOf.get(id)!).customers++;
  for (const inv of data.invoices) {
    if (!inv.contactId || !inRange(inv.date, range) || !sourceOf.has(inv.contactId)) continue;
    get(sourceOf.get(inv.contactId)!).revenueCents += inv.netCents;
  }
  return [...rows.values()].sort((a, b) => b.revenueCents - a.revenueCents || b.customers - a.customers || b.leads - a.leads);
}
