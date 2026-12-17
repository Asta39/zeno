"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveSequenceAction, setSequenceActiveAction, deleteSequenceAction, stopEnrollmentAction, type SequenceInput } from "@/lib/sequence-actions";
import { SEQUENCE_TRIGGERS, MAX_STEPS, triggerOf, smsStepParts, type StepInput } from "@/lib/sequences";
import { MAX_SMS_PARTS } from "@/lib/sms-marketing";
import { MERGE_FIELDS } from "@/lib/email-marketing";
import { field, labelCls, primaryBtn, quietBtn } from "../../social/styles";

type Opt = { id: number; name: string };

/**
 * `business` and `optOutSample` (a link as long as a real opt-out link on this
 * host) let SMS steps be counted exactly as the save checks them.
 */
export function SequenceEditor({ initial, campaigns, promos, locked, business, optOutSample }: {
  initial: SequenceInput; campaigns: Opt[]; promos: { id: number; code: string }[]; locked: boolean; business: string; optOutSample: string;
}) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const setStep = (i: number, patch: Partial<StepInput>) => setV((s) => ({ ...s, steps: s.steps.map((x, k) => (k === i ? { ...x, ...patch } : x)) }));
  const addStep = () => setV((s) => {
    const last = s.steps[s.steps.length - 1];
    return { ...s, steps: [...s.steps, { channel: "sms", delayDays: last ? last.delayDays + 3 : 0, subject: null, body: "" }] };
  });
  const removeStep = (i: number) => setV((s) => ({ ...s, steps: s.steps.filter((_, k) => k !== i) }));
  const trig = triggerOf(v.trigger);
  const forQuote = v.trigger === "quote_sent";
  const smsContext = { business, promoCode: promos.find((p) => p.id === v.promoCodeId)?.code ?? null, link: optOutSample };

  return (
    <form
      action={() => {
        setError(null); setSaved(false);
        start(async () => {
          const res = await saveSequenceAction(v);
          if (res.error !== undefined) return setError(res.error);
          if (!v.id) return router.push(`/marketing/email/sequences/${res.id}`);
          setSaved(true);
          router.refresh();
        });
      }}
      className="space-y-4"
    >
      <div className="card p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block">
          <span className={labelCls}>Name</span>
          <input className={field} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="Welcome a new lead" required />
        </label>
        <label className="block">
          <span className={labelCls}>Starts when</span>
          <select className={field} value={v.trigger} onChange={(e) => setV({ ...v, trigger: e.target.value })} disabled={locked}>
            {SEQUENCE_TRIGGERS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
          {trig && <span className="block text-[11.5px] text-[var(--color-ink-400)] mt-1">{trig.hint}</span>}
        </label>
        <label className="block">
          <span className={labelCls}>Promo code <span className="font-normal text-[var(--color-ink-400)]">(fills {"{promo_code}"})</span></span>
          <select className={field} value={v.promoCodeId ?? ""} onChange={(e) => setV({ ...v, promoCodeId: Number(e.target.value) || null })}>
            <option value="">None</option>
            {promos.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
          </select>
        </label>
        <label className="block">
          <span className={labelCls}>Campaign</span>
          <select className={field} value={v.marketingCampaignId ?? ""} onChange={(e) => setV({ ...v, marketingCampaignId: Number(e.target.value) || null })}>
            <option value="">None</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      </div>

      <ol className="space-y-3">
        {v.steps.map((s, i) => (
          <li key={i} className="card p-4">
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <span className="text-[13px] font-semibold">Message {i + 1}</span>
              <label className="flex items-center gap-1.5 text-[12.5px]">
                Day
                <input type="number" min={0} max={120} className={field + " !w-[72px]"} value={s.delayDays} onChange={(e) => setStep(i, { delayDays: Number(e.target.value) })} />
              </label>
              <span className="text-[11.5px] text-[var(--color-ink-400)]">{s.delayDays === 0 ? "the day they join" : `${s.delayDays} days after they join`}</span>
              <div className="flex rounded-lg border border-[var(--color-ink-200)] overflow-hidden text-[12px] ml-auto">
                {(["sms", "email"] as const).map((ch) => (
                  <button type="button" key={ch} onClick={() => setStep(i, { channel: ch })} className={`px-3 py-1 ${s.channel === ch ? "bg-[var(--color-ink-900)] text-white" : "bg-white"}`}>{ch === "sms" ? "SMS" : "Email"}</button>
                ))}
              </div>
              {v.steps.length > 1 && <button type="button" onClick={() => removeStep(i)} className="text-[12px] text-[var(--color-ink-500)] hover:text-[var(--color-bad)]">Remove</button>}
            </div>
            {s.channel === "email" && (
              <input className={field + " mb-2"} value={s.subject ?? ""} onChange={(e) => setStep(i, { subject: e.target.value })} placeholder="Subject" />
            )}
            <textarea className={field + ` ${s.channel === "email" ? "min-h-[140px]" : "min-h-[72px]"}`} value={s.body} onChange={(e) => setStep(i, { body: e.target.value })} placeholder={s.channel === "sms" ? "Hi {first_name}, …" : "Hi {first_name},\n\n…"} />
            {s.channel === "email" && forQuote && <p className="text-[11.5px] mt-1 text-[var(--color-ink-500)]">Email steps only reach customers who agreed to marketing email. Most quote follow-ups go out by SMS.</p>}
            {s.channel === "sms" && (() => {
              const parts = smsStepParts(s.body, smsContext);
              return (
                <div className={`text-[11.5px] mt-1 ${parts > MAX_SMS_PARTS ? "text-[var(--color-bad)]" : "text-[var(--color-ink-400)]"}`}>
                  Up to {parts} SMS with a long name and the opt-out link{parts > MAX_SMS_PARTS ? `. Keep it to ${MAX_SMS_PARTS}.` : ""}
                </div>
              );
            })()}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--color-ink-500)]">
        {v.steps.length < MAX_STEPS && <button type="button" onClick={addStep} className={quietBtn}>Add message</button>}
        <span>Merge fields: {[...MERGE_FIELDS.map((m) => `{${m.key}}`), ...(forQuote ? ["{quote_number}"] : [])].join(" ")}</span>
      </div>
      <p className="text-[11.5px] text-[var(--color-ink-400)]">Email goes only to people who agreed to marketing. SMS skips anyone who opted out. Everyone gets at most one message a day from a follow-up.</p>
      {error && <p className="text-[12.5px] text-[var(--color-bad)]">{error}</p>}
      <div className="flex items-center gap-3">
        <button className={primaryBtn} disabled={pending}>{pending ? "Saving…" : v.id ? "Save changes" : "Create follow-up"}</button>
        {saved && <span className="text-[12px] text-[var(--color-good)]">Saved</span>}
      </div>
    </form>
  );
}

export function SequenceControls({ id, active }: { id: number; active: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button className={active ? quietBtn : primaryBtn} disabled={pending} onClick={() => {
        if (!active && !confirm("Turn this on? From tomorrow's run, anyone the trigger catches from now on will get these messages.")) return;
        setError(null);
        start(async () => { const res = await setSequenceActiveAction(id, !active); if (res.error !== undefined) return setError(res.error); router.refresh(); });
      }}>{pending ? "…" : active ? "Turn off" : "Turn on"}</button>
      {!active && (
        <button className="text-[12.5px] text-[var(--color-ink-500)] hover:text-[var(--color-bad)]" disabled={pending} onClick={() => {
          if (!confirm("Delete this follow-up?")) return;
          start(async () => { const res = await deleteSequenceAction(id); if (res.error !== undefined) return setError(res.error); router.push("/marketing/email/sequences"); });
        }}>Delete</button>
      )}
      {error && <span className="text-[12.5px] text-[var(--color-bad)]">{error}</span>}
    </div>
  );
}

export function StopEnrollment({ id }: { id: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button className="text-[12px] text-[var(--color-ink-500)] hover:underline" disabled={pending} onClick={() => start(async () => { await stopEnrollmentAction(id); router.refresh(); })}>
      {pending ? "…" : "Stop"}
    </button>
  );
}
