/**
 * Social workspace: platform rules, post statuses, caption checks and the
 * CSV import of post results from Meta Business Suite and TikTok exports.
 * Pure: no database access, so it can be unit tested.
 */

export const SOCIAL_PLATFORMS = [
  { key: "instagram", label: "Instagram", source: "Instagram", maxChars: 2200, maxHashtags: 5, visible: 125 },
  { key: "tiktok", label: "TikTok", source: "TikTok", maxChars: 4000, maxHashtags: 5, visible: 150 },
  { key: "facebook", label: "Facebook", source: "Facebook", maxChars: 63206, maxHashtags: null, visible: 80 },
  { key: "linkedin", label: "LinkedIn", source: "LinkedIn", maxChars: 3000, maxHashtags: null, visible: 210 },
  { key: "x", label: "X (Twitter)", source: "X (Twitter)", maxChars: 280, maxHashtags: null, visible: 280 },
  { key: "youtube", label: "YouTube", source: "YouTube", maxChars: 5000, maxHashtags: 15, visible: 100 },
  { key: "threads", label: "Threads", source: "Other", maxChars: 500, maxHashtags: 1, visible: 500 },
  { key: "whatsapp", label: "WhatsApp channel", source: "WhatsApp", maxChars: 1024, maxHashtags: null, visible: 1024 },
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number]["key"];
export const platformByKey = (k: string | null | undefined) => SOCIAL_PLATFORMS.find((p) => p.key === k) ?? null;

export const POST_FORMATS = [
  { key: "post", label: "Photo post" },
  { key: "carousel", label: "Carousel" },
  { key: "reel", label: "Reel / short video" },
  { key: "story", label: "Story" },
  { key: "live", label: "Live" },
  { key: "text", label: "Text / thread" },
  { key: "video", label: "Long video" },
] as const;
export const formatLabel = (k: string | null | undefined) => POST_FORMATS.find((f) => f.key === k)?.label ?? "Post";

export const POST_STATUSES = [
  { key: "idea", label: "Idea" },
  { key: "drafting", label: "Drafting" },
  { key: "in_review", label: "In review" },
  { key: "approved", label: "Approved" },
  { key: "scheduled", label: "Scheduled" },
  { key: "posted", label: "Posted" },
] as const;
export type PostStatus = (typeof POST_STATUSES)[number]["key"];
export const isPostStatus = (s: string): s is PostStatus => POST_STATUSES.some((x) => x.key === s);
export const statusLabel = (s: string) => POST_STATUSES.find((x) => x.key === s)?.label ?? s;

/**
 * Who may move a post to a status. Approving (and anything after it) needs the
 * approver permission, so a marketer can't wave their own post through.
 * Moving back to drafting is always allowed, so a reviewer can send it back.
 */
export function canMoveTo(to: PostStatus, canApprove: boolean): boolean {
  if (to === "approved" || to === "scheduled") return canApprove;
  return true;
}

/** "posted" needs approval first, unless the person can approve themselves. */
export function needsApprovalFirst(from: string, to: PostStatus, canApprove: boolean): boolean {
  if (canApprove) return false;
  return to === "posted" && from !== "approved" && from !== "scheduled";
}

export const ASSET_KINDS = [
  { key: "photo", label: "Photo", file: true },
  { key: "video", label: "Video", file: true },
  { key: "logo", label: "Logo", file: true },
  { key: "document", label: "Brand guide / file", file: true },
  { key: "link", label: "Link (Drive, Canva…)", file: false },
  { key: "caption", label: "Caption", file: false },
  { key: "hashtags", label: "Hashtag set", file: false },
  { key: "colour", label: "Brand colour", file: false },
  { key: "font", label: "Font", file: false },
] as const;
export const assetKindLabel = (k: string) => ASSET_KINDS.find((a) => a.key === k)?.label ?? k;

export function countHashtags(text: string): number {
  return (text.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? []).length;
}

export interface CaptionCheck {
  chars: number;
  hashtags: number;
  problems: string[];
  /** The part a reader sees before "more". */
  preview: string;
}

/** Check a caption against one platform's limits. */
export function checkCaption(caption: string, platform: string | null | undefined): CaptionCheck {
  const text = caption ?? "";
  const chars = [...text].length;
  const hashtags = countHashtags(text);
  const p = platformByKey(platform);
  const problems: string[] = [];
  if (p) {
    if (chars > p.maxChars) problems.push(`${p.label} allows ${p.maxChars.toLocaleString("en-KE")} characters; this has ${chars.toLocaleString("en-KE")}.`);
    if (p.maxHashtags !== null && hashtags > p.maxHashtags) problems.push(`${p.label} allows ${p.maxHashtags} hashtag${p.maxHashtags === 1 ? "" : "s"}; this has ${hashtags}.`);
  }
  const visible = p?.visible ?? 125;
  return { chars, hashtags, problems, preview: [...text].slice(0, visible).join("") };
}

// ── Engagement ──────────────────────────────────────────────────────────────

export interface PostMetrics {
  reach: number | null;
  impressions: number | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  profileVisits?: number | null;
  linkClicks?: number | null;
  messages?: number | null;
  leads?: number | null;
}

export const engagements = (m: PostMetrics) => (m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0) + (m.saves ?? 0);

/** Engagements ÷ reach (falls back to views, then impressions). Null with no base. */
export function engagementRate(m: PostMetrics): number | null {
  const base = m.reach || m.views || m.impressions || 0;
  if (!base) return null;
  return engagements(m) / base;
}

export const hasMetrics = (m: PostMetrics) =>
  [m.reach, m.impressions, m.views, m.likes, m.comments, m.shares, m.saves].some((v) => v !== null && v !== undefined);

// ── CSV ─────────────────────────────────────────────────────────────────────

/** RFC 4180 CSV: quoted fields, escaped quotes, commas and newlines inside quotes. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);
  return rows;
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Export column names from Meta Business Suite, Instagram, Facebook and TikTok. */
const COLUMN_ALIASES: Record<string, string[]> = {
  url: ["permalink", "postlink", "videolink", "link", "url", "posturl"],
  postedAt: ["publishtime", "posttime", "date", "createtime", "publishedtime", "time", "createdate"],
  title: ["description", "videotitle", "title", "caption", "message", "posttitle", "text"],
  format: ["posttype", "type", "mediatype", "contenttype"],
  reach: ["reach", "accountsreached", "postreach"],
  impressions: ["impressions", "postimpressions"],
  views: ["views", "videoviews", "totalviews", "plays", "totalplays"],
  likes: ["likes", "totallikes", "reactions", "likesandreactions", "reactionscommentsandshares"],
  comments: ["comments", "totalcomments"],
  shares: ["shares", "totalshares", "reposts"],
  saves: ["saves", "totalsaves", "addtofavorites", "favorites"],
  profileVisits: ["profilevisits", "profileviews"],
  linkClicks: ["linkclicks", "clicks", "websiteclicks", "totalclicks"],
  messages: ["messages", "messagingconversationsstarted", "conversations"],
};
export type ImportField = keyof typeof COLUMN_ALIASES;
const METRIC_FIELDS = ["reach", "impressions", "views", "likes", "comments", "shares", "saves", "profileVisits", "linkClicks", "messages"] as const;
export type MetricField = (typeof METRIC_FIELDS)[number];

/** Which column holds each field. The first alias match wins per field. */
export function mapColumns(header: string[]): Partial<Record<ImportField, number>> {
  const h = header.map(norm);
  const out: Partial<Record<ImportField, number>> = {};
  for (const [field, aliases] of Object.entries(COLUMN_ALIASES) as [ImportField, string[]][]) {
    for (const a of aliases) {
      const i = h.indexOf(a);
      if (i >= 0 && !Object.values(out).includes(i)) { out[field] = i; break; }
    }
  }
  return out;
}

const toInt = (v: string | undefined): number | null => {
  if (v === undefined) return null;
  const t = v.replace(/[,\s]/g, "");
  if (t === "" || t === "-" || /^n\/?a$/i.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n) : null;
};

/** "2026-11-03 18:05", "11/03/2026 18:05" (Meta, US order) or ISO → "YYYY-MM-DDTHH:MM". */
export function parseExportDate(v: string | undefined): string | null {
  if (!v) return null;
  const s = v.trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2}))?/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${(m[4] ?? "00").padStart(2, "0")}:${m[5] ?? "00"}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(\d{1,2}):(\d{2}))?/);
  if (m) return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}T${(m[4] ?? "00").padStart(2, "0")}:${m[5] ?? "00"}`;
  return null;
}

/** Map an export's "post type" onto our formats. */
export function guessFormat(v: string | undefined): string | null {
  const t = (v ?? "").toLowerCase();
  if (!t) return null;
  if (/reel|short/.test(t)) return "reel";
  if (/carousel|album/.test(t)) return "carousel";
  if (/story|stories/.test(t)) return "story";
  if (/live/.test(t)) return "live";
  if (/video/.test(t)) return "video";
  if (/photo|image|ig image/.test(t)) return "post";
  if (/text|status|link/.test(t)) return "text";
  return null;
}

/** Same post, whatever tracking junk or trailing slash the link carries. */
export function normalizePostUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    const url = new URL(u.trim());
    return `${url.hostname.replace(/^www\.|^m\./, "")}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return null;
  }
}

export interface ImportedRow {
  url: string | null;
  postedAt: string | null;
  title: string;
  format: string | null;
  metrics: Partial<Record<MetricField, number | null>>;
}

export interface ParsedImport {
  rows: ImportedRow[];
  columns: Partial<Record<ImportField, number>>;
  /** Fields the file had no column for. */
  missing: MetricField[];
}

export function parseMetricsCsv(csv: string): ParsedImport {
  const all = parseCsv(csv);
  if (all.length < 2) throw new Error("The file has no rows. Export posts from Meta Business Suite or TikTok as CSV and try again.");
  // Some exports put a title line above the header: use the first row that maps any metric.
  let headerAt = 0;
  for (let i = 0; i < Math.min(5, all.length); i++) {
    const cols = mapColumns(all[i]);
    if (METRIC_FIELDS.some((f) => cols[f] !== undefined)) { headerAt = i; break; }
  }
  const columns = mapColumns(all[headerAt]);
  if (!METRIC_FIELDS.some((f) => columns[f] !== undefined)) {
    throw new Error("Couldn't find any result columns (reach, views, likes, comments…). Check it's a post export.");
  }
  const rows: ImportedRow[] = [];
  for (const r of all.slice(headerAt + 1)) {
    const get = (f: ImportField) => (columns[f] === undefined ? undefined : r[columns[f]!]);
    const metrics: Partial<Record<MetricField, number | null>> = {};
    for (const f of METRIC_FIELDS) if (columns[f] !== undefined) metrics[f] = toInt(get(f));
    if (Object.values(metrics).every((v) => v === null)) continue;
    const title = (get("title") ?? "").trim().replace(/\s+/g, " ");
    rows.push({
      url: (get("url") ?? "").trim() || null,
      postedAt: parseExportDate(get("postedAt")),
      title: title.length > 80 ? title.slice(0, 77) + "…" : title,
      format: guessFormat(get("format")),
      metrics,
    });
  }
  return { rows, columns, missing: METRIC_FIELDS.filter((f) => columns[f] === undefined) };
}

export interface ExistingPost { id: number; postUrl: string | null; accountId: number | null; postedAt: string | null }

/**
 * Pair imported rows with posts already in Zeno: by link first, then by the
 * same account and the same minute of posting. Unmatched rows are returned so
 * they can be added as new posted posts.
 */
export function matchImport(rows: ImportedRow[], posts: ExistingPost[], accountId: number | null) {
  const byUrl = new Map<string, ExistingPost>();
  for (const p of posts) { const k = normalizePostUrl(p.postUrl); if (k) byUrl.set(k, p); }
  const used = new Set<number>();
  const matched: { row: ImportedRow; postId: number }[] = [];
  const unmatched: ImportedRow[] = [];
  for (const row of rows) {
    const k = normalizePostUrl(row.url);
    let hit = k ? byUrl.get(k) : undefined;
    if (!hit && row.postedAt && accountId) {
      hit = posts.find((p) => !used.has(p.id) && p.accountId === accountId && p.postedAt?.slice(0, 16) === row.postedAt!.slice(0, 16));
    }
    if (hit && !used.has(hit.id)) { used.add(hit.id); matched.push({ row, postId: hit.id }); }
    else unmatched.push(row);
  }
  return { matched, unmatched };
}

// ── Calendar ────────────────────────────────────────────────────────────────

/** The weeks (Mon–Sun) covering a month, as ISO dates; days outside the month included. */
export function monthGrid(month: string): string[][] {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const start = new Date(first);
  start.setUTCDate(1 - ((first.getUTCDay() + 6) % 7));
  const weeks: string[][] = [];
  const d = new Date(start);
  do {
    const week: string[] = [];
    for (let i = 0; i < 7; i++) { week.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
    weeks.push(week);
  } while (d.getUTCMonth() === m - 1);
  return weeks;
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

/** The date a post sits on in the calendar: when it went out, else when it's planned. */
export const calendarDate = (p: { postedAt: string | null; planDate: string | null }) => (p.postedAt?.slice(0, 10) ?? p.planDate) || null;

/** Share of the month's posts per pillar, largest first. */
export function pillarMix(posts: { pillarId: number | null }[]): { pillarId: number | null; count: number; share: number }[] {
  const counts = new Map<number | null, number>();
  for (const p of posts) counts.set(p.pillarId, (counts.get(p.pillarId) ?? 0) + 1);
  const total = posts.length || 1;
  return [...counts.entries()].map(([pillarId, count]) => ({ pillarId, count, share: count / total })).sort((a, b) => b.count - a.count);
}

/** Follower change between the first count on/after `from` and the last on/before `to`. */
export function followerGrowth(counts: { date: string; followers: number }[], from: string, to: string) {
  const inRange = counts.filter((c) => c.date >= from && c.date <= to).sort((a, b) => a.date.localeCompare(b.date));
  const before = counts.filter((c) => c.date < from).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  const start = before ?? inRange[0];
  const end = inRange.at(-1) ?? before;
  if (!start || !end) return { start: null, end: null, change: null, rate: null };
  const change = end.followers - start.followers;
  return { start: start.followers, end: end.followers, change, rate: start.followers ? change / start.followers : null };
}

// ── What works: best day, time and format ───────────────────────────────────

export const MIN_POSTS_PER_GROUP = 3;
export const SETTLE_DAYS = 7;

export interface AnalysedPost extends PostMetrics { platform: string; postedAt: string; format: string | null; paid: boolean }

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export function timeOfDay(hhmm: string): string {
  const h = Number(hhmm.slice(0, 2));
  if (h >= 5 && h < 11) return "Morning (5–11)";
  if (h >= 11 && h < 15) return "Midday (11–3)";
  if (h >= 15 && h < 20) return "Evening (3–8)";
  return "Night (8–5)";
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export interface BestPick { label: string; rate: number; posts: number; vsRest: number | null }

/**
 * For each platform: which day, time of day and format get the highest
 * median engagement rate. Fair comparisons only: same platform, organic
 * posts, at least a week old (numbers settle), and 3+ posts per group.
 * A pick needs at least two groups to compare.
 */
export function whatWorks(posts: AnalysedPost[], today: string) {
  const cutoff = (() => { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - SETTLE_DAYS); return d.toISOString().slice(0, 10); })();
  const usable = posts.filter((p) => !p.paid && p.postedAt.slice(0, 10) <= cutoff && engagementRate(p) !== null);
  const platforms = [...new Set(usable.map((p) => p.platform))];
  return platforms.map((platform) => {
    const mine = usable.filter((p) => p.platform === platform);
    const pick = (keyOf: (p: AnalysedPost) => string): BestPick | null => {
      const groups = new Map<string, number[]>();
      for (const p of mine) { const k = keyOf(p); groups.set(k, [...(groups.get(k) ?? []), engagementRate(p)!]); }
      const ok = [...groups.entries()].filter(([, r]) => r.length >= MIN_POSTS_PER_GROUP);
      if (ok.length < 2) return null;
      const scored = ok.map(([label, r]) => ({ label, rate: median(r), posts: r.length }));
      scored.sort((a, b) => b.rate - a.rate);
      const best = scored[0];
      const rest = ok.filter(([l]) => l !== best.label).flatMap(([, r]) => r);
      const restRate = rest.length ? median(rest) : null;
      return { ...best, vsRest: restRate ? best.rate / restRate - 1 : null };
    };
    return {
      platform,
      posts: mine.length,
      medianRate: mine.length ? median(mine.map((p) => engagementRate(p)!)) : null,
      day: pick((p) => WEEKDAYS[new Date(`${p.postedAt.slice(0, 10)}T00:00:00Z`).getUTCDay()]),
      time: pick((p) => timeOfDay(p.postedAt.slice(11, 16) || "12:00")),
      format: pick((p) => formatLabel(p.format)),
    };
  }).sort((a, b) => b.posts - a.posts);
}
