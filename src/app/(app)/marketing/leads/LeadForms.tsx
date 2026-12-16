"use client";

import { submitForm } from "@/lib/form-submit";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveLeadFormAction, setLeadFormActiveAction, saveTrackedLinkAction, setTrackedLinkActiveAction, saveBioSettingsAction, addBioLinkAction, updateBioLinkAction, type FormInput } from "@/lib/lead-actions";
import { LEAD_SOURCES } from "@/lib/marketing";
import { LINK_MEDIUMS } from "@/lib/leads";
import { field, labelCls, primaryBtn, quietBtn } from "../social/styles";

function useRun() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string }>, after?: (res: never) => void) => {
    setError(null);
    start(async () => {
      const res = await fn();
      if (res.error !== undefined) return setError(res.error);
      after?.(res as never);
      router.refresh();
    });
  };
  return { error, pending, run, router };
}

type Opt = { id: number; name: string };

export function LeadFormEditor({ initial, campaigns, team }: { initial: FormInput; campaigns: Opt[]; team: Opt[] }) {
  const { error, pending, run, router } = useRun();
  const [v, setV] = useState(initial);
  const set = <K extends keyof FormInput>(k: K, val: FormInput[K]) => setV((s) => ({ ...s, [k]: val }));
  const toggle = (k: "askEmail" | "requireEmail" | "askCompany" | "askMessage" | "askSource", label: string) => (
    <label className="flex items-center gap-2 text-[13px]">
      <input type="checkbox" checked={v[k]} onChange={(e) => set(k, e.target.checked)} /> {label}
    </label>
  );
  return (
    <form
      action={() => run(() => saveLeadFormAction(v), (res: { id: number }) => { if (!v.id) router.push(`/marketing/leads/forms/${res.id}`); })}
      className="card p-5 space-y-4"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block">
          <span className={labelCls}>Title people see</span>
          <input className={field} value={v.title} onChange={(e) => set("title", e.target.value)} placeholder="Get a quote" required />
        </label>
        <label className="block">
          <span className={labelCls}>Address <span className="font-normal text-[var(--color-ink-400)]">(…/f/<b>this</b>)</span></span>
          <input className={field} value={v.slug ?? ""} onChange={(e) => set("slug", e.target.value)} placeholder="made from the title" />
        </label>
        <label className="block sm:col-span-2">
          <span className={labelCls}>Intro</span>
          <textarea className={field + " min-h-[70px]"} value={v.intro ?? ""} onChange={(e) => set("intro", e.target.value)} placeholder="Tell us what you need and we'll call you back within a day." />
        </label>
      </div>
      <div>
        <div className={labelCls}>Ask for</div>
        <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
          <span className="text-[13px] text-[var(--color-ink-500)]">Name and phone (always)</span>
          {toggle("askEmail", "Email")}
          {toggle("requireEmail", "Make email required")}
          {toggle("askCompany", "Business name")}
          {toggle("askMessage", "A message")}
          {toggle("askSource", "“How did you hear about us?”")}
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block sm:col-span-2">
          <span className={labelCls}>Marketing consent wording <span className="font-normal text-[var(--color-ink-400)]">(an unticked box; leave blank for the standard wording)</span></span>
          <input className={field} value={v.consentText ?? ""} onChange={(e) => set("consentText", e.target.value)} placeholder="Send me offers and news by SMS and email. I can opt out any time." />
        </label>
        <label className="block sm:col-span-2">
          <span className={labelCls}>Thank-you message</span>
          <input className={field} value={v.thankYou ?? ""} onChange={(e) => set("thankYou", e.target.value)} placeholder="Thanks! We'll call you within one working day." />
        </label>
        <label className="block">
          <span className={labelCls}>Credit sign-ups to campaign</span>
          <select className={field} value={v.marketingCampaignId ?? ""} onChange={(e) => set("marketingCampaignId", Number(e.target.value) || null)}>
            <option value="">None (a tracked link's campaign still counts)</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="block">
          <span className={labelCls}>New leads go to</span>
          <select className={field} value={v.assignMemberId ?? ""} onChange={(e) => set("assignMemberId", Number(e.target.value) || null)}>
            <option value="">Nobody: notify owner, marketing and sales</option>
            {team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="text-[12.5px] text-[var(--color-bad)]">{error}</p>}
      <button className={primaryBtn} disabled={pending}>{pending ? "Saving…" : v.id ? "Save form" : "Create form"}</button>
    </form>
  );
}

export function ActiveToggle({ id, active, kind }: { id: number; active: boolean; kind: "form" | "link" }) {
  const { error, pending, run } = useRun();
  return (
    <>
      <button className="text-[12.5px] text-[var(--color-accent-700,#4d5d0a)] hover:underline" disabled={pending} onClick={() => run(() => (kind === "form" ? setLeadFormActiveAction(id, !active) : setTrackedLinkActiveAction(id, !active)))}>
        {active ? "Turn off" : "Turn on"}
      </button>
      {error && <span className="block text-[11px] text-[var(--color-bad)]">{error}</span>}
    </>
  );
}

export function TrackedLinkForm({ campaigns, defaultDestination, initial }: { campaigns: Opt[]; defaultDestination: string; initial?: { id: number; label: string; destination: string; source: string | null; medium: string | null; marketingCampaignId: number | null } }) {
  const { error, pending, run, router } = useRun();
  const [open, setOpen] = useState(false);
  if (!open) return initial ? <button onClick={() => setOpen(true)} className={quietBtn}>Edit link</button> : <button onClick={() => setOpen(true)} className={primaryBtn}>New tracked link</button>;
  return (
    <form
      onSubmit={submitForm((fd) => run(() => saveTrackedLinkAction({
        id: initial?.id,
        label: String(fd.get("label") || ""),
        destination: String(fd.get("destination") || ""),
        source: String(fd.get("source") || "") || null,
        medium: String(fd.get("medium") || "") || null,
        marketingCampaignId: Number(fd.get("campaign")) || null,
        code: String(fd.get("code") || "") || null,
      }), (res: { id: number }) => { setOpen(false); if (!initial) router.push(`/marketing/leads/links/${res.id}`); }))}
      className="card p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 w-full"
    >
      <label className="block">
        <span className={labelCls}>Name</span>
        <input name="label" className={field} defaultValue={initial?.label} placeholder="Westlands poster, December" required />
      </label>
      <label className="block">
        <span className={labelCls}>Sends people to</span>
        <input name="destination" className={field} defaultValue={initial?.destination ?? defaultDestination} placeholder="https://… or one of your forms" required />
      </label>
      <label className="block">
        <span className={labelCls}>Source</span>
        <select name="source" className={field} defaultValue={initial?.source ?? ""}>
          <option value="">Not set</option>
          {LEAD_SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
      <label className="block">
        <span className={labelCls}>Used in</span>
        <select name="medium" className={field} defaultValue={initial?.medium ?? ""}>
          <option value="">Not set</option>
          {LINK_MEDIUMS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
        </select>
      </label>
      <label className="block">
        <span className={labelCls}>Campaign</span>
        <select name="campaign" className={field} defaultValue={initial?.marketingCampaignId ?? ""}>
          <option value="">None</option>
          {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      {!initial && (
        <label className="block">
          <span className={labelCls}>Short code <span className="font-normal text-[var(--color-ink-400)]">(optional, can't change later)</span></span>
          <input name="code" className={field} placeholder="random if blank, e.g. xmas-poster" />
        </label>
      )}
      {error && <p className="text-[12.5px] text-[var(--color-bad)] sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <button className={primaryBtn} disabled={pending}>{pending ? "Saving…" : "Save link"}</button>
        <button type="button" className={quietBtn} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

export function BioSettings({ initial, forms }: { initial: { enabled: boolean; headline: string | null; text: string | null; formId: number | null }; forms: Opt[] }) {
  const { error, pending, run } = useRun();
  const [v, setV] = useState(initial);
  const [saved, setSaved] = useState(false);
  return (
    <form action={() => run(() => saveBioSettingsAction(v), () => { setSaved(true); setTimeout(() => setSaved(false), 2000); })} className="card p-5 space-y-4">
      <label className="flex items-center gap-2 text-[13px] font-medium">
        <input type="checkbox" checked={v.enabled} onChange={(e) => setV({ ...v, enabled: e.target.checked })} /> Page is live
      </label>
      <label className="block">
        <span className={labelCls}>Headline</span>
        <input className={field} value={v.headline ?? ""} maxLength={80} onChange={(e) => setV({ ...v, headline: e.target.value })} placeholder="Large-format printing in Nairobi" />
      </label>
      <label className="block">
        <span className={labelCls}>Short text</span>
        <textarea className={field + " min-h-[64px]"} value={v.text ?? ""} maxLength={300} onChange={(e) => setV({ ...v, text: e.target.value })} placeholder="Same-day banners and signage. Open Mon–Sat." />
      </label>
      <label className="block">
        <span className={labelCls}>Form at the bottom</span>
        <select className={field} value={v.formId ?? ""} onChange={(e) => setV({ ...v, formId: Number(e.target.value) || null })}>
          <option value="">No form</option>
          {forms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </label>
      {error && <p className="text-[12.5px] text-[var(--color-bad)]">{error}</p>}
      <div className="flex items-center gap-3">
        <button className={primaryBtn} disabled={pending}>{pending ? "Saving…" : "Save page"}</button>
        {saved && <span className="text-[12px] text-[var(--color-good)]">Saved</span>}
      </div>
    </form>
  );
}

export function BioButtonAdd({ campaigns, defaultDestination }: { campaigns: Opt[]; defaultDestination: string }) {
  const { error, pending, run } = useRun();
  const [open, setOpen] = useState(false);
  if (!open) return <button onClick={() => setOpen(true)} className={quietBtn}>Add button</button>;
  return (
    <form
      onSubmit={submitForm((fd) => run(() => addBioLinkAction({
        label: String(fd.get("label") || ""), destination: String(fd.get("destination") || ""),
        source: String(fd.get("source") || "") || null, marketingCampaignId: Number(fd.get("campaign")) || null,
      }), () => setOpen(false)))}
      className="card p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 w-full my-3"
    >
      <label className="block">
        <span className={labelCls}>Button label</span>
        <input name="label" className={field} required placeholder="Chat on WhatsApp" />
      </label>
      <label className="block">
        <span className={labelCls}>Goes to</span>
        <input name="destination" className={field} required defaultValue={defaultDestination} placeholder="https://wa.me/2547…" />
      </label>
      <label className="block">
        <span className={labelCls}>Where the page is linked from</span>
        <select name="source" className={field} defaultValue="Instagram">
          {LEAD_SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
      <label className="block">
        <span className={labelCls}>Campaign</span>
        <select name="campaign" className={field} defaultValue="">
          <option value="">None</option>
          {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      {error && <p className="text-[12.5px] text-[var(--color-bad)] sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <button className={primaryBtn} disabled={pending}>{pending ? "Adding…" : "Add button"}</button>
        <button type="button" className={quietBtn} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

export function BioButtonControls({ id, active, first, last }: { id: number; active: boolean; first: boolean; last: boolean }) {
  const { error, pending, run } = useRun();
  const btn = "text-[12px] text-[var(--color-ink-500)] hover:text-[var(--color-ink-900)] disabled:opacity-30";
  return (
    <span className="flex items-center gap-3 whitespace-nowrap">
      <button className={btn} disabled={pending || first} onClick={() => run(() => updateBioLinkAction(id, { move: -1 }))} aria-label="Move up">↑</button>
      <button className={btn} disabled={pending || last} onClick={() => run(() => updateBioLinkAction(id, { move: 1 }))} aria-label="Move down">↓</button>
      <button className={btn} disabled={pending} onClick={() => run(() => updateBioLinkAction(id, { active: !active }))}>{active ? "Hide" : "Show"}</button>
      <button className={btn} disabled={pending} onClick={() => { if (confirm("Remove this button? Its tracked link and click history stay.")) run(() => updateBioLinkAction(id, { remove: true })); }}>Remove</button>
      {error && <span className="text-[11px] text-[var(--color-bad)]">{error}</span>}
    </span>
  );
}

export function CopyUrl({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="text-[12px] text-[var(--color-ink-500)] hover:underline whitespace-nowrap" onClick={() => navigator.clipboard.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
      {copied ? "Copied" : "Copy link"}
    </button>
  );
}
