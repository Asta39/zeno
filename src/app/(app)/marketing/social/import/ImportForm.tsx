"use client";

import { submitForm } from "@/lib/form-submit";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { importPostMetricsAction } from "@/lib/social-actions";
import { field, labelCls, primaryBtn } from "../styles";

const MISSING_LABEL: Record<string, string> = {
  reach: "reach", impressions: "impressions", views: "views", likes: "likes", comments: "comments", shares: "shares",
  saves: "saves", profileVisits: "profile visits", linkClicks: "link clicks", messages: "messages",
};

export function ImportForm({ accounts }: { accounts: { id: number; label: string }[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ updated: number; added: number; skipped: number; missing: string[] } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      onSubmit={submitForm((fd) => {
        setError(null);
        setResult(null);
        start(async () => {
          const res = await importPostMetricsAction(fd);
          if (res.error !== undefined) return setError(res.error);
          setResult(res);
          router.refresh();
        });
      })}
      className="card p-5 space-y-4"
    >
      <label className="block">
        <span className={labelCls}>CSV export</span>
        <input type="file" name="file" accept=".csv,text/csv" className={field} required />
      </label>
      <label className="block">
        <span className={labelCls}>Which account is it from?</span>
        <select name="accountId" className={field} defaultValue={accounts.length === 1 ? accounts[0].id : ""}>
          <option value="">Not sure / several</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
      </label>
      <label className="flex items-start gap-2 text-[13px]">
        <input type="checkbox" name="addUnmatched" defaultChecked className="mt-0.5" />
        <span>Add posts that aren't in Zeno yet as posted posts on that account<span className="block text-[11.5px] text-[var(--color-ink-400)]">Handy the first time, so past posts count in the reports.</span></span>
      </label>
      {error && <p className="text-[12.5px] text-[var(--color-bad)]">{error}</p>}
      {result && (
        <div className="rounded-lg bg-emerald-50 text-emerald-800 px-3 py-2 text-[12.5px]">
          Updated {result.updated} post{result.updated === 1 ? "" : "s"}, added {result.added}{result.skipped ? `, skipped ${result.skipped} (no match and no date)` : ""}.
          {result.missing.length > 0 && <span className="block text-[11.5px] mt-1">The file had no column for: {result.missing.map((m) => MISSING_LABEL[m] ?? m).join(", ")}.</span>}
        </div>
      )}
      <button className={primaryBtn} disabled={pending}>{pending ? "Importing…" : "Import results"}</button>
    </form>
  );
}
