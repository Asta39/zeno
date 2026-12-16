"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { savePostAction } from "@/lib/social-actions";
import { POST_FORMATS, checkCaption, platformByKey, assetKindLabel } from "@/lib/social";
import { field, labelCls, primaryBtn } from "./styles";

export interface PostFormValues {
  id?: number;
  accountId: number | null;
  title: string;
  format: string | null;
  pillarId: number | null;
  caption: string | null;
  link: string | null;
  assetIds: number[];
  marketingCampaignId: number | null;
  assigneeMemberId: number | null;
  planDate: string | null;
  planTime: string | null;
  paid: boolean;
}

interface Options {
  accounts: { id: number; platform: string; handle: string; archived: boolean }[];
  pillars: { id: number; name: string; color: string; archived: boolean }[];
  campaigns: { id: number; name: string; status: string }[];
  team: { id: number; name: string }[];
  assets: { id: number; kind: string; name: string; url: string | null; textValue: string | null; mime: string | null }[];
}

export function PostForm({ initial, options, locked }: { initial: PostFormValues; options: Options; locked?: boolean }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = <K extends keyof PostFormValues>(k: K, val: PostFormValues[K]) => setV((s) => ({ ...s, [k]: val }));

  const account = options.accounts.find((a) => a.id === v.accountId);
  const check = checkCaption(v.caption ?? "", account?.platform);
  const platform = platformByKey(account?.platform);
  const textAssets = options.assets.filter((a) => a.kind === "caption" || a.kind === "hashtags");
  const mediaAssets = options.assets.filter((a) => !["caption", "hashtags", "colour", "font"].includes(a.kind));

  function submit() {
    setError(null);
    start(async () => {
      const res = await savePostAction(v);
      if (res.error !== undefined) return setError(res.error);
      if (!v.id) router.push(`/marketing/social/${res.id}`);
      else router.refresh();
    });
  }

  return (
    <form action={submit} className="card p-5 space-y-4">
      {locked && (
        <p className="text-[12px] rounded-lg bg-sky-50 text-sky-800 px-3 py-2">This post is approved. Saving changes sends it back for review.</p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block sm:col-span-2">
          <span className={labelCls}>Working title</span>
          <input className={field} value={v.title} onChange={(e) => set("title", e.target.value)} placeholder="December offer reel" required maxLength={120} />
        </label>
        <label className="block">
          <span className={labelCls}>Account</span>
          <select className={field} value={v.accountId ?? ""} onChange={(e) => set("accountId", Number(e.target.value) || null)}>
            <option value="">Not decided yet</option>
            {options.accounts.filter((a) => !a.archived || a.id === v.accountId).map((a) => (
              <option key={a.id} value={a.id}>{platformByKey(a.platform)?.label ?? a.platform} {a.handle}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={labelCls}>Format</span>
          <select className={field} value={v.format ?? ""} onChange={(e) => set("format", e.target.value || null)}>
            <option value="">Not decided yet</option>
            {POST_FORMATS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
        </label>
        <label className="block">
          <span className={labelCls}>Planned date</span>
          <input type="date" className={field} value={v.planDate ?? ""} onChange={(e) => set("planDate", e.target.value || null)} />
        </label>
        <label className="block">
          <span className={labelCls}>Time <span className="font-normal text-[var(--color-ink-400)]">(optional)</span></span>
          <input type="time" className={field} value={v.planTime ?? ""} onChange={(e) => set("planTime", e.target.value || null)} />
        </label>
        <label className="block">
          <span className={labelCls}>Content pillar</span>
          <select className={field} value={v.pillarId ?? ""} onChange={(e) => set("pillarId", Number(e.target.value) || null)}>
            <option value="">None</option>
            {options.pillars.filter((p) => !p.archived || p.id === v.pillarId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="block">
          <span className={labelCls}>Assigned to</span>
          <select className={field} value={v.assigneeMemberId ?? ""} onChange={(e) => set("assigneeMemberId", Number(e.target.value) || null)}>
            <option value="">Nobody yet</option>
            {options.team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
        {options.campaigns.length > 0 && (
          <label className="block">
            <span className={labelCls}>Marketing campaign</span>
            <select className={field} value={v.marketingCampaignId ?? ""} onChange={(e) => set("marketingCampaignId", Number(e.target.value) || null)}>
              <option value="">None</option>
              {options.campaigns.filter((c) => c.status !== "done" || c.id === v.marketingCampaignId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
        <label className="flex items-center gap-2 self-end pb-2 text-[13px]">
          <input type="checkbox" checked={v.paid} onChange={(e) => set("paid", e.target.checked)} />
          Paid / boosted post
        </label>
      </div>

      <label className="block">
        <span className="flex items-center justify-between">
          <span className={labelCls}>Caption</span>
          <span className={`text-[11.5px] tnum ${check.problems.length ? "text-[var(--color-bad)]" : "text-[var(--color-ink-400)]"}`}>
            {check.chars.toLocaleString("en-KE")}{platform ? ` / ${platform.maxChars.toLocaleString("en-KE")}` : ""} characters · {check.hashtags} hashtag{check.hashtags === 1 ? "" : "s"}{platform?.maxHashtags ? ` / ${platform.maxHashtags}` : ""}
          </span>
        </span>
        <textarea className={field + " min-h-[140px]"} value={v.caption ?? ""} onChange={(e) => set("caption", e.target.value)} placeholder="Hook first: the first line is all most people read." />
      </label>
      {check.problems.map((p) => <p key={p} className="text-[12px] text-[var(--color-bad)] -mt-2">{p}</p>)}
      {platform && (v.caption?.length ?? 0) > platform.visible && (
        <p className="text-[11.5px] text-[var(--color-ink-500)] -mt-2">Shown before “more” on {platform.label}: “{check.preview}…”</p>
      )}
      {textAssets.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 -mt-1 text-[11.5px]">
          <span className="text-[var(--color-ink-400)]">Insert saved:</span>
          {textAssets.slice(0, 12).map((a) => (
            <button type="button" key={a.id} onClick={() => set("caption", `${(v.caption ?? "").trimEnd()}${v.caption ? "\n\n" : ""}${a.textValue ?? ""}`)} className="rounded-full border border-[var(--color-ink-200)] bg-white px-2 py-0.5 hover:bg-[var(--color-ink-50)]">
              {a.name}
            </button>
          ))}
        </div>
      )}

      <label className="block">
        <span className={labelCls}>Link in the post <span className="font-normal text-[var(--color-ink-400)]">(use a tracked link from Leads to count clicks)</span></span>
        <input className={field} value={v.link ?? ""} onChange={(e) => set("link", e.target.value || null)} placeholder="https://…" />
      </label>

      {mediaAssets.length > 0 && (
        <div>
          <span className={labelCls}>Assets</span>
          <div className="mt-1 flex flex-wrap gap-2">
            {mediaAssets.slice(0, 40).map((a) => {
              const on = v.assetIds.includes(a.id);
              return (
                <button
                  type="button"
                  key={a.id}
                  onClick={() => set("assetIds", on ? v.assetIds.filter((x) => x !== a.id) : [...v.assetIds, a.id])}
                  className={`rounded-lg border text-left overflow-hidden w-[92px] ${on ? "border-[var(--color-accent-500)] ring-2 ring-[var(--color-accent-100)]" : "border-[var(--color-ink-200)]"}`}
                  aria-pressed={on}
                >
                  {a.url && a.mime?.startsWith("image/") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.url} alt="" className="h-[60px] w-full object-cover" />
                  ) : (
                    <div className="h-[60px] grid place-items-center text-[10.5px] text-[var(--color-ink-400)] bg-[var(--color-ink-50)]">{assetKindLabel(a.kind)}</div>
                  )}
                  <div className="px-1.5 py-1 text-[10.5px] truncate">{a.name}</div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {error && <p className="text-[12.5px] text-[var(--color-bad)]">{error}</p>}
      <div className="flex gap-2">
        <button className={primaryBtn} disabled={pending}>{pending ? "Saving…" : v.id ? "Save changes" : "Create post"}</button>
      </div>
    </form>
  );
}
