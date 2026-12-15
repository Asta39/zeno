"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

const field = "rounded-md border border-[var(--color-ink-200)] px-2 py-1.5 bg-white text-[13px]";

/** Period and comparison pickers for the KPI scorecard; changes apply at once. */
export function KpiFilters({
  period,
  compare,
  from,
  to,
  periods,
  compares,
}: {
  period: string;
  compare: string;
  from: string;
  to: string;
  periods: { key: string; label: string }[];
  compares: { key: string; label: string }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [p, setP] = useState(period);
  const [f, setF] = useState(from);
  const [t, setT] = useState(to);

  const go = (next: { period?: string; compare?: string; from?: string; to?: string }) => {
    const q = new URLSearchParams({ period: next.period ?? p, compare: next.compare ?? compare });
    if ((next.period ?? p) === "custom") {
      q.set("from", next.from ?? f);
      q.set("to", next.to ?? t);
    }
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
    </div>
  );
}
