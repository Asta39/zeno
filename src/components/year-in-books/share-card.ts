/**
 * Share images, drawn in the browser so they look like the story: a still of
 * the live heat field (with thermal bands), the story's grain, Unbounded and
 * Outfit type. The server route (/api/year-in-books/card) stays as the
 * fallback for devices without WebGL.
 */
import { BG, renderHeatStill, type Bg } from "./heat-field";
import type { ShareCard } from "./types";

export type CardSize = "story" | "square";

/** A different scene per card, like the story's slides. */
const SCENES: { bg: Bg; bands: number }[] = [
  { bg: { ...BG.blobsYellow, w: [0.85, 0, 0, 0.9], p: [0.62, 0.42, 0.2, 0.3] }, bands: 0.85 },
  { bg: { ...BG.plumeLime, w: [0.5, 0, 1.1, 1.4], p: [0.5, 0.55, 0.2, 0.3] }, bands: 0.8 },
  { bg: { ...BG.doorway, w: [0, 1.1, 0, 1.3], p: [0.5, 0.5, 0.3, 0.22] }, bands: 0.65 },
];

const fontVar = (name: string) => {
  const root = document.querySelector(".yib") ?? document.documentElement;
  return getComputedStyle(root).getPropertyValue(name).trim() || "sans-serif";
};

function grainTile(size: number, light: boolean): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const img = g.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = light ? (v > 225 ? 255 : 0) : 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Splits text into lines that fit maxWidth with the context's current font. */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

/** Shrinks a single line until it fits. */
function fit(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, family: string, maxWidth: number): number {
  let s = size;
  ctx.font = `${weight} ${s}px ${family}`;
  while (s > 18 && ctx.measureText(text).width > maxWidth) { s -= 2; ctx.font = `${weight} ${s}px ${family}`; }
  return s;
}

export async function renderShareCard(opts: {
  card: ShareCard; index: number; kicker: string; footer: string; hide: boolean; size: CardSize;
}): Promise<Blob | null> {
  const W = 1080, H = opts.size === "square" ? 1080 : 1920;
  const sq = opts.size === "square";
  const scene = SCENES[opts.index % SCENES.length];
  const field = renderHeatStill(Math.round(W * 0.5), Math.round(H * 0.5), scene.bg, { bands: scene.bands });
  if (!field) return null;

  const wide = fontVar("--font-unbounded"), body = fontVar("--font-outfit");
  await Promise.all([
    document.fonts.load(`700 100px ${wide}`), document.fonts.load(`600 40px ${wide}`),
    document.fonts.load(`500 40px ${body}`), document.fonts.load(`600 40px ${body}`),
  ]).catch(() => undefined);

  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  const tc = scene.bg.tc;

  // Field, scaled up with the story's soft blur.
  ctx.fillStyle = "#0B0B08";
  ctx.fillRect(0, 0, W, H);
  ctx.filter = "blur(3px) saturate(1.15)";
  ctx.drawImage(field, -24, -24, W + 48, H + 48);
  ctx.filter = "none";

  // Keep the words on near-black: fade top and bottom.
  const top = ctx.createLinearGradient(0, 0, 0, H * (sq ? 0.4 : 0.3));
  top.addColorStop(0, "rgba(8,8,6,.82)"); top.addColorStop(1, "rgba(8,8,6,0)");
  ctx.fillStyle = top; ctx.fillRect(0, 0, W, H);
  const bottom = ctx.createLinearGradient(0, H * (sq ? 0.48 : 0.58), 0, H);
  bottom.addColorStop(0, "rgba(8,8,6,0)"); bottom.addColorStop(0.45, "rgba(8,8,6,.78)"); bottom.addColorStop(1, "rgba(8,8,6,.92)");
  ctx.fillStyle = bottom; ctx.fillRect(0, 0, W, H);

  // Grain, as in the story: dark overlay plus light specks.
  ctx.globalCompositeOperation = "overlay";
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = ctx.createPattern(grainTile(256, false), "repeat")!;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = "screen";
  ctx.globalAlpha = 0.18;
  ctx.fillStyle = ctx.createPattern(grainTile(256, true), "repeat")!;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;

  const pad = sq ? 80 : 96, inner = W - pad * 2;
  const ls = (px: number) => { (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${px}px`; };
  ctx.fillStyle = tc;
  ctx.textBaseline = "alphabetic";

  // Kicker and title.
  let y = pad + (sq ? 34 : 40);
  ls(0);
  ctx.font = `600 ${sq ? 32 : 38}px ${body}`;
  ctx.globalAlpha = 0.9;
  ctx.fillText(opts.kicker, pad, y);
  ctx.globalAlpha = 1;
  const titleSize = sq ? 104 : 132;
  ls(-titleSize * 0.05);
  y += sq ? 22 : 34;
  for (const line of opts.card.title) {
    const s = fit(ctx, line, 700, titleSize, wide, inner);
    y += s * 1.0;
    ctx.fillText(line, pad, y);
  }

  // Bottom block, laid out upwards from the footer.
  const rowSize = sq ? 32 : 40, rowGap = sq ? 26 : 34;
  const footY = H - pad;
  let by = footY - (sq ? 70 : 96);
  const rows = [...opts.card.rows].reverse();
  for (const r of rows) {
    const value = opts.hide && r.hidden ? r.hidden : r.value;
    ls(0);
    ctx.font = `500 ${rowSize}px ${body}`;
    ctx.globalAlpha = 0.85;
    ctx.fillText(r.label, pad, by);
    ctx.globalAlpha = 1;
    ls(-rowSize * 0.03);
    const vs = fit(ctx, value, 600, rowSize, wide, inner * 0.62);
    ctx.font = `600 ${vs}px ${wide}`;
    ctx.fillText(value, W - pad - ctx.measureText(value).width, by);
    ctx.globalAlpha = 0.3;
    ctx.fillRect(pad, by - rowSize - rowGap / 2, inner, 2);
    ctx.globalAlpha = 1;
    by -= rowSize + rowGap;
  }

  // Feature line (the archetype), above the rows.
  if (opts.card.feature) {
    const fs = sq ? 84 : 112;
    ls(-fs * 0.045);
    ctx.font = `700 ${fs}px ${wide}`;
    const lines = wrap(ctx, opts.card.feature, inner);
    by -= sq ? 18 : 28;
    for (const line of [...lines].reverse()) { ctx.fillText(line, pad, by); by -= fs * 1.04; }
  }

  // Footer: logo, product, site.
  ls(0);
  const r = sq ? 24 : 30, cx = pad + r, cy = footY - r;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#0B0B08";
  ctx.font = `700 ${r}px ${wide}`;
  const zw = ctx.measureText("Z").width;
  ctx.fillText("Z", cx - zw / 2, cy + r * 0.36);
  ctx.fillStyle = tc;
  ctx.font = `600 ${sq ? 26 : 30}px ${body}`;
  ctx.fillText(opts.footer, pad + r * 2 + 18, cy + 10);
  ls(2);
  ctx.font = `700 ${sq ? 24 : 28}px ${body}`;
  const site = "ZENOBOOKS.CO.KE";
  ctx.fillText(site, W - pad - ctx.measureText(site).width, cy + 10);

  return new Promise((res) => c.toBlob((b) => res(b), "image/png"));
}
