"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { movePostAction, markPostedAction, savePostMetricsAction, duplicatePostAction, deletePostAction, type MetricsInput } from "@/lib/social-actions";
import { POST_STATUSES, engagementRate, engagements } from "@/lib/social";
import { field, labelCls, primaryBtn, quietBtn, STATUS_TONE } from "./styles";

function useAction() {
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
  return { error, pending, run, router };
}

/** The review flow: where the post is, and the next moves this person may make. */
export function StatusPanel({ id, status, canApprove, reviewNote, approvedBy, today, planDate, planTime }: {
  id: number; status: string; canApprove: boolean; reviewNote: string | null; approvedBy: string | null; today: string; planDate: string | null; planTime: string | null;
}) {
  const { error, pending, run } = useAction();
  const [note, setNote] = useState("");
  const [posting, setPosting] = useState(false);
  const [postedAt, setPostedAt] = useState(`${planDate && planDate <= today ? planDate : today}T${planTime ?? "12:00"}`);
  const [url, setUrl] = useState("");
  const idx = POST_STATUSES.findIndex((s) => s.key === status);
  const move = (to: string, withNote = false) => run(() => movePostAction(id, to, withNote ? note : null), () => setNote(""));
  const canPost = canApprove || status === "approved" || status === "scheduled";

  return (
    <div className="card p-5 space-y-4">
      <div className="flex flex-wrap gap-1">
        {POST_STATUSES.map((s, i) => (
          <span key={s.key} className={`rounded-full px-2.5 py-1 text-[11.5px] ${s.key === status ? STATUS_TONE[s.key] + " font-semibold" : i < idx ? "text-[var(--color-ink-500)]" : "text-[var(--color-ink-300)]"}`}>
            {s.label}
          </span>
        ))}
      </div>
      {reviewNote && (
        <p className="text-[12.5px] rounded-lg bg-[var(--color-ink-50)] px-3 py-2"><span className="font-medium">Reviewer’s note:</span> {reviewNote}</p>
      )}
      {approvedBy && (status === "approved" || status === "scheduled" || status === "posted") && (
        <p className="text-[12px] text-[var(--color-ink-500)]">Approved by {approvedBy}.</p>
      )}

      {status === "in_review" && canApprove && (
        <div className="space-y-2">
          <textarea className={field + " min-h-[64px]"} placeholder="Note for the writer (optional when approving)" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <button className={primaryBtn} disabled={pending} onClick={() => move("approved", true)}>Approve</button>
            <button className={quietBtn} disabled={pending || !note.trim()} onClick={() => move("drafting", true)} title={note.trim() ? "" : "Add a note saying what to change"}>Send back with note</button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(status === "idea") && <button className={quietBtn} disabled={pending} onClick={() => move("drafting")}>Start drafting</button>}
        {(status === "idea" || status === "drafting") && !canApprove && <button className={primaryBtn} disabled={pending} onClick={() => move("in_review")}>Send for review</button>}
        {(status === "idea" || status === "drafting") && canApprove && <button className={primaryBtn} disabled={pending} onClick={() => move("approved")}>Approve</button>}
        {status === "in_review" && !canApprove && <span className="text-[12.5px] text-[var(--color-ink-500)]">Waiting for approval.</span>}
        {status === "approved" && <button className={quietBtn} disabled={pending} onClick={() => move("scheduled")}>Mark as scheduled</button>}
        {status !== "posted" && canPost && !posting && <button className={quietBtn} disabled={pending} onClick={() => setPosting(true)}>Mark as posted</button>}
        {(status === "in_review" || status === "approved" || status === "scheduled") && !canApprove && (
          <button className="text-[12.5px] text-[var(--color-ink-500)] hover:underline" disabled={pending} onClick={() => move("drafting")}>Back to drafting</button>
        )}
        {(status === "approved" || status === "scheduled") && canApprove && (
          <button className="text-[12.5px] text-[var(--color-ink-500)] hover:underline" disabled={pending} onClick={() => move("drafting")}>Back to drafting</button>
        )}
      </div>

      {posting && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-[var(--color-ink-100)] p-3">
          <label className="block">
            <span className={labelCls}>Went out at</span>
            <input type="datetime-local" className={field} value={postedAt} max={`${today}T23:59`} onChange={(e) => setPostedAt(e.target.value)} />
          </label>
          <label className="block">
            <span className={labelCls}>Link to the post</span>
            <input className={field} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.instagram.com/p/…" />
          </label>
          <div className="sm:col-span-2 flex gap-2">
            <button className={primaryBtn} disabled={pending} onClick={() => run(() => markPostedAction(id, postedAt, url || null), () => setPosting(false))}>Save</button>
            <button className={quietBtn} onClick={() => setPosting(false)}>Cancel</button>
          </div>
        </div>
      )}
      {error && <p className="text-[12.5px] text-[var(--color-bad)]">{error}</p>}
      <p className="text-[11.5px] text-[var(--color-ink-400)]">Zeno doesn’t publish to the platforms yet: post it in the app, then mark it posted here with its link.</p>
    </div>
  );
}

const METRIC_FIELDS: { key: keyof MetricsInput; label: string }[] = [
  { key: "reach", label: "Reach" },
  { key: "impressions", label: "Impressions" },
  { key: "views", label: "Views" },
  { key: "likes", label: "Likes" },
  { key: "comments", label: "Comments" },
  { key: "shares", label: "Shares" },
  { key: "saves", label: "Saves" },
  { key: "profileVisits", label: "Profile visits" },
  { key: "linkClicks", label: "Link clicks" },
  { key: "messages", label: "DMs" },
  { key: "leads", label: "Leads" },
];

export function MetricsPanel({ id, initial, updatedAt }: { id: number; initial: Record<string, number | null>; updatedAt: string | null }) {
  const { error, pending, run } = useAction();
  const [m, setM] = useState<Record<string, string>>(Object.fromEntries(METRIC_FIELDS.map((f) => [f.key, initial[f.key] === null || initial[f.key] === undefined ? "" : String(initial[f.key])])));
  const nums = Object.fromEntries(METRIC_FIELDS.map((f) => [f.key, m[f.key] === "" ? null : Number(m[f.key])])) as MetricsInput;
  const rate = engagementRate({ reach: nums.reach ?? null, impressions: nums.impressions ?? null, views: nums.views ?? null, likes: nums.likes ?? null, comments: nums.comments ?? null, shares: nums.shares ?? null, saves: nums.saves ?? null });
  const eng = engagements({ reach: null, impressions: null, views: null, likes: nums.likes ?? null, comments: nums.comments ?? null, shares: nums.shares ?? null, saves: nums.saves ?? null });

  return (
    <div className="card p-5">
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="text-[14px] font-semibold">Results</h2>
        <span className="text-[12px] text-[var(--color-ink-500)]">{eng.toLocaleString("en-KE")} engagements{rate !== null ? ` · ${(rate * 100).toFixed(1)}% of reach` : ""}</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {METRIC_FIELDS.map((f) => (
          <label key={f.key} className="block">
            <span className={labelCls}>{f.label}</span>
            <input inputMode="numeric" className={field + " tnum"} value={m[f.key]} onChange={(e) => setM((s) => ({ ...s, [f.key]: e.target.value.replace(/[^\d]/g, "") }))} />
          </label>
        ))}
      </div>
      {error && <p className="text-[12.5px] text-[var(--color-bad)] mt-2">{error}</p>}
      <div className="flex items-center gap-3 mt-4">
        <button className={primaryBtn} disabled={pending} onClick={() => run(() => savePostMetricsAction(id, nums))}>{pending ? "Saving…" : "Save results"}</button>
        {updatedAt && <span className="text-[11.5px] text-[var(--color-ink-400)]">Last updated {updatedAt.slice(0, 10)}</span>}
      </div>
      <p className="text-[11.5px] text-[var(--color-ink-400)] mt-3">Copy these from the platform’s insights about 7 days after posting, or import many at once from a CSV export.</p>
    </div>
  );
}

export function PostMoreActions({ id, accounts, canDelete }: { id: number; accounts: { id: number; label: string }[]; canDelete: boolean }) {
  const { error, pending, run, router } = useAction();
  const [target, setTarget] = useState("");
  return (
    <div className="card p-5 space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block min-w-[200px] flex-1">
          <span className={labelCls}>Post the same on another account</span>
          <select className={field} value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Choose account…</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </label>
        <button
          className={quietBtn}
          disabled={pending || !target}
          onClick={() => run(async () => {
            const res = await duplicatePostAction(id, Number(target));
            if (res.error === undefined) router.push(`/marketing/social/${res.id}`);
            return res;
          })}
        >
          Duplicate
        </button>
      </div>
      {canDelete && (
        <button
          className="text-[12.5px] text-[var(--color-bad)] hover:underline"
          disabled={pending}
          onClick={() => {
            if (!confirm("Delete this post? This can't be undone.")) return;
            run(async () => {
              const res = await deletePostAction(id);
              if (res.error === undefined) router.push("/marketing/social");
              return res;
            });
          }}
        >
          Delete post
        </button>
      )}
      {error && <p className="text-[12.5px] text-[var(--color-bad)]">{error}</p>}
    </div>
  );
}

