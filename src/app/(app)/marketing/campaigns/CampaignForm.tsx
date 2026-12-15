"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveMarketingCampaignAction, deleteMarketingCampaignAction } from "@/lib/marketing-actions";
import { LEAD_SOURCES, CAMPAIGN_STATUSES } from "@/lib/marketing";
import { parseKES } from "@/lib/money";

const input =
  "w-full rounded-lg border border-[var(--color-ink-200)] bg-white px-3 py-2 text-[13px] outline-none focus:border-[var(--color-accent-500)] focus:ring-2 focus:ring-[var(--color-accent-100)] mt-1";
const labelCls = "text-[12px] font-medium text-[var(--color-ink-600)]";

export interface CampaignFormValues {
  id?: number;
  name: string;
  channel: string | null;
  goal: string | null;
  startDate: string | null;
  endDate: string | null;
  budgetCents: number;
  status: string;
  notes: string | null;
}

/** Create or edit a marketing campaign. Collapsed to a button until opened. */
export function CampaignForm({ initial, money, startOpen = false }: { initial?: CampaignFormValues; money: boolean; startOpen?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(startOpen);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const editing = !!initial?.id;

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className={editing
          ? "rounded-lg border border-[var(--color-ink-200)] bg-white hover:bg-[var(--color-ink-50)] text-[13px] font-medium px-3.5 py-2"
          : "rounded-lg bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] text-white text-[13px] font-medium px-4 py-2 whitespace-nowrap shrink-0"}
      >
        {editing ? "Edit campaign" : "New campaign"}
      </button>
    );
  }

  function submit(fd: FormData) {
    setError(null);
    start(async () => {
      const res = await saveMarketingCampaignAction({
        id: initial?.id,
        name: String(fd.get("name") || ""),
        channel: String(fd.get("channel") || "") || null,
        goal: String(fd.get("goal") || "") || null,
        startDate: String(fd.get("startDate") || "") || null,
        endDate: String(fd.get("endDate") || "") || null,
        budgetCents: money ? parseKES(String(fd.get("budget") || "0")) || 0 : undefined,
        status: String(fd.get("status") || "active"),
        notes: String(fd.get("notes") || "") || null,
      });
      if (res.error) return setError(res.error);
      setOpen(false);
      if (!editing && "id" in res) router.push(`/marketing/campaigns/${res.id}`);
      else router.refresh();
    });
  }

  function remove() {
    if (!initial?.id || !confirm("Delete this campaign? This can't be undone.")) return;
    setError(null);
    start(async () => {
      const res = await deleteMarketingCampaignAction(initial.id!);
      if (res.error) return setError(res.error);
      router.push("/marketing/campaigns");
    });
  }

  return (
    <form action={submit} className="card p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 w-full">
      <label className="block sm:col-span-2">
        <span className={labelCls}>Campaign name</span>
        <input name="name" required defaultValue={initial?.name ?? ""} className={input} placeholder="December festive offer" />
      </label>
      <label className="block">
        <span className={labelCls}>Main channel</span>
        <select name="channel" defaultValue={initial?.channel ?? ""} className={input}>
          <option value="">Mixed / not set</option>
          {LEAD_SOURCES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className={labelCls}>Status</span>
        <select name="status" defaultValue={initial?.status ?? "active"} className={input}>
          {CAMPAIGN_STATUSES.map((s) => (
            <option key={s.key} value={s.key}>{s.label}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className={labelCls}>Starts</span>
        <input type="date" name="startDate" defaultValue={initial?.startDate ?? ""} className={input} />
      </label>
      <label className="block">
        <span className={labelCls}>Ends</span>
        <input type="date" name="endDate" defaultValue={initial?.endDate ?? ""} className={input} />
      </label>
      {money && (
        <label className="block">
          <span className={labelCls}>Budget (KSh)</span>
          <input name="budget" inputMode="decimal" defaultValue={initial?.budgetCents ? String(initial.budgetCents / 100) : ""} className={input} placeholder="50,000" />
        </label>
      )}
      <label className={`block ${money ? "" : "sm:col-span-2"}`}>
        <span className={labelCls}>Goal</span>
        <input name="goal" defaultValue={initial?.goal ?? ""} className={input} placeholder="30 new customers from Instagram" />
      </label>
      <label className="block sm:col-span-2">
        <span className={labelCls}>Notes</span>
        <textarea name="notes" defaultValue={initial?.notes ?? ""} className={input + " h-16 resize-none"} placeholder="Offer, audience, creators, links…" />
      </label>
      {error && <div className="sm:col-span-2 text-[12.5px] text-[var(--color-bad)]">{error}</div>}
      <div className="sm:col-span-2 flex items-center gap-2">
        <button disabled={pending} className="rounded-lg bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] disabled:opacity-50 text-white text-[13px] font-medium px-4 py-2 whitespace-nowrap shrink-0">
          {pending ? "Saving…" : editing ? "Save changes" : "Create campaign"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-[13px] text-[var(--color-ink-500)] hover:text-[var(--color-ink-900)] px-3 py-2">
          Cancel
        </button>
        {editing && (
          <button type="button" onClick={remove} disabled={pending} className="ml-auto text-[12.5px] text-[var(--color-bad)] hover:underline">
            Delete
          </button>
        )}
      </div>
    </form>
  );
}
