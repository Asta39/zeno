"use client";

import { submitForm } from "@/lib/form-submit";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveSocialAccountAction, archiveSocialAccountAction, recordFollowersAction, savePillarAction, archivePillarAction } from "@/lib/social-actions";
import { SOCIAL_PLATFORMS } from "@/lib/social";
import { field, labelCls, primaryBtn, quietBtn } from "../styles";

function useRun() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string }>, after?: () => void) => {
    setError(null);
    start(async () => {
      const res = await fn();
      if (res.error !== undefined) return setError(res.error);
      after?.();
      router.refresh();
    });
  };
  return { error, pending, run };
}

export function AccountForm({ team, initial }: { team: { id: number; name: string }[]; initial?: { id: number; platform: string; handle: string; url: string | null; goal: string | null; ownerMemberId: number | null } }) {
  const [open, setOpen] = useState(false);
  const { error, pending, run } = useRun();
  if (!open) {
    return initial
      ? <button onClick={() => setOpen(true)} className="text-[12.5px] text-[var(--color-ink-500)] hover:underline">Edit</button>
      : <button onClick={() => setOpen(true)} className={primaryBtn}>Add account</button>;
  }
  return (
    <form
      onSubmit={submitForm((fd) => run(() => saveSocialAccountAction({
        id: initial?.id,
        platform: String(fd.get("platform")),
        handle: String(fd.get("handle") || ""),
        url: String(fd.get("url") || "") || null,
        goal: String(fd.get("goal") || "") || null,
        ownerMemberId: Number(fd.get("owner")) || null,
      }), () => setOpen(false)))}
      className="card p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 w-full my-3"
    >
      <label className="block">
        <span className={labelCls}>Platform</span>
        <select name="platform" className={field} defaultValue={initial?.platform ?? "instagram"}>
          {SOCIAL_PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
      </label>
      <label className="block">
        <span className={labelCls}>Handle</span>
        <input name="handle" className={field} defaultValue={initial?.handle} placeholder="@yourbrand" required />
      </label>
      <label className="block">
        <span className={labelCls}>Profile link</span>
        <input name="url" className={field} defaultValue={initial?.url ?? ""} placeholder="https://www.instagram.com/yourbrand" />
      </label>
      <label className="block">
        <span className={labelCls}>Looked after by</span>
        <select name="owner" className={field} defaultValue={initial?.ownerMemberId ?? ""}>
          <option value="">Nobody in particular</option>
          {team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </label>
      <label className="block sm:col-span-2">
        <span className={labelCls}>What this account is for</span>
        <input name="goal" className={field} defaultValue={initial?.goal ?? ""} placeholder="Bring in walk-ins for the Westlands shop" />
      </label>
      {error && <p className="text-[12.5px] text-[var(--color-bad)] sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <button className={primaryBtn} disabled={pending}>{pending ? "Saving…" : "Save account"}</button>
        <button type="button" className={quietBtn} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

export function FollowerEntry({ accountId, today }: { accountId: number; today: string }) {
  const { error, pending, run } = useRun();
  const [date, setDate] = useState(today);
  const [n, setN] = useState("");
  return (
    <div>
      <div className="flex items-center gap-1.5">
        <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className="rounded-lg border border-[var(--color-ink-200)] px-2 py-1 text-[12px] w-[130px]" aria-label="Date" />
        <input inputMode="numeric" value={n} onChange={(e) => setN(e.target.value.replace(/[^\d]/g, ""))} placeholder="Followers" className="rounded-lg border border-[var(--color-ink-200)] px-2 py-1 text-[12px] w-[90px] tnum" aria-label="Followers" />
        <button className="rounded-lg border border-[var(--color-ink-200)] bg-white px-2 py-1 text-[12px]" disabled={pending || !n} onClick={() => run(() => recordFollowersAction(accountId, date, Number(n)), () => setN(""))}>Save</button>
      </div>
      {error && <p className="text-[11.5px] text-[var(--color-bad)] mt-1">{error}</p>}
    </div>
  );
}

export function ArchiveToggle({ id, archived, kind }: { id: number; archived: boolean; kind: "account" | "pillar" }) {
  const { error, pending, run } = useRun();
  return (
    <>
      <button className="text-[12px] text-[var(--color-ink-500)] hover:underline" disabled={pending} onClick={() => run(() => (kind === "account" ? archiveSocialAccountAction(id, !archived) : archivePillarAction(id, !archived)))}>
        {archived ? "Restore" : "Archive"}
      </button>
      {error && <span className="text-[11.5px] text-[var(--color-bad)] ml-2">{error}</span>}
    </>
  );
}

const PILLAR_COLOURS = ["#6366f1", "#f59e0b", "#10b981", "#ef4444", "#0ea5e9", "#a855f7", "#ec4899", "#84cc16"];

export function PillarForm({ initial, used }: { initial?: { id: number; name: string; color: string; description: string | null }; used: string[] }) {
  const [open, setOpen] = useState(false);
  const { error, pending, run } = useRun();
  const [color, setColor] = useState(initial?.color ?? PILLAR_COLOURS.find((c) => !used.includes(c)) ?? PILLAR_COLOURS[0]);
  if (!open) {
    return initial
      ? <button onClick={() => setOpen(true)} className="text-[12.5px] text-[var(--color-ink-500)] hover:underline">Edit</button>
      : <button onClick={() => setOpen(true)} className={quietBtn}>Add pillar</button>;
  }
  return (
    <form
      onSubmit={submitForm((fd) => run(() => savePillarAction({ id: initial?.id, name: String(fd.get("name") || ""), color, description: String(fd.get("description") || "") || null }), () => setOpen(false)))}
      className="card p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 w-full my-3"
    >
      <label className="block">
        <span className={labelCls}>Name</span>
        <input name="name" className={field} defaultValue={initial?.name} placeholder="Behind the scenes" required />
      </label>
      <div>
        <span className={labelCls}>Colour</span>
        <div className="flex gap-1.5 mt-2">
          {PILLAR_COLOURS.map((c) => (
            <button type="button" key={c} onClick={() => setColor(c)} className={`h-6 w-6 rounded-full ${color === c ? "ring-2 ring-offset-2 ring-[var(--color-ink-900)]" : ""}`} style={{ background: c }} aria-label={c} />
          ))}
        </div>
      </div>
      <label className="block sm:col-span-2">
        <span className={labelCls}>What goes in it</span>
        <input name="description" className={field} defaultValue={initial?.description ?? ""} placeholder="How the work gets made, the team, the workshop" />
      </label>
      {error && <p className="text-[12.5px] text-[var(--color-bad)] sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <button className={primaryBtn} disabled={pending}>{pending ? "Saving…" : "Save pillar"}</button>
        <button type="button" className={quietBtn} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}
