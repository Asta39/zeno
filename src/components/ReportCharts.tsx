"use client";

import { useState } from "react";

/**
 * Report charts in the glass-widget language: every chart carries one plain
 * sentence saying what it shows, so the reader gets the message before the
 * shape. Lines are smooth with an average guide; "bars" are ranked rows with a
 * thin track and share; "pies" are a segmented share strip with a legend.
 */

const COLORS = ["#2F6BFF", "#1E8E4E", "#F5A623", "#8B5CF6", "#D23A3A", "#14B8C4", "#E4568F", "#8A8F98"];
const INK = "rgba(20,20,24,.92)";
const INK_2 = "rgba(20,20,24,.56)";
const INK_3 = "rgba(20,20,24,.38)";

export interface ChartPoint {
  name: string;
  value: number;
}

const fmtMoney = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1e6 ? `${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M` : a >= 1e4 ? `${Math.round(a / 1e3)}K` : a.toLocaleString("en-KE", { maximumFractionDigits: 0 });
  return `${v < 0 ? "-" : ""}KSh ${s}`;
};
const fmtNum = (v: number) => v.toLocaleString("en-KE", { maximumFractionDigits: 1 });
const fmtFull = (v: number, money: boolean) =>
  money ? `KSh ${v.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : fmtNum(v);

function pctOf(part: number, whole: number) {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

/** One sentence that tells the reader what the chart means. */
function story(kind: "bar" | "line" | "pie", data: ChartPoint[], money: boolean, compare = false): string {
  const f = money ? fmtMoney : fmtNum;
  if (data.length === 0) return "";
  if (compare) {
    const [base, ...rest] = data;
    if (base.value <= 0) return `No ${base.name.toLowerCase()} this period to compare against.`;
    return `Against ${base.name.toLowerCase()}: ${rest.filter((d) => d.value >= 0).map((d) => `${d.name} ${pctOf(d.value, base.value)}%`).join(", ")}.`;
  }
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
  if (kind === "line") {
    if (data.length < 2) return `${f(data[0].value)} on ${data[0].name}.`;
    const peak = data.reduce((a, b) => (b.value > a.value ? b : a));
    const avg = data.reduce((s, d) => s + d.value, 0) / data.length;
    const last = data[data.length - 1];
    const vs = avg > 0 ? Math.round(((last.value - avg) / avg) * 100) : 0;
    if (last.value <= 0) return `Peak was ${f(peak.value)} in ${peak.name}. Nothing recorded yet for ${last.name}.`;
    const where = Math.abs(vs) < 5 ? "about average" : vs > 0 ? `${vs}% above average` : `${-vs}% below average`;
    return `Peak was ${f(peak.value)} in ${peak.name}. The latest, ${last.name}, is ${where}.`;
  }
  const sorted = [...data].sort((a, b) => b.value - a.value);
  const lead = sorted[0];
  if (kind === "pie" || data.length <= 3) {
    return `${lead.name} makes up ${pctOf(Math.max(0, lead.value), total)}% of the total.`;
  }
  const top3 = sorted.slice(0, 3).reduce((s, d) => s + Math.max(0, d.value), 0);
  const leadShare = pctOf(Math.max(0, lead.value), total);
  return leadShare >= 40
    ? `${lead.name} alone is ${leadShare}% of the total. Losing it would hurt.`
    : `The top 3 make up ${pctOf(top3, total)}% of the total; ${lead.name} leads.`;
}

function Shell({ title, sub, chip, children }: { title: string; sub?: string; chip?: string; children: React.ReactNode }) {
  return (
    <div className="card p-5 no-print flex flex-col">
      <div className="flex items-start gap-3">
        <div className="min-w-0">
          <h3 className="text-[13.5px]" style={{ color: INK }}>{title}</h3>
          {sub && <p className="mt-0.5 text-[12px] leading-snug" style={{ color: INK_2 }}>{sub}</p>}
        </div>
        {chip && (
          <span className="ml-auto shrink-0 rounded-full px-2.5 py-1 text-[11px] tnum" style={{ background: "rgba(20,20,24,.05)", color: INK_2 }}>
            {chip}
          </span>
        )}
      </div>
      <div className="mt-4 flex-1 flex flex-col">{children}</div>
    </div>
  );
}

export function LineView({ data, money, height, headline = true, unit = "" }: { data: ChartPoint[]; money: boolean; height: number; headline?: boolean; unit?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 600, H = 200, PX = 10, PT = 18, PB = 6;
  const vals = data.map((d) => d.value);
  const max = Math.max(...vals, 1) * 1.08;
  const min = Math.min(0, ...vals);
  const x = (i: number) => PX + (data.length > 1 ? (i / (data.length - 1)) * (W - PX * 2) : (W - PX * 2) / 2);
  const y = (v: number) => PT + (1 - (v - min) / (max - min)) * (H - PT - PB);
  const pts = data.map((d, i) => [x(i), y(d.value)] as const);
  const clamp = (v: number) => Math.min(H - PB, Math.max(PT, v));
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${clamp(p1[1] + (p2[1] - p0[1]) / 6)} ${p2[0] - (p3[0] - p1[0]) / 6},${clamp(p2[1] - (p3[1] - p1[1]) / 6)} ${p2[0]},${p2[1]}`;
  }
  const area = `${d} L${pts[pts.length - 1][0]},${y(min)} L${pts[0][0]},${y(min)} Z`;
  const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
  const peakI = vals.indexOf(Math.max(...vals));
  const last = pts.length - 1;
  const color = "#2F6BFF";
  const shown = hover ?? last;
  const step = Math.max(1, Math.ceil(data.length / 6));
  return (
    <div className="flex flex-col" style={{ height }}>
      {headline ? (
        <div className="flex items-baseline gap-2">
          <span className="stat-figure text-[26px] tnum" style={{ color: INK }}>{fmtFull(data[shown].value, money).replace(/\.00$/, "")}{unit}</span>
          <span className="text-[12px]" style={{ color: INK_3 }}>{data[shown].name}</span>
        </div>
      ) : (
        <div className="h-4 text-[11.5px] tnum" style={{ color: INK_2 }}>
          {hover !== null && <>{data[hover].name}: <span style={{ color: INK }}>{money ? fmtFull(data[hover].value, true) : fmtNum(data[hover].value)}{unit}</span></>}
        </div>
      )}
      <div className="relative flex-1 mt-2">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full overflow-visible"
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const rel = ((e.clientX - r.left) / r.width) * W;
            setHover(Math.max(0, Math.min(last, Math.round(((rel - PX) / (W - PX * 2)) * last))));
          }}
        >
          <defs>
            <linearGradient id="rc-area" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity=".16" />
              <stop offset="1" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <line x1={0} x2={W} y1={y(min)} y2={y(min)} stroke="rgba(20,20,24,.1)" vectorEffect="non-scaling-stroke" />
          <line x1={0} x2={W} y1={y(avg)} y2={y(avg)} stroke="rgba(20,20,24,.35)" strokeDasharray="1 5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          {data.length > 1 && <path d={area} fill="url(#rc-area)" />}
          {data.length > 1 && <path d={d} fill="none" stroke={color} strokeWidth="2.25" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={PT} y2={H - PB} stroke="rgba(20,20,24,.18)" vectorEffect="non-scaling-stroke" />}
        </svg>
        {/* Dots as HTML so they stay round under the non-uniform SVG scale. */}
        {[peakI, shown].filter((v, i, a) => a.indexOf(v) === i).map((i) => (
          <span
            key={i}
            className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{
              left: `${(x(i) / W) * 100}%`,
              top: `${(y(data[i].value) / H) * 100}%`,
              background: i === shown ? color : "white",
              border: `2px solid ${color}`,
            }}
          />
        ))}
        <span className="absolute left-0 -translate-y-full text-[10.5px] pb-0.5" style={{ top: `${(y(avg) / H) * 100}%`, color: INK_3 }}>
          avg {money ? fmtMoney(avg) : fmtNum(avg)}{unit}
        </span>
      </div>
      <div className="mt-2 flex justify-between text-[10.5px] tnum" style={{ color: INK_3 }}>
        {data.map((p, i) => (i % step === 0 || i === last ? <span key={i}>{p.name}</span> : null))}
      </div>
    </div>
  );
}

export function RankView({ data, money, compare }: { data: ChartPoint[]; money: boolean; compare?: boolean }) {
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
  const max = Math.max(...data.map((d) => Math.abs(d.value)), 1);
  return (
    <ul className="space-y-3">
      {data.map((d, i) => {
        const neg = d.value < 0;
        return (
          <li key={d.name + i} title={fmtFull(d.value, money)}>
            <div className="flex items-baseline gap-2 text-[12.5px]">
              {!compare && <span className="w-4 shrink-0 tnum text-[11px]" style={{ color: INK_3 }}>{i + 1}</span>}
              <span className="truncate" style={{ color: INK }}>{d.name}</span>
              <span className="ml-auto shrink-0 tnum font-light text-[13.5px]" style={{ color: neg ? "#D23A3A" : INK }}>
                {money ? fmtMoney(d.value) : fmtNum(d.value)}
              </span>
              <span className="w-9 shrink-0 text-right tnum text-[11px]" style={{ color: INK_3 }}>
                {neg || (compare && i === 0) ? "" : `${pctOf(d.value, compare ? data[0].value : total)}%`}
              </span>
            </div>
            <div className={`${compare ? "" : "ml-6 "}mt-1.5 fg-track`} style={{ height: 5, background: "rgba(20,20,24,.06)" }}>
              <i style={{ width: `${(Math.abs(d.value) / max) * 100}%`, background: neg ? "#D23A3A" : i === 0 ? "#2F6BFF" : "rgba(47,107,255,.45)" }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function ShareView({ data, money }: { data: ChartPoint[]; money: boolean }) {
  const pos = data.filter((d) => d.value > 0);
  const total = pos.reduce((s, d) => s + d.value, 0);
  return (
    <div>
      <div className="flex h-3 w-full gap-[3px] overflow-hidden rounded-full">
        {pos.map((d, i) => (
          <span key={d.name} className="h-full rounded-full" style={{ width: `${(d.value / total) * 100}%`, minWidth: 6, background: COLORS[i % COLORS.length] }} title={`${d.name}: ${fmtFull(d.value, money)}`} />
        ))}
      </div>
      <ul className="mt-4 space-y-1.5">
        {pos.map((d, i) => (
          <li key={d.name} className="flex items-center gap-2 text-[12.5px]">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
            <span className="truncate" style={{ color: INK_2 }}>{d.name}</span>
            <span className="ml-auto tnum font-light text-[13.5px]" style={{ color: INK }}>{money ? fmtMoney(d.value) : fmtNum(d.value)}</span>
            <span className="w-9 text-right tnum text-[11px]" style={{ color: INK_3 }}>{pctOf(d.value, total)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Small analytics chart for a report page. `money` scales/labels values as KES
 * (pass values already in shillings, not cents).
 */
export function ReportChart({
  title,
  kind,
  data,
  money = true,
  height = 260,
  compare = false,
}: {
  title: string;
  kind: "bar" | "line" | "pie";
  data: ChartPoint[];
  money?: boolean;
  height?: number;
  /** Bars that compare figures against the first one (not a ranking):
   *  no rank numbers, shares are "% of the first", no summed total. */
  compare?: boolean;
}) {
  const empty = data.length === 0 || data.every((d) => d.value === 0);
  const total = data.reduce((s, d) => s + d.value, 0);
  const chip = empty || compare ? undefined : kind === "line" ? `${data.length} points` : money ? `${fmtMoney(total)} total` : `${fmtNum(total)} total`;
  return (
    <Shell title={title} sub={empty ? undefined : story(kind, data, money, compare)} chip={chip}>
      {empty ? (
        <div className="flex-1 grid place-items-center text-[12.5px] py-10" style={{ color: INK_3 }}>
          Nothing to chart for this period.
        </div>
      ) : kind === "line" ? (
        <LineView data={data} money={money} height={height - 40} />
      ) : kind === "pie" ? (
        <ShareView data={data} money={money} />
      ) : (
        <RankView data={data} money={money} compare={compare} />
      )}
    </Shell>
  );
}
