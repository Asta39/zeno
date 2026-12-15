"use client";

import { useState } from "react";
import { runDepreciationAction } from "./actions";

export function DepreciationRunner() {
  const [loading, setLoading] = useState(false);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7)); // YYYY-MM

  async function handleRun() {
    if (!confirm(`Run depreciation for the month ending ${month}?`)) return;
    setLoading(true);
    try {
      // Last day of the selected month, built as a plain string — going
      // through toISOString() shifted it to the day before in UTC+3.
      const [y, m] = month.split("-").map(Number);
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const dateStr = `${month}-${String(lastDay).padStart(2, "0")}`;

      const res = await runDepreciationAction(dateStr);
      if (res.error) throw new Error(res.error);

      const notes = [
        res.alreadyRun ? `${res.alreadyRun} already done for ${month}` : "",
        res.fullyDepreciated ? `${res.fullyDepreciated} fully depreciated` : "",
      ].filter(Boolean);
      alert(`Depreciation posted for ${res.count} asset${res.count === 1 ? "" : "s"}.${notes.length ? ` Skipped: ${notes.join(", ")}.` : ""}`);
    } catch (e: any) {
      alert("Failed: " + e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex gap-2 items-center">
      <input
        type="month"
        value={month}
        onChange={e => setMonth(e.target.value)}
        className="rounded-md border border-[var(--color-ink-200)] bg-white px-2 py-1.5 text-[13px] outline-none focus:border-[var(--color-accent-500)] focus:ring-2 focus:ring-[var(--color-accent-100)]"
      />
      <button
        onClick={handleRun}
        disabled={loading}
        className="rounded-lg border border-[var(--color-ink-200)] hover:border-[var(--color-ink-400)] text-[13px] font-medium px-3 py-1.5 transition-colors disabled:opacity-50"
      >
        {loading ? "Running…" : "Run Depreciation"}
      </button>
    </div>
  );
}
