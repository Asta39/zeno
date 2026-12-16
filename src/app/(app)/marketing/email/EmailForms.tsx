"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  saveSendingDomainAction, checkSendingDomainAction, removeSendingDomainAction,
  saveEmailCampaignAction, deleteEmailDraftAction, audienceCountAction, sendTestEmailAction, sendEmailCampaignAction,
  type EmailCampaignInput,
} from "@/lib/email-actions";
import { MERGE_FIELDS, applyMerge, textToHtml } from "@/lib/email-marketing";
import { field, labelCls, primaryBtn, quietBtn } from "../social/styles";

type Opt = { id: number; name: string };

export function DomainForm({ initial, verified }: { initial: { domain: string; fromName: string; fromLocal: string; replyTo: string }; verified: boolean }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const changingVerified = verified && v.domain.trim().toLowerCase() !== initial.domain;
  return (
    <form
      action={() => {
        if (changingVerified && !confirm(`Change the domain? ${initial.domain} stops sending until the new one is verified.`)) return;
        setError(null);
        start(async () => {
          const res = await saveSendingDomainAction({ ...v, replyTo: v.replyTo || null });
          if (res.error !== undefined) return setError(res.error);
          router.refresh();
        });
      }}
      className="card p-5 grid grid-cols-1 sm:grid-cols-2 gap-4"
    >
      <label className="block sm:col-span-2">
        <span className={labelCls}>Your domain</span>
        <input className={field} value={v.domain} onChange={(e) => setV({ ...v, domain: e.target.value })} placeholder="lunagraphics.co.ke" required />
        <span className="text-[11.5px] text-[var(--color-ink-400)]">The one your website and business email use. Gmail or Yahoo addresses can't send bulk email.</span>
      </label>
      <label className="block">
        <span className={labelCls}>Send as</span>
        <div className="flex items-center gap-1.5">
          <input className={field} value={v.fromLocal} onChange={(e) => setV({ ...v, fromLocal: e.target.value })} placeholder="hello" required />
          <span className="text-[13px] text-[var(--color-ink-500)] whitespace-nowrap">@{v.domain || "yourdomain"}</span>
        </div>
      </label>
      <label className="block">
        <span className={labelCls}>Sender name</span>
        <input className={field} value={v.fromName} onChange={(e) => setV({ ...v, fromName: e.target.value })} placeholder="Luna Graphics" />
      </label>
      <label className="block sm:col-span-2">
        <span className={labelCls}>Replies go to <span className="font-normal text-[var(--color-ink-400)]">(optional)</span></span>
        <input className={field} type="email" value={v.replyTo} onChange={(e) => setV({ ...v, replyTo: e.target.value })} placeholder="the inbox you actually read, e.g. lunagraphics@gmail.com" />
      </label>
      {error && <p className="text-[12.5px] text-[var(--color-bad)] sm:col-span-2">{error}</p>}
      <div className="sm:col-span-2"><button className={primaryBtn} disabled={pending}>{pending ? "Saving…" : "Save"}</button></div>
    </form>
  );
}

export function DomainCheck({ canRemove }: { canRemove: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button className={primaryBtn} disabled={pending} onClick={() => start(async () => {
        setMsg(null);
        const res = await checkSendingDomainAction();
        if (res.error !== undefined) return setMsg(res.error);
        setMsg(res.status === "verified" ? "Verified. You can send." : "Not verified yet. DNS changes can take from a few minutes to a few hours; check again later.");
        router.refresh();
      })}>{pending ? "Checking…" : "Check now"}</button>
      {canRemove && (
        <button className={quietBtn} disabled={pending} onClick={() => {
          if (!confirm("Remove the sending domain? Email campaigns and follow-ups stop until you add one again.")) return;
          start(async () => { const res = await removeSendingDomainAction(); if (res.error !== undefined) return setMsg(res.error); router.refresh(); });
        }}>Remove domain</button>
      )}
      {msg && <span className="text-[12.5px] text-[var(--color-ink-600)]">{msg}</span>}
    </div>
  );
}

export function EmailEditor({ initial, groups, segments, campaigns, promos, businessName, canSend }: {
  initial: EmailCampaignInput;
  groups: Opt[];
  segments: readonly { key: string; name: string }[];
  campaigns: Opt[];
  promos: { id: number; code: string }[];
  businessName: string;
  canSend: boolean;
}) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [ab, setAb] = useState(!!initial.subjectB);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [count, setCount] = useState<{ count: number; noConsent: number; noEmail: number } | null>(null);
  const [pending, start] = useTransition();
  const set = <K extends keyof EmailCampaignInput>(k: K, val: EmailCampaignInput[K]) => setV((s) => ({ ...s, [k]: val }));
  const payload = (): EmailCampaignInput => ({ ...v, subjectB: ab ? v.subjectB : null });

  useEffect(() => {
    if (v.audienceType !== "all" && !v.audienceKey) { setCount(null); return; }
    let live = true;
    audienceCountAction(v.audienceType, v.audienceKey).then((r) => { if (live) setCount(r.error === undefined ? r : null); });
    return () => { live = false; };
  }, [v.audienceType, v.audienceKey]);

  const promoCode = promos.find((p) => p.id === v.promoCodeId)?.code ?? null;
  const preview = useMemo(() => textToHtml(applyMerge(v.body || "Your email shows here.", { name: "Wanjiku Kamau", business: businessName, promoCode: promoCode ?? "{promo_code}" })), [v.body, businessName, promoCode]);

  const save = (after?: (id: number) => void) => {
    setError(null); setNote(null);
    start(async () => {
      const res = await saveEmailCampaignAction(payload());
      if (res.error !== undefined) return setError(res.error);
      if (!v.id) { router.push(`/marketing/email/${res.id}`); return; }
      after?.(res.id);
      router.refresh();
    });
  };
  const insert = (tag: string) => set("body", `${v.body}${v.body && !v.body.endsWith(" ") && !v.body.endsWith("\n") ? " " : ""}{${tag}}`);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)] gap-5 items-start">
      <form action={() => save(() => setNote("Saved"))} className="card p-5 space-y-4">
        <label className="block">
          <span className={labelCls}>Subject</span>
          <input className={field} value={v.subject} maxLength={150} onChange={(e) => set("subject", e.target.value)} placeholder="{first_name}, 10% off banners this week" required />
          <span className={`text-[11.5px] ${v.subject.length > 50 ? "text-[var(--color-warn)]" : "text-[var(--color-ink-400)]"}`}>{v.subject.length} characters{v.subject.length > 50 ? ": phones cut subjects at about 50" : ""}</span>
        </label>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={ab} onChange={(e) => setAb(e.target.checked)} /> Test two subject lines (half get each, at random)
        </label>
        {ab && (
          <label className="block">
            <span className={labelCls}>Subject B</span>
            <input className={field} value={v.subjectB ?? ""} maxLength={150} onChange={(e) => set("subjectB", e.target.value)} placeholder="Last chance: banner prices drop Friday" />
          </label>
        )}
        <label className="block">
          <span className={labelCls}>Email</span>
          <textarea className={field + " min-h-[240px] font-[inherit]"} value={v.body} onChange={(e) => set("body", e.target.value)} placeholder={"Hi {first_name},\n\nWrite like you'd talk to a customer at the counter.\n\nUse **double stars** for bold. Paste links as they are."} />
        </label>
        <div className="flex flex-wrap gap-1.5 text-[12px]">
          <span className="text-[var(--color-ink-500)] mr-1">Insert:</span>
          {MERGE_FIELDS.map((m) => <button type="button" key={m.key} onClick={() => insert(m.key)} className="rounded-full border border-[var(--color-ink-200)] px-2.5 py-0.5 hover:bg-[var(--color-ink-50)]">{m.label}</button>)}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className={labelCls}>Send to</span>
            <select className={field} value={v.audienceType} onChange={(e) => setV((s) => ({ ...s, audienceType: e.target.value as EmailCampaignInput["audienceType"], audienceKey: null }))}>
              <option value="all">All customers who agreed</option>
              <option value="group">A customer group</option>
              <option value="segment">A segment</option>
            </select>
          </label>
          {v.audienceType === "group" && (
            <label className="block">
              <span className={labelCls}>Group</span>
              <select className={field} value={v.audienceKey ?? ""} onChange={(e) => set("audienceKey", e.target.value || null)}>
                <option value="">Choose…</option>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </label>
          )}
          {v.audienceType === "segment" && (
            <label className="block">
              <span className={labelCls}>Segment</span>
              <select className={field} value={v.audienceKey ?? ""} onChange={(e) => set("audienceKey", e.target.value || null)}>
                <option value="">Choose…</option>
                <option value="win_back">Win-back (at risk, needs attention, lapsed)</option>
                {segments.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
              </select>
            </label>
          )}
          <label className="block">
            <span className={labelCls}>Promo code <span className="font-normal text-[var(--color-ink-400)]">(fills {"{promo_code}"})</span></span>
            <select className={field} value={v.promoCodeId ?? ""} onChange={(e) => set("promoCodeId", Number(e.target.value) || null)}>
              <option value="">None</option>
              {promos.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
            </select>
          </label>
          <label className="block">
            <span className={labelCls}>Campaign</span>
            <select className={field} value={v.marketingCampaignId ?? ""} onChange={(e) => set("marketingCampaignId", Number(e.target.value) || null)}>
              <option value="">None</option>
              {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="block sm:col-span-2">
            <span className={labelCls}>Internal name <span className="font-normal text-[var(--color-ink-400)]">(only your team sees it)</span></span>
            <input className={field} value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="the subject, if blank" />
          </label>
        </div>
        {count && (
          <p className="text-[12.5px] text-[var(--color-ink-600)]">
            Reaches <b>{count.count.toLocaleString("en-KE")}</b> {count.count === 1 ? "person" : "people"}.
            {(count.noConsent > 0 || count.noEmail > 0) && <> Left out: {count.noConsent > 0 && `${count.noConsent} haven't agreed to marketing`}{count.noConsent > 0 && count.noEmail > 0 && ", "}{count.noEmail > 0 && `${count.noEmail} have no email`}.</>}
          </p>
        )}
        {error && <p className="text-[12.5px] text-[var(--color-bad)]">{error}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button className={primaryBtn} disabled={pending}>{pending ? "Saving…" : v.id ? "Save draft" : "Create draft"}</button>
          {v.id && canSend && (
            <button type="button" className={quietBtn} disabled={pending} onClick={() => start(async () => {
              setError(null); setNote(null);
              const res = await sendTestEmailAction(payload());
              if (res.error !== undefined) return setError(res.error);
              setNote(`Test sent to ${res.to}`);
            })}>Send me a test</button>
          )}
          {v.id && (
            <button type="button" className="text-[12.5px] text-[var(--color-bad)] hover:underline ml-auto" disabled={pending} onClick={() => {
              if (!confirm("Delete this draft?")) return;
              start(async () => { const res = await deleteEmailDraftAction(v.id!); if (res.error !== undefined) return setError(res.error); router.push("/marketing/email"); });
            }}>Delete draft</button>
          )}
          {note && <span className="text-[12px] text-[var(--color-good)]">{note}</span>}
        </div>
      </form>
      <div className="space-y-4">
        <div className="card overflow-hidden">
          <div className="px-4 py-3 text-[12px] text-[var(--color-ink-500)] border-b border-[var(--color-ink-100)]">
            <div><b className="text-[var(--color-ink-800)]">{businessName}</b></div>
            <div className="truncate">{applyMerge(v.subject || "Subject", { name: "Wanjiku Kamau", business: businessName, promoCode: promoCode ?? "{promo_code}" })}</div>
          </div>
          <div className="p-5 text-[14px] leading-relaxed bg-white" dangerouslySetInnerHTML={{ __html: preview }} />
          <div className="px-5 pb-4 text-[11px] text-[var(--color-ink-400)]">Preview for “Wanjiku Kamau”. Every email ends with your business name and an unsubscribe link.</div>
        </div>
        {v.id && canSend && <SendPanel id={v.id} reach={count?.count ?? null} beforeSend={() => saveEmailCampaignAction(payload())} />}
      </div>
    </div>
  );
}

function SendPanel({ id, reach, beforeSend }: { id: number; reach: number | null; beforeSend: () => Promise<{ error?: string }> }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="card p-5">
      <div className="text-[13px] font-semibold">Send now</div>
      <p className="text-[12.5px] text-[var(--color-ink-500)] mt-1">Saves your changes, then sends to {reach === null ? "the audience" : `${reach.toLocaleString("en-KE")} ${reach === 1 ? "person" : "people"}`}. This can't be undone.</p>
      {error && <p className="text-[12.5px] text-[var(--color-bad)] mt-2">{error}</p>}
      <button className={primaryBtn + " mt-3"} disabled={pending || reach === 0} onClick={() => {
        if (!confirm(`Send this email to ${reach ?? "the audience"} people now?`)) return;
        setError(null);
        start(async () => {
          const saved = await beforeSend();
          if (saved.error !== undefined) return setError(saved.error);
          const res = await sendEmailCampaignAction(id);
          if (res.error !== undefined) return setError(res.error);
          router.refresh();
        });
      }}>{pending ? "Sending…" : "Send email"}</button>
    </div>
  );
}
