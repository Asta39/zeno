/**
 * Lead capture: tracked links, link-in-bio and public lead forms.
 * Pure helpers (no database), so they can be unit tested.
 */
import { normalizeSource } from "@/lib/marketing";

export const LINK_MEDIUMS = [
  { key: "bio", label: "Link in bio" },
  { key: "post", label: "Post or caption" },
  { key: "story", label: "Story" },
  { key: "ad", label: "Paid ad" },
  { key: "qr", label: "QR code (poster, flyer, packaging)" },
  { key: "sms", label: "SMS" },
  { key: "email", label: "Email" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "influencer", label: "Creator / influencer" },
  { key: "other", label: "Other" },
] as const;
export const mediumLabel = (k: string | null | undefined) => LINK_MEDIUMS.find((m) => m.key === k)?.label ?? "—";

const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i: easy to read off a poster

export function randomCode(len = 7, rand: () => number = Math.random): string {
  let s = "";
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return s;
}

/** Codes people may choose themselves: short, readable, URL-safe. */
export function cleanCustomCode(raw: string): string | null {
  const c = raw.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  return /^[a-z0-9][a-z0-9-]{2,31}$/.test(c) ? c : null;
}

export function slugify(name: string, fallback = "form"): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || fallback;
}

/**
 * Where a tracked link may send people: an https/http web address, or one of
 * this org's own public pages (/p/<slug>/…). Never javascript:, data: etc.
 */
const ownPage = (path: string, orgSlug: string | null) => !!orgSlug && (path === `/p/${orgSlug}` || path.startsWith(`/p/${orgSlug}/`));

/**
 * Where a tracked link may send people: any web address, or one of this org's
 * own public pages. A full address of our own page (what "Copy link" gives) is
 * stored as its path, so clicks carry `ref=` and sign-ups are credited to the
 * link. `ownHosts` are the hosts this app is served from.
 */
export function validateDestination(raw: string, orgSlug: string | null, ownHosts: string[] = []): string {
  const d = raw.trim();
  if (ownPage(d, orgSlug)) return d;
  let url: URL;
  try {
    url = new URL(d);
  } catch {
    throw new Error("Enter a full web address starting with https://");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Links must start with https://");
  if (ownHosts.includes(url.hostname) && ownPage(url.pathname.replace(/\/+$/, ""), orgSlug)) {
    url.searchParams.delete("ref");
    return url.pathname.replace(/\/+$/, "") + url.search;
  }
  if (!url.hostname.includes(".")) throw new Error("That doesn't look like a web address");
  return url.toString();
}

export const isInternal = (dest: string) => dest.startsWith("/");

const utmSlug = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/**
 * The address a click is sent on to. Our own pages get `ref=<code>` so a
 * sign-up can be traced to the link; other sites get standard UTM tags (only
 * where the link doesn't already set them) so their analytics see the source.
 */
export function redirectTarget(link: { code: string; destination: string; source: string | null; medium: string | null; campaignName?: string | null }, origin: string): string {
  if (isInternal(link.destination)) {
    const url = new URL(link.destination, origin);
    url.searchParams.set("ref", link.code);
    return url.toString();
  }
  const url = new URL(link.destination);
  const set = (k: string, v: string) => { if (v && !url.searchParams.has(k)) url.searchParams.set(k, v); };
  set("utm_source", utmSlug(link.source) || "zeno");
  set("utm_medium", utmSlug(link.medium) || "link");
  set("utm_campaign", utmSlug(link.campaignName));
  return url.toString();
}

/** Link-preview fetchers and crawlers: don't count them as people clicking. */
export function isBot(ua: string | null | undefined): boolean {
  if (!ua) return true;
  return /bot|crawl|spider|slurp|preview|facebookexternalhit|facebookcatalog|whatsapp|telegram|skype|discord|slack|embedly|vkshare|pinterest|quora link|headless|lighthouse|curl|wget|python-requests|axios|node-fetch/i.test(ua);
}

export const deviceOf = (ua: string | null | undefined): "mobile" | "desktop" =>
  /mobile|android|iphone|ipad|ipod|opera mini|iemobile/i.test(ua ?? "") ? "mobile" : "desktop";

export function referrerHost(ref: string | null | undefined): string | null {
  if (!ref) return null;
  try {
    return new URL(ref).hostname.replace(/^www\.|^m\.|^l\./, "") || null;
  } catch {
    return null;
  }
}

/** Kenyan mobile numbers in any common shape → 2547XXXXXXXX / 2541XXXXXXXX. */
export function cleanKePhone(raw: string): string | null {
  const d = raw.replace(/[^\d+]/g, "").replace(/^\+/, "");
  if (/^0[17]\d{8}$/.test(d)) return `254${d.slice(1)}`;
  if (/^[17]\d{8}$/.test(d)) return `254${d}`;
  if (/^254[17]\d{8}$/.test(d)) return d;
  return null;
}

export const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

export interface Attribution {
  source: string | null;
  sourceDetail: string;
  campaignId: number | null;
}

/**
 * Decide how a form sign-up is credited. "How did you hear about us?" keeps
 * its meaning: what the person says. When they don't say, the link they came
 * through decides, then the UTM source. The campaign is the link's, else the
 * form's. The detail line records all of it so nothing is lost.
 */
export function attributeLead(input: {
  formTitle: string;
  answer: string | null;
  link: { code: string; label: string; source: string | null; marketingCampaignId: number | null } | null;
  utmSource: string | null;
  formCampaignId: number | null;
}): Attribution {
  const said = input.answer ? normalizeSource(input.answer) : null;
  const viaLink = input.link?.source ? normalizeSource(input.link.source) : null;
  const viaUtm = input.utmSource ? normalizeSource(input.utmSource) : null;
  const source = said ?? viaLink ?? viaUtm ?? "Website";
  const parts = [`Lead form: ${input.formTitle}`];
  if (input.link) parts.push(`link "${input.link.label}" (${input.link.code})`);
  else if (input.utmSource) parts.push(`utm ${input.utmSource}`);
  if (said && viaLink && said !== viaLink) parts.push(`said ${said}, came via ${viaLink}`);
  return {
    source,
    sourceDetail: parts.join(" · ").slice(0, 300),
    campaignId: input.link?.marketingCampaignId ?? input.formCampaignId ?? null,
  };
}
