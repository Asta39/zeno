/**
 * Marketing email: merge fields, rendering, unsubscribe tokens, A/B split
 * and A/B results. Pure, so it can be unit tested and used in the browser.
 */

export const MERGE_FIELDS = [
  { key: "first_name", label: "First name", example: "Wanjiku" },
  { key: "name", label: "Full name", example: "Wanjiku Kamau" },
  { key: "business", label: "Your business name", example: "Luna Graphics" },
  { key: "promo_code", label: "Promo code", example: "XMAS10" },
] as const;

export interface MergeValues { name: string; business: string; promoCode: string | null }

export function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  // "Ltd", "Enterprises" etc. aren't first names: fall back to a friendly greeting.
  return /^(the|ltd|limited|enterprises?|company|co|shop|store)$/i.test(first) || /\d/.test(first) ? "there" : first || "there";
}

/** Replace {first_name}, {name}, {business}, {promo_code}. Unknown fields are left as typed. */
export function applyMerge(text: string, v: MergeValues): string {
  return text.replace(/\{(first_name|name|business|promo_code)\}/g, (_, k: string) => {
    if (k === "first_name") return firstName(v.name);
    if (k === "name") return v.name.trim();
    if (k === "business") return v.business;
    return v.promoCode ?? "";
  });
}

/** Merge fields used in the text that can't be filled (e.g. {promo_code} with no code picked). */
export function unfilledFields(text: string, v: { promoCode: string | null }): string[] {
  const out: string[] = [];
  if (/\{promo_code\}/.test(text) && !v.promoCode) out.push("{promo_code}");
  return out;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Plain text → simple, safe HTML: paragraphs, line breaks, **bold**, and
 * bare https links made clickable. No raw HTML from the writer is trusted.
 */
export function textToHtml(text: string): string {
  return text
    .trim()
    .split(/\n{2,}/)
    .map((para) => {
      let h = esc(para);
      h = h.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
      h = h.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, (u) => `<a href="${u}" style="color:#1f6feb">${u}</a>`);
      return `<p style="margin:0 0 16px">${h.replace(/\n/g, "<br>")}</p>`;
    })
    .join("");
}

export interface RenderInput {
  body: string;
  merge: MergeValues;
  businessName: string;
  logoUrl: string | null;
  unsubscribeUrl: string;
  footerAddress: string | null;
}

/** The full email: a plain, readable layout that survives every mail app. */
export function renderEmail(r: RenderInput): { html: string; text: string } {
  const body = applyMerge(r.body, r.merge);
  const logo = r.logoUrl ? `<img src="${esc(r.logoUrl)}" alt="${esc(r.businessName)}" width="48" height="48" style="border-radius:10px;display:block;margin:0 0 20px">` : "";
  const footer = `${esc(r.businessName)}${r.footerAddress ? ` · ${esc(r.footerAddress)}` : ""}<br>You're getting this because you agreed to hear from ${esc(r.businessName)}. <a href="${esc(r.unsubscribeUrl)}" style="color:#6b7280">Unsubscribe</a>`;
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f5f5f4"><div style="max-width:560px;margin:0 auto;padding:28px 20px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1c1917"><div style="background:#ffffff;border-radius:14px;padding:28px">${logo}${textToHtml(body)}</div><p style="font-size:12px;color:#6b7280;margin:18px 4px 0;line-height:1.5">${footer}</p></div></body></html>`;
  const text = `${body.trim()}\n\n--\n${r.businessName}${r.footerAddress ? ` · ${r.footerAddress}` : ""}\nUnsubscribe: ${r.unsubscribeUrl}`;
  return { html, text };
}

// ── A/B ─────────────────────────────────────────────────────────────────────

/** Deterministic shuffle (seeded), then alternate A, B: an even, unbiased split. */
export function abSplit<T>(items: T[], seed: number): { item: T; variant: "A" | "B" }[] {
  let s = seed >>> 0 || 1;
  const rand = () => { s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5) >>> 0; s ^= s >>> 13; return (s >>> 0) / 4294967296; };
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.map((item, i) => ({ item, variant: i % 2 === 0 ? "A" : "B" }));
}

export interface VariantStats { sent: number; buyers: number; revenueCents: number; unsubscribes: number }

/**
 * Compare the two subject lines on who bought afterwards (not opens: Apple
 * Mail hides those). A two-proportion z-test says whether the gap is likely
 * real; below 95% confidence, or with tiny groups, there's no winner yet.
 */
export function abVerdict(a: VariantStats, b: VariantStats): { winner: "A" | "B" | null; confidence: number | null; note: string } {
  if (a.sent < 30 || b.sent < 30) return { winner: null, confidence: null, note: "Too few people in each half to tell yet (needs 30 or more each)." };
  const pa = a.buyers / a.sent;
  const pb = b.buyers / b.sent;
  const p = (a.buyers + b.buyers) / (a.sent + b.sent);
  if (p === 0 || p === 1) return { winner: null, confidence: null, note: "No purchases from either half yet." };
  const z = (pa - pb) / Math.sqrt(p * (1 - p) * (1 / a.sent + 1 / b.sent));
  const confidence = 1 - 2 * (1 - normCdf(Math.abs(z)));
  if (confidence < 0.95) return { winner: null, confidence, note: `No clear winner yet (${Math.round(confidence * 100)}% confidence; 95% is the bar).` };
  const winner = pa > pb ? "A" : "B";
  return { winner, confidence, note: `Subject ${winner} sold to more people, with ${Math.round(confidence * 100)}% confidence.` };
}

/** Standard normal CDF (Abramowitz–Stegun 7.1.26), plenty precise for a verdict. */
export function normCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** A plausible domain for sending: letters, digits, dots and dashes, with a TLD. */
export function cleanDomain(raw: string): string | null {
  const d = raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
  return /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(d) ? d : null;
}

export const FREE_MAIL_DOMAINS = ["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "live.com", "icloud.com", "ymail.com", "aol.com", "proton.me", "protonmail.com"];

export const isValidEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

// ── Results ─────────────────────────────────────────────────────────────────

export const RESULT_WINDOW_DAYS = 14;

export function addDays(date: string, n: number): string {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export interface SendRow { contactId: number; variant: string | null; status: string }
export interface InvoiceRow { contactId: number | null; date: string; netCents: number; promoCodeId: number | null }
export interface OptOutRow { contactId: number; at: string | null }

/**
 * What an email led to within 14 days of sending, per subject line: who
 * bought, for how much, promo redemptions, and unsubscribes. "Bought after"
 * isn't proof the email caused it; comparing A with B is fair because the
 * halves were split at random.
 */
export function emailResults(input: { sentAt: string; sends: SendRow[]; invoices: InvoiceRow[]; optOuts: OptOutRow[]; promoCodeId: number | null }) {
  const from = input.sentAt.slice(0, 10);
  const to = addDays(from, RESULT_WINDOW_DAYS);
  const variantOf = new Map<number, "A" | "B">();
  for (const s of input.sends) if (s.status === "sent") variantOf.set(s.contactId, s.variant === "B" ? "B" : "A");
  const blank = (): VariantStats & { redemptions: number } => ({ sent: 0, buyers: 0, revenueCents: 0, unsubscribes: 0, redemptions: 0 });
  const by = { A: blank(), B: blank() };
  for (const v of variantOf.values()) by[v].sent++;
  const bought = new Set<number>();
  for (const inv of input.invoices) {
    if (inv.contactId == null || inv.date < from || inv.date > to) continue;
    const v = variantOf.get(inv.contactId);
    if (!v) continue;
    by[v].revenueCents += inv.netCents;
    if (input.promoCodeId && inv.promoCodeId === input.promoCodeId) by[v].redemptions++;
    if (!bought.has(inv.contactId)) { bought.add(inv.contactId); by[v].buyers++; }
  }
  for (const o of input.optOuts) {
    const v = variantOf.get(o.contactId);
    if (v && o.at && o.at >= input.sentAt && o.at.slice(0, 10) <= to) by[v].unsubscribes++;
  }
  const total = { sent: by.A.sent + by.B.sent, buyers: by.A.buyers + by.B.buyers, revenueCents: by.A.revenueCents + by.B.revenueCents, unsubscribes: by.A.unsubscribes + by.B.unsubscribes, redemptions: by.A.redemptions + by.B.redemptions };
  return { from, to, A: by.A, B: by.B, total };
}
