/**
 * Channel report: for each lead source (Instagram, Referral, Walk-in…),
 * what it brought in and what it cost, side by side. Pure.
 */
import { LEAD_SOURCES, type LeadSource } from "./marketing";
import { PLATFORM_SOURCE, addQuoteFigures, netFollowerGrowth, type MarketingData } from "./marketing-data";
import { engagements, hasMetrics } from "./social";
import type { Range } from "./kpis";

export interface ChannelRow {
  source: LeadSource | "Not recorded";
  leads: number;
  newCustomers: number;
  /** New leads in the period who bought by its end ÷ new leads. */
  conversion: number | null;
  /** Invoices in the period from customers who came from this source. */
  revenueCents: number;
  /** Bills and expenses tagged to campaigns whose main channel is this source. */
  spendCents: number;
  costPerCustomerCents: number | null;
  clicks: number;
  formSignups: number;
  posts: number;
  reach: number;
  engagementRate: number | null;
  followerGrowth: number | null;
  /** Live quotes (not draft, void or merged) dated in the period, for this source's customers. */
  quotesSent: number;
  /** Value of their quotes still in "Quote sent" on the period's last day. */
  openQuoteCents: number;
  /** Issued invoices made from their quotes, dated in the period. */
  wonFromQuotesCents: number;
}

const inRange = (d: string, r: Range) => d >= r.from && d <= r.to;

export function channelReport(data: MarketingData, range: Range, campaignChannel: Map<number, string | null>): ChannelRow[] {
  const sourceOf = new Map(data.contacts.map((c) => [c.id, c.source]));
  const rows = new Map<ChannelRow["source"], ChannelRow>();
  const row = (s: LeadSource | null): ChannelRow => {
    const key = s ?? "Not recorded";
    let r = rows.get(key);
    if (!r) {
      r = { source: key, leads: 0, newCustomers: 0, conversion: null, revenueCents: 0, spendCents: 0, costPerCustomerCents: null, clicks: 0, formSignups: 0, posts: 0, reach: 0, engagementRate: null, followerGrowth: null,
        quotesSent: 0, openQuoteCents: 0, wonFromQuotesCents: 0 };
      rows.set(key, r);
    }
    return r;
  };
  const converted = new Map<ChannelRow["source"], number>();

  for (const c of data.contacts) {
    if (!inRange(c.createdAt, range)) continue;
    const r = row(c.source);
    r.leads++;
    const f = data.firstInvoice.get(c.id);
    if (f !== undefined && f <= range.to) converted.set(r.source, (converted.get(r.source) ?? 0) + 1);
  }
  for (const [id, first] of data.firstInvoice) if (inRange(first, range)) row(sourceOf.get(id) ?? null).newCustomers++;
  for (const inv of data.invoices) {
    if (inv.date > range.to) break;
    if (inv.contactId && inRange(inv.date, range)) row(sourceOf.get(inv.contactId) ?? null).revenueCents += inv.netCents;
  }
  for (const d of data.spendDocs) {
    if (!inRange(d.date, range)) continue;
    const ch = campaignChannel.get(d.campaignId);
    const src = (LEAD_SOURCES as readonly string[]).includes(ch ?? "") ? (ch as LeadSource) : null;
    row(src).spendCents += d.netCents;
  }
  for (const c of data.clicks) if (inRange(c.date, range)) row(c.source).clicks += c.n;
  for (const s of data.formSignups) if (inRange(s.date, range)) row(s.source).formSignups++;

  const eng = new Map<LeadSource, { e: number; reach: number }>();
  for (const p of data.posts) {
    if (!inRange(p.postedAt.slice(0, 10), range)) continue;
    const src = PLATFORM_SOURCE[p.platform] ?? "Other";
    const r = row(src);
    r.posts++;
    if (hasMetrics(p)) {
      const reach = p.reach || p.views || p.impressions || 0;
      r.reach += reach;
      const acc = eng.get(src) ?? { e: 0, reach: 0 };
      eng.set(src, { e: acc.e + engagements(p), reach: acc.reach + reach });
    }
  }
  for (const [src, v] of eng) row(src).engagementRate = v.reach ? v.e / v.reach : null;
  const platforms = new Set(data.followers.map((f) => f.platform));
  for (const pl of platforms) {
    const g = netFollowerGrowth(data.followers.filter((f) => f.platform === pl), range);
    if (g === null) continue;
    const r = row(PLATFORM_SOURCE[pl] ?? "Other");
    r.followerGrowth = (r.followerGrowth ?? 0) + g;
  }

  addQuoteFigures(data.quotes, data.contacts, range, (a) => row(a.source));

  for (const r of rows.values()) {
    r.conversion = r.leads ? (converted.get(r.source) ?? 0) / r.leads : null;
    r.costPerCustomerCents = r.spendCents && r.newCustomers ? Math.round(r.spendCents / r.newCustomers) : null;
  }
  const order = (s: ChannelRow["source"]) => (s === "Not recorded" ? 1e9 : s === "Other" ? 1e8 : 0);
  return [...rows.values()]
    .filter((r) => r.leads || r.newCustomers || r.revenueCents || r.spendCents || r.clicks || r.formSignups || r.posts || r.followerGrowth || r.quotesSent || r.openQuoteCents || r.wonFromQuotesCents)
    .sort((a, b) => order(a.source) - order(b.source) || b.newCustomers - a.newCustomers || b.leads - a.leads || b.revenueCents - a.revenueCents);
}
