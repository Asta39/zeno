import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { AppIcon, type AppIconName } from "@/components/AppIcon";

/**
 * Frost Glass widget kit, light mode (see src/styles/frost-glass.css).
 * Glass only works over a blurred, grainy backdrop, so widgets always live
 * inside a <GlassStage>. Any plain `.card` placed inside a stage picks up the
 * same light-glass material through CSS.
 */

const ACCENT = "#D7FF3A";
const INK = "rgba(20,20,24,.92)";
const INK_2 = "rgba(20,20,24,.56)";
const TONE = { good: "#1E8E4E", bad: "#D23A3A", warn: "#B86E00" } as const;

export function GlassStage({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section className={`fg-light fg-stage fg-bare ${className}`} style={{ fontFamily: "inherit" }}>
      {children}
    </section>
  );
}

function Chip({ children, accent }: { children: ReactNode; accent?: boolean }) {
  return (
    <span
      className="rounded-full px-2 py-[3px] text-[10.5px] font-medium leading-none whitespace-nowrap"
      style={accent ? { background: ACCENT, color: "#1a1f05" } : { background: "rgba(255,255,255,.7)", color: INK_2 }}
    >
      {children}
    </span>
  );
}

/** "KSh 10,429,384.00" -> thin big shillings, small cents. */
function Money({ cents, size, color = INK }: { cents: number; size: number; color?: string }) {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const sh = Math.floor(abs / 100).toLocaleString("en-KE");
  const ct = (abs % 100).toString().padStart(2, "0");
  return (
    <div className="stat-figure flex items-baseline gap-1 min-w-0">
      <span className="text-[12px]" style={{ color: INK_2 }}>KSh</span>
      <span className="fg-wnum" style={{ fontSize: size, color }}>{neg ? "-" : ""}{sh}</span>
      <span className="text-[13px] font-light tnum" style={{ color: INK_2 }}>.{ct}</span>
    </div>
  );
}

function moneySize(cents: number) {
  const digits = Math.floor(Math.abs(cents) / 100).toLocaleString("en-KE").length;
  return digits <= 7 ? 38 : digits <= 9 ? 32 : 27;
}

/** Compact money for chart annotations: KSh 4.5M, KSh 45K, KSh 900. */
export function kshShort(cents: number) {
  const v = Math.abs(cents) / 100, sign = cents < 0 ? "-" : "";
  if (v >= 1_000_000) return `${sign}KSh ${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1)}M`;
  if (v >= 1_000) return `${sign}KSh ${Math.round(v / 1_000)}K`;
  return `${sign}KSh ${Math.round(v)}`;
}

export type Trend = {
  /** Oldest first, one value per month. */
  values: number[];
  months: string[];
  /** What the line measures, e.g. "Income per month". */
  label: string;
  /** monthly: compare this month with last. cumulative: show growth over the window. */
  kind: "monthly" | "cumulative";
  /** Is a rising line good news? Colours the change green or red. */
  upIsGood: boolean;
};

/** One sentence the line is there to prove. */
function insight(t: Trend) {
  const v = t.values, n = v.length;
  const last = v[n - 1], prev = v[n - 2], first = v[0];
  const m = t.months;
  if (t.kind === "cumulative") {
    const gain = last - first;
    return { delta: gain, text: `${gain >= 0 ? "+" : ""}${kshShort(gain)} since ${m[0]}` };
  }
  if (prev === 0) return { delta: last, text: last === 0 ? `Nothing in ${m[n - 2]} or ${m[n - 1]}` : `${kshShort(last)} in ${m[n - 1]}, none in ${m[n - 2]}` };
  const pct = Math.round(((last - prev) / Math.abs(prev)) * 100);
  return { delta: last - prev, text: `${pct >= 0 ? "▲" : "▼"} ${Math.abs(pct)}% vs ${m[n - 2]}` };
}

/**
 * Story sparkline. Every mark means something:
 *   dotted line   = the period average (is now above or below normal?)
 *   hollow dot    = last month,  filled dot = this month (the comparison
 *                   the insight sentence is about)
 *   end labels    = first and latest month, latest value printed at the dot.
 * Fills the height it's given (min 44px).
 */
export function Sparkline({ trend, color, minHeight = 44 }: { trend?: Trend; color: string; minHeight?: number }) {
  if (!trend || trend.values.length < 2) {
    return <div className="flex-1 flex items-center" style={{ minHeight }}><div className="w-full border-t border-dashed" style={{ borderColor: "rgba(20,20,24,.2)" }} /></div>;
  }
  const v = trend.values, n = v.length;
  const W = 1000, H = 1000, PX = 20, PY = 120;
  const min = Math.min(0, ...v), max = Math.max(...v);
  const span = max - min || 1;
  const X = (i: number) => PX + (i / (n - 1)) * (W - PX * 2);
  const Y = (val: number) => PY + (1 - (val - min) / span) * (H - PY * 2);
  const pts = v.map((val, i) => [X(i), Y(val)]);
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    // Clamp control points so the curve never dips below zero / overshoots.
    const cy = (y: number) => Math.min(Math.max(y, PY), H - PY);
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${cy(p1[1] + (p2[1] - p0[1]) / 6)} ${p2[0] - (p3[0] - p1[0]) / 6},${cy(p2[1] - (p3[1] - p1[1]) / 6)} ${p2[0]},${p2[1]}`;
  }
  const avg = v.reduce((a, b) => a + b, 0) / n;
  const pct = (p: number[]) => ({ left: `${(p[0] / W) * 100}%`, top: `${(p[1] / H) * 100}%` });
  const ins = insight(trend);
  const good = ins.delta === 0 ? null : (ins.delta > 0) === trend.upIsGood;
  const gid = `spark-${color.replace(/[^a-z0-9]/gi, "")}`;
  const lastPt = pts[n - 1];
  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex items-baseline justify-between gap-2 text-[11px]">
        <span style={{ color: INK_2 }}>{trend.label}</span>
        <span className="font-medium tnum whitespace-nowrap" style={{ color: good === null ? INK_2 : good ? "#1E8E4E" : "#D23A3A" }}>{ins.text}</span>
      </div>
      <div className="relative flex-1 mt-1" style={{ minHeight }}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={color} stopOpacity=".3" />
              <stop offset="100%" stopColor={color} stopOpacity="1" />
            </linearGradient>
          </defs>
          <line x1={0} x2={W} y1={Y(avg)} y2={Y(avg)} stroke="rgba(20,20,24,.3)" strokeWidth="1" strokeDasharray="1 4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          <path d={d} fill="none" stroke={`url(#${gid})`} strokeWidth="1.9" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="absolute left-0 -translate-y-full pb-0.5 text-[9.5px]" style={{ top: `${(Y(avg) / H) * 100}%`, color: "rgba(20,20,24,.4)" }}>avg</span>
        <span className="absolute h-[7px] w-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] bg-white" style={{ ...pct(pts[n - 2]), borderColor: color }} title={`${trend.months[n - 2]}: ${kshShort(v[n - 2])}`} />
        <span className="absolute h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-white" style={{ ...pct(lastPt), background: color, boxShadow: `0 0 0 3px ${color}22` }} title={`${trend.months[n - 1]}: ${kshShort(v[n - 1])}`} />
        <span className="stat-figure absolute -translate-x-full pr-2 text-[10.5px] font-medium tnum whitespace-nowrap" style={{ left: pct(lastPt).left, top: `calc(${pct(lastPt).top} ${lastPt[1] > H / 2 ? "- 18px" : "+ 4px"})`, color: INK }}>{kshShort(v[n - 1])}</span>
      </div>
      <div className="mt-1 flex justify-between text-[10px]" style={{ color: "rgba(20,20,24,.42)" }}>
        <span>{trend.months[0]}</span>
        <span>{trend.months[n - 1]}</span>
      </div>
    </div>
  );
}

export function GlassStat({
  icon, label, chip, chipAccent, cents, value, caption, trend, share, insight, tone, color = "#6E5BFF", trailing, href, i = 0,
}: {
  icon: AppIconName;
  label: string;
  chip?: string;
  chipAccent?: boolean;
  /** Money figure. Give `value` instead for a non-money figure (ratio, count). */
  cents?: number;
  value?: string;
  caption: string;
  /** A part-of-whole line instead of a trend, e.g. liabilities as a share of assets. */
  share?: { pct: number; color: string; label?: string };
  /** One sentence the figure is there to prove; `tone` colours it. */
  insight?: string;
  tone?: "good" | "bad" | "warn";
  /** The month-by-month story behind the figure. */
  trend?: Trend;
  color?: string;
  /** Small note on the right of the caption, e.g. "34% late". */
  trailing?: string;
  href?: string;
  i?: number;
}) {
  const figure = tone === "bad" ? TONE.bad : INK;
  const body = (
    <>
      <div className="flex items-center gap-2">
        <AppIcon name={icon} size={22} />
        <span className="text-[13px] truncate" style={{ color: INK }}>{label}</span>
        {chip && <span className="ml-auto"><Chip accent={chipAccent}>{chip}</Chip></span>}
      </div>
      <div className="mt-4">
        {value !== undefined ? (
          <div className="stat-figure fg-wnum truncate" title={value} style={{ fontSize: value.length > 14 ? 22 : value.length > 10 ? 27 : 38, color: figure }}>{value}</div>
        ) : (
          <Money cents={cents ?? 0} size={moneySize(cents ?? 0)} color={figure} />
        )}
      </div>
      <div className="mt-3 flex-1 flex flex-col">
        {insight && (
          <div className="text-[11.5px] font-medium leading-snug" style={{ color: tone ? TONE[tone] : INK_2 }}>{insight}</div>
        )}
        {share ? (
          <div className="mt-auto pt-3">
            <div className="fg-track" style={{ background: "rgba(20,20,24,.07)" }}>
              <i style={{ width: `${Math.min(100, Math.max(share.pct, share.pct > 0 ? 2 : 0))}%`, background: share.color }} />
            </div>
            {share.label && <div className="mt-1 text-[10.5px] tnum" style={{ color: "rgba(20,20,24,.45)" }}>{share.label}</div>}
          </div>
        ) : trend ? (
          <div className={insight ? "mt-2 flex-1 flex flex-col" : "flex-1 flex flex-col"}><Sparkline trend={trend} color={color} /></div>
        ) : !insight ? (
          <Sparkline color={color} />
        ) : <div className="flex-1" />}
        <div className="mt-1.5 pt-1.5 border-t flex justify-between text-[11px]" style={{ color: INK_2, borderColor: "rgba(20,20,24,.08)" }}>
          <span className="truncate">{caption}</span>
          {trailing && <span className="tnum shrink-0 pl-2">{trailing}</span>}
        </div>
      </div>
    </>
  );
  const cls = "fg-glass fg-widget fg-rise";
  const style = { "--i": i } as CSSProperties;
  return href ? (
    <Link href={href} className={cls} style={style}>{body}</Link>
  ) : (
    <div className={cls} style={style}>{body}</div>
  );
}

/** Status breakdown: segmented tick strip + tappable rows. */
export function GlassBreakdown({
  icon, title, total, rows, i = 0,
}: {
  icon: AppIconName;
  title: string;
  total: number;
  rows: { label: string; count: number; color: string; href: string }[];
  i?: number;
}) {
  const TICKS = 28;
  const ticks: string[] = [];
  rows.forEach((r) => {
    const n = total > 0 ? Math.round((r.count / total) * TICKS) : 0;
    for (let k = 0; k < n && ticks.length < TICKS; k++) ticks.push(r.color);
  });
  return (
    <div className="fg-glass fg-widget fg-rise" style={{ "--i": i } as CSSProperties}>
      <div className="flex items-center gap-2">
        <AppIcon name={icon} size={22} />
        <span className="text-[13px]" style={{ color: INK }}>{title}</span>
        <span className="ml-auto"><Chip>{total} total</Chip></span>
      </div>
      <div className="mt-4 fg-ticks">
        {Array.from({ length: TICKS }, (_, k) => (
          <i key={k} style={ticks[k] ? { background: ticks[k] } : undefined} />
        ))}
      </div>
      <ul className="mt-3 space-y-0.5">
        {rows.map((r) => (
          <li key={r.label}>
            <Link href={r.href} className="flex items-center gap-2 rounded-lg px-1.5 -mx-1.5 py-1 hover:bg-white/50 transition-colors">
              <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />
              <span className="text-[12.5px]" style={{ color: INK_2 }}>{r.label}</span>
              <span className="ml-auto text-[15px] font-light tnum" style={{ color: INK }}>{r.count}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Year money totals: collected figure, cumulative collection line, year switcher. */
export function GlassYearTotals({
  year, years, paidCents, outstandingCents, pastDueCents, trend, i = 0,
}: {
  year: string; years: string[]; paidCents: number; outstandingCents: number; pastDueCents: number;
  trend?: Trend; i?: number;
}) {
  return (
    <div className="fg-glass fg-widget fg-rise" style={{ "--i": i } as CSSProperties}>
      <div className="flex items-center gap-2">
        <AppIcon name="chart-bar" size={22} />
        <span className="text-[13px]" style={{ color: INK }}>Collected in</span>
        <form className="ml-auto flex items-center gap-1">
          <select name="year" defaultValue={year} aria-label="Year"
            className="rounded-full bg-white/70 px-2.5 py-1 text-[11.5px] outline-none" style={{ color: INK }}>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <button className="rounded-full px-2.5 py-1 text-[11.5px] font-medium" style={{ background: ACCENT, color: "#1a1f05" }}>Go</button>
        </form>
      </div>
      <div className="mt-4"><Money cents={paidCents} size={moneySize(paidCents)} /></div>
      <div className="mt-3 flex-1 flex flex-col"><Sparkline trend={trend} color="#22A45D" minHeight={56} /></div>
      <dl className="mt-3 pt-2.5 border-t grid grid-cols-2 gap-2 text-[11px]" style={{ borderColor: "rgba(20,20,24,.08)" }}>
        <div>
          <dt style={{ color: INK_2 }}>Outstanding</dt>
          <dd className="stat-figure text-[14px] font-light tnum" style={{ color: INK }}>{shortKES(outstandingCents)}</dd>
        </div>
        <div>
          <dt style={{ color: INK_2 }}>Past due</dt>
          <dd className="stat-figure text-[14px] font-light tnum" style={{ color: pastDueCents > 0 ? "#D23A3A" : INK }}>{shortKES(pastDueCents)}</dd>
        </div>
      </dl>
    </div>
  );
}

function shortKES(cents: number) {
  return `KSh ${Math.round(cents / 100).toLocaleString("en-KE")}`;
}

/**
 * Invoice mix as a widget: thin segmented ring with the count in thin
 * numerals, tappable status rows with their share, and one sentence on the
 * thing that needs attention (overdue share).
 */
export function GlassMix({
  rows, i = 0,
}: {
  rows: { key: string; label: string; count: number; color: string; href: string }[];
  i?: number;
}) {
  const total = rows.reduce((a, r) => a + r.count, 0);
  const R = 54, C = 2 * Math.PI * R, GAP = total > 1 ? 5 : 0;
  let offset = 0;
  const arcs = rows.filter((r) => r.count > 0).map((r) => {
    const len = (r.count / total) * C;
    const arc = { ...r, dash: Math.max(len - GAP, 0.01), offset };
    offset += len;
    return arc;
  });
  const overdue = rows.find((r) => r.key === "overdue")?.count ?? 0;
  const paid = rows.find((r) => r.key === "paid")?.count ?? 0;
  const share = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
  return (
    <div className="fg-glass fg-widget fg-rise" style={{ "--i": i } as CSSProperties}>
      <div className="flex items-center gap-2">
        <AppIcon name="receipt" size={22} />
        <span className="text-[13px]" style={{ color: INK }}>Invoice mix</span>
        {overdue > 0 && <span className="ml-auto"><Chip>{share(overdue)}% overdue</Chip></span>}
      </div>
      <div className="mt-4 flex flex-col sm:flex-row items-center gap-6 flex-1">
        <div className="relative h-[150px] w-[150px] shrink-0">
          <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90" aria-label={`${total} invoices`}>
            <circle cx="64" cy="64" r={R} fill="none" stroke="rgba(255,255,255,.7)" strokeWidth="9" />
            {arcs.map((a) => (
              <circle key={a.key} cx="64" cy="64" r={R} fill="none" stroke={a.color} strokeWidth="9" strokeLinecap="round"
                strokeDasharray={`${a.dash} ${C}`} strokeDashoffset={-a.offset - GAP / 2}>
                <title>{`${a.label}: ${a.count}`}</title>
              </circle>
            ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="fg-wnum" style={{ fontSize: 40, color: INK }}>{total}</span>
            <span className="text-[11px] -mt-0.5" style={{ color: INK_2 }}>invoices</span>
          </div>
        </div>
        <ul className="w-full space-y-0.5">
          {rows.map((r) => (
            <li key={r.key}>
              <Link href={r.href} className="flex items-center gap-2 rounded-lg px-1.5 -mx-1.5 py-1 hover:bg-white/50 transition-colors">
                <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />
                <span className="text-[12.5px]" style={{ color: INK_2 }}>{r.label}</span>
                <span className="ml-auto text-[11px] tnum" style={{ color: "rgba(20,20,24,.4)" }}>{share(r.count)}%</span>
                <span className="w-8 text-right text-[15px] font-light tnum" style={{ color: INK }}>{r.count}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-3 pt-2 border-t text-[11px]" style={{ borderColor: "rgba(20,20,24,.08)", color: INK_2 }}>
        {total === 0 ? "No invoices yet this year." :
          overdue > paid ? <span style={{ color: "#D23A3A" }}>More invoices are overdue ({overdue}) than paid ({paid}). Chase these first.</span>
          : overdue > 0 ? <>{paid} paid, <span style={{ color: "#D23A3A" }}>{overdue} overdue</span>: chasing those collects the most.</>
          : <span style={{ color: "#1E8E4E" }}>Nothing overdue. Every sent invoice is on time.</span>}
      </div>
    </div>
  );
}


/** A row of glass widgets at the top of a report or list. */
export function GlassRow({ children, cols = 4, className = "" }: { children: ReactNode; cols?: 2 | 3 | 4 | 5; className?: string }) {
  const grid = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4", 5: "sm:grid-cols-3 lg:grid-cols-5" }[cols];
  return (
    <GlassStage className={`mb-6 ${className}`}>
      <div className={`grid grid-cols-1 ${grid} gap-3`}>{children}</div>
    </GlassStage>
  );
}
