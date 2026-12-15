/** Shared marketing vocabulary: lead sources, consent states, campaign statuses.
 *  Pure, no database, safe to import from client components. */

export const LEAD_SOURCES = [
  "Instagram",
  "TikTok",
  "Facebook",
  "WhatsApp",
  "X (Twitter)",
  "LinkedIn",
  "YouTube",
  "Google search",
  "Website",
  "Referral",
  "Walk-in",
  "Event",
  "Influencer",
  "SMS campaign",
  "Email",
  "Radio / TV",
  "Print / billboard",
  "Other",
] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

/** Spellings people actually type, mapped to the canonical source.
 *  Keys are lower-case with spaces, dashes and punctuation stripped. */
const ALIASES: Record<string, LeadSource> = {
  ig: "Instagram", insta: "Instagram", instagram: "Instagram",
  tiktok: "TikTok", tik: "TikTok",
  fb: "Facebook", facebook: "Facebook", meta: "Facebook",
  whatsapp: "WhatsApp", wa: "WhatsApp", whatsap: "WhatsApp",
  x: "X (Twitter)", twitter: "X (Twitter)", xtwitter: "X (Twitter)",
  linkedin: "LinkedIn",
  youtube: "YouTube", yt: "YouTube",
  google: "Google search", googlesearch: "Google search", search: "Google search", seo: "Google search", googleads: "Google search",
  website: "Website", web: "Website", site: "Website", online: "Website",
  referral: "Referral", referrals: "Referral", referal: "Referral", referals: "Referral", refferal: "Referral", refferals: "Referral",
  referred: "Referral", wordofmouth: "Referral", friend: "Referral",
  walkin: "Walk-in", walkins: "Walk-in", walkinclient: "Walk-in", walk: "Walk-in",
  event: "Event", events: "Event", expo: "Event", exhibition: "Event",
  influencer: "Influencer", influencers: "Influencer", creator: "Influencer",
  sms: "SMS campaign", smscampaign: "SMS campaign", bulksms: "SMS campaign",
  email: "Email", newsletter: "Email",
  radio: "Radio / TV", tv: "Radio / TV", radiotv: "Radio / TV",
  print: "Print / billboard", billboard: "Print / billboard", poster: "Print / billboard", flyer: "Print / billboard", flyers: "Print / billboard", printbillboard: "Print / billboard",
  other: "Other",
};

/** Canonical source for whatever was typed; null when empty. Unknown text
 *  maps to "Other" so nothing typed by hand is lost from the counts. */
export function normalizeSource(raw: string | null | undefined): LeadSource | null {
  const t = (raw ?? "").trim();
  if (!t) return null;
  const exact = LEAD_SOURCES.find((s) => s.toLowerCase() === t.toLowerCase());
  if (exact) return exact;
  const key = t.toLowerCase().replace(/[^a-z0-9]/g, "");
  return ALIASES[key] ?? "Other";
}

export const CONSENT = {
  unknown: "Not recorded",
  granted: "Agreed to marketing",
  opted_out: "Opted out",
} as const;
export type Consent = keyof typeof CONSENT;
export const isConsent = (v: unknown): v is Consent => typeof v === "string" && v in CONSENT;

export const CAMPAIGN_STATUSES = [
  { key: "planned", label: "Planned" },
  { key: "active", label: "Running" },
  { key: "done", label: "Finished" },
] as const;

/** Expense account code that holds marketing spend in every Zeno chart of accounts. */
export const MARKETING_ACCOUNT_CODE = "6050";

/** Upper-case, no spaces: how promo codes are stored and matched. */
export const cleanPromoCode = (raw: string) => raw.trim().toUpperCase().replace(/\s+/g, "");
