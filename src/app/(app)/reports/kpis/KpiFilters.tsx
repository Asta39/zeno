"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

const field = "rounded-md border border-[var(--color-ink-200)] px-2 py-1.5 bg-white text-[13px]";

/**
 * Period, comparison and (on the KPI scorecard) staff pickers; changes apply
 * at once. The Staff select shows only when there are two or more options;
 * its value `""` means Whole business. Every change keeps the other picks.
 */
export function KpiFilters({
  period,
  compare,
  from,
  to,
  periods,
  compares,
  staffOptions = [],
  staff = "",
}: {
  period: string;
  compare: string;
  from: string;
  to: string;
  periods: { key: string; label: string }[];
  compares: { key: string; label: string }[];
  staffOptions?: { value: string; label: string }[];
  staff?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [p, setP] = useState(period);
  const [f, setF] = useState(from);
  const [t, setT] = useState(to);

  const go = (next: { period?: string; compare?: string; from?: string; to?: string; staff?: string }) => {
    const q = new URLSearchParams({ period: next.period ?? p, compare: next.compare ?? compare });
    if ((next.period ?? p) === "custom") {
      q.set("from", next.from ?? f);
      q.set("to", next.to ?? t);
    }
    const s = next.staff ?? staff;
    if (s) q.set("staff", s);
    router.push(`${pathname}?${q}`);
  };

  return (
    <div className="no-print flex items-end gap-3 mb-5 flex-wrap text-[13px]">
      <label className="flex flex-col gap-1">
        <span className="text-[11.5px] text-[var(--color-ink-500)]">Period</span>
        <select className={field} value={p} onChange={(e) => { setP(e.target.value); if (e.target.value !== "custom") go({ period: e.target.value }); }}>
          {periods.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </label>
      {p === "custom" && (
        <>
          <label className="flex flex-col gap-1">
            <span className="text-[11.5px] text-[var(--color-ink-500)]">From</span>
            <input type="date" className={field} value={f} onChange={(e) => setF(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11.5px] text-[var(--color-ink-500)]">To</span>
            <input type="date" className={field} value={t} onChange={(e) => setT(e.target.value)} />
          </label>
          <button type="button" onClick={() => go({ period: "custom" })}
            className="rounded-md bg-[var(--color-ink-900)] text-white px-3 py-1.5 text-[13px] font-medium">
            Apply
          </button>
        </>
      )}
      <label className="flex flex-col gap-1">
        <span className="text-[11.5px] text-[var(--color-ink-500)]">Compare with</span>
        <select className={field} value={compare} onChange={(e) => go({ compare: e.target.value })}>
          {compares.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </label>
      {staffOptions.length > 1 && (
        <label className="flex flex-col gap-1">
          <span className="text-[11.5px] text-[var(--color-ink-500)]">Staff</span>
          <select className={field} value={staff} onChange={(e) => go({ staff: e.target.value })}>
            {staffOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}
