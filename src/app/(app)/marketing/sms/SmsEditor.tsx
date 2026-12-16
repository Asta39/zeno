"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  saveSmsCampaignAction, deleteSmsDraftAction, smsAudienceCountAction, smsComposerDefaultsAction,
  sendTestSmsAction, startSmsCampaignAction, type SmsCampaignInput,
} from "@/lib/sms-campaign-actions";
import type { SmsAudienceType } from "@/lib/sms-audience";
import { MERGE_FIELDS, applyMerge } from "@/lib/email-marketing";
import { smsParts, worstCase, withOptOut, costLine, isGsm7, MAX_SMS_PARTS } from "@/lib/sms-marketing";
import { submitForm } from "@/lib/form-submit";
import { NUDGE_DAYS } from "@/lib/deals-board";
import { field, labelCls, primaryBtn, quietBtn } from "../social/styles";
import { SendProgress, type SmsCounts } from "./SendProgress";

type Opt = { id: number; name: string };
type Count = { count: number; optedOut: number; noPhone: number; duplicatePhone: number; pricePerSmsCents: number | null; optOutSample: string };

const AUDIENCES: { value: SmsAudienceType; label: string; hint: string }[] = [
  { value: "all", label: "Everyone", hint: "Every customer with a mobile number who hasn't opted out" },
  { value: "group", label: "A customer group", hint: "" },
  { value: "segment", label: "A segment", hint: "" },
  { value: "open_quote", label: "People with an open quote", hint: `Customers with a quote sent and still waiting for an answer, unless they got a follow-up about it in the last ${NUDGE_DAYS} days` },
];

/** GSM extension characters take two of the 160 (or 153) places. */
const GSM_DOUBLE = new Set("\f^{}\\[~]|€");
/** Characters as the network counts them: GSM-7 septets, or UTF-16 units for UCS-2. */
function smsUnits(text: string): number {
  if (!isGsm7(text)) return text.length;
  let n = 0;
  for (const ch of text) n += GSM_DOUBLE.has(ch) ? 2 : 1;
  return n;
}
const n = (x: number) => x.toLocaleString("en-KE");
const ksh = (cents: number) => `KSh ${(cents / 100).toLocaleString("en-KE", { maximumFractionDigits: cents < 10000 ? 2 : 0 })}`;

export interface SmsEditorProps {
  id?: number;
  initial: SmsCampaignInput;
  groups: Opt[];
  segments: readonly { key: string; name: string }[];
  campaigns: Opt[];
  promos: { id: number; code: string }[];
  businessName: string;
  /** The org has a working SMS setup, so tests and sends can go out. */
  canSend: boolean;
  /** May see money (financials or marketing_financials): the KSh cost shows. */
  showPrice: boolean;
}

export function SmsEditor({ id, initial, groups, segments, campaigns, promos, businessName, canSend, showPrice, onStarted }: SmsEditorProps & { onStarted?: (total: number) => void }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [count, setCount] = useState<Count | null>(null);
  // The opt-out sample and price don't depend on the audience: loaded once.
  const [sample, setSample] = useState<{ link: string; price: number | null } | null>(null);
  const [testOpen, setTestOpen] = useState(false);
  const [testTo, setTestTo] = useState("");
  const [pending, start] = useTransition();
  const set = <K extends keyof SmsCampaignInput>(k: K, val: SmsCampaignInput[K]) => setV((s) => ({ ...s, [k]: val }));

  useEffect(() => {
    let live = true;
    smsComposerDefaultsAction().then((r) => {
      if (!live || r.error !== undefined) return;
      setSample({ link: r.optOutSample, price: r.pricePerSmsCents });
      if (r.testPhone) setTestTo((t) => t || r.testPhone!);
    });
    return () => { live = false; };
  }, []);

  // Count only when the audience changes, never per keystroke.
  const needsKey = v.audienceType === "group" || v.audienceType === "segment";
  useEffect(() => {
    setCount(null);
    if (needsKey && !v.audienceKey) return;
    let live = true;
    smsAudienceCountAction(v.audienceType, v.audienceKey).then((r) => { if (live && r.error === undefined) setCount(r); });
    return () => { live = false; };
  }, [v.audienceType, v.audienceKey, needsKey]);

  const promoCode = promos.find((p) => p.id === v.promoCodeId)?.code ?? null;
  // Counted exactly as the server checks it: merge fields at their longest,
  // plus an opt-out link as long as the real ones on this host.
  const sizing = useMemo(() => {
    if (!sample) return null;
    // Trimmed, as the server saves and checks it.
    const message = v.message.trim();
    const full = withOptOut(worstCase(message, { business: businessName, promoCode }), sample.link);
    const odd = [...new Set(Array.from(message).filter((ch) => !isGsm7(ch)))];
    return { units: smsUnits(full), parts: smsParts(full), gsm: isGsm7(full), odd };
  }, [v.message, businessName, promoCode, sample]);
  const cost = count && sizing ? costLine(count.count, sizing.parts, showPrice ? sample?.price ?? null : null) : null;
  const preview = applyMerge(v.message || "Your text shows here.", { name: "Wanjiku Kamau", business: businessName, promoCode: promoCode ?? "{promo_code}" });
  const tooLong = !!sizing && sizing.parts > MAX_SMS_PARTS;

  const save = () => {
    setError(null); setNote(null);
    start(async () => {
      const res = await saveSmsCampaignAction(v, id);
      if (res.error !== undefined) return setError(res.error);
      if (!id) { router.push(`/marketing/sms/${res.id}`); return; }
      setNote("Saved");
    });
  };
  const insert = (tag: string) => set("message", `${v.message}${v.message && !v.message.endsWith(" ") && !v.message.endsWith("\n") ? " " : ""}{${tag}}`);

  const openTest = () => setTestOpen(true);
  const sendTest = () => {
    setError(null); setNote(null);
    start(async () => {
      const res = await sendTestSmsAction(v, testTo);
      if (res.error !== undefined) return setError(res.error);
      setNote(`Test sent to ${res.to}`);
    });
  };

  const send = () => {
    if (!id || !count || !sizing) return;
    const costText = cost ? `${n(count.count)} × ${sizing.parts} = ${n(cost.sms)} SMS${cost.cents != null ? ` ≈ ${ksh(cost.cents)}` : ""}` : "";
    if (!confirm(`Text ${n(count.count)} ${count.count === 1 ? "person" : "people"} now?\n\n${costText}\n\nThis can't be undone.`)) return;
    setError(null); setNote(null);
    start(async () => {
      // Save first so the server sends (and checks) exactly what's on screen.
      const saved = await saveSmsCampaignAction(v, id);
      if (saved.error !== undefined) return setError(saved.error);
      const res = await startSmsCampaignAction(id);
      if (res.error !== undefined) return setError(res.error);
      onStarted?.(res.total);
    });
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)] gap-5 items-start">
      <form onSubmit={submitForm(save)} className="card p-5 space-y-4">
        <label className="block">
          <span className={labelCls}>Name <span className="font-normal text-[var(--color-ink-400)]">(only your team sees it)</span></span>
          <input className={field} value={v.name} maxLength={120} onChange={(e) => set("name", e.target.value)} placeholder="December banner offer" />
        </label>

        <fieldset>
          <legend className={labelCls}>Send to</legend>
          <div className="mt-1.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
            {AUDIENCES.map((a) => (
              <label key={a.value} className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[13px] cursor-pointer ${v.audienceType === a.value ? "border-[var(--color-accent-500)] bg-[var(--color-accent-50)]" : "border-[var(--color-ink-200)] bg-white hover:bg-[var(--color-ink-50)]"}`}>
                <input type="radio" name="audienceType" className="mt-0.5" checked={v.audienceType === a.value}
                  onChange={() => setV((s) => ({ ...s, audienceType: a.value, audienceKey: null }))} />
                <span>
                  <span className="font-medium">{a.label}</span>
                  {a.hint && <span className="block text-[11.5px] text-[var(--color-ink-500)]">{a.hint}</span>}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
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
        {count && (
          <p className="text-[12.5px] text-[var(--color-ink-600)]">
            <b>{n(count.count)}</b> {count.count === 1 ? "person" : "people"} · {n(count.optedOut)} opted out · {n(count.noPhone)} without a phone
            {count.duplicatePhone > 0 && <> · {n(count.duplicatePhone)} share a number with someone already on the list</>}
          </p>
        )}

        <label className="block">
          <span className={labelCls}>Message</span>
          <textarea className={field + " min-h-[150px] font-[inherit]"} value={v.message} onChange={(e) => set("message", e.target.value)}
            placeholder={"Hi {first_name}, banners are 10% off at {business} this week with code {promo_code}."} />
        </label>
        <div className="flex flex-wrap gap-1.5 text-[12px]">
          <span className="text-[var(--color-ink-500)] mr-1">Insert:</span>
          {MERGE_FIELDS.map((m) => <button type="button" key={m.key} onClick={() => insert(m.key)} className="rounded-full border border-[var(--color-ink-200)] px-2.5 py-0.5 hover:bg-[var(--color-ink-50)]">{m.label}</button>)}
        </div>
        <div className="text-[12px] space-y-0.5">
          {sizing ? (
            <p className={tooLong ? "text-[var(--color-bad)] font-medium" : "text-[var(--color-ink-600)]"}>
              {n(sizing.units)} characters · {sizing.parts} SMS per person (includes the opt-out link)
              {tooLong && `. Too long: keep it to ${MAX_SMS_PARTS} SMS.`}
            </p>
          ) : <p className="text-[var(--color-ink-400)]">Counting…</p>}
          {sizing && !sizing.gsm && (
            <p className="text-[var(--color-warn)]">
              {sizing.odd.length ? <>Has {sizing.odd.slice(0, 6).map((c) => `“${c}”`).join(" ")}, so </> : "Your business name or promo code has special characters, so "}
              each SMS holds 70 characters instead of 160.{sizing.odd.some((c) => "‘’“”".includes(c)) && " Straight quotes (' \") don't have this cost."}
            </p>
          )}
          <p className="text-[var(--color-ink-400)]">Names are counted at their longest likely length ({"{first_name}"} as 11 letters).</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className={labelCls}>Promo code <span className="font-normal text-[var(--color-ink-400)]">(fills {"{promo_code}"})</span></span>
            <select className={field} value={v.promoCodeId ?? ""} onChange={(e) => set("promoCodeId", Number(e.target.value) || null)}>
              <option value="">None</option>
              {promos.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
            </select>
          </label>
          <label className="block">
            <span className={labelCls}>Marketing campaign</span>
            <select className={field} value={v.marketingCampaignId ?? ""} onChange={(e) => set("marketingCampaignId", Number(e.target.value) || null)}>
              <option value="">None</option>
              {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </div>

        {count && sizing && cost && (
          <div className="rounded-lg bg-[var(--color-ink-50)] px-3.5 py-2.5 text-[13px]">
            <span className="tnum">{n(count.count)} × {sizing.parts} = <b>{n(cost.sms)} SMS</b>{cost.cents != null && <> ≈ <b>{ksh(cost.cents)}</b></>}</span>
            {cost.cents == null && showPrice && <span className="block text-[11.5px] text-[var(--color-ink-500)]">Add your price per SMS under <Link href="/settings/sms" className="underline">Settings → SMS</Link> to see the cost in KSh.</span>}
          </div>
        )}

        {error && <p className="text-[12.5px] text-[var(--color-bad)]">{error}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button className={quietBtn} disabled={pending}>{pending ? "Working…" : "Save draft"}</button>
          {canSend && <button type="button" className={quietBtn} disabled={pending} onClick={openTest}>Send a test to me</button>}
          {id && canSend && (
            <button type="button" className={primaryBtn} disabled={pending || !count || count.count === 0 || !sizing || tooLong} onClick={send}>
              {count ? `Send to ${n(count.count)}` : "Send"}
            </button>
          )}
          {id && (
            <button type="button" className="text-[12.5px] text-[var(--color-bad)] hover:underline ml-auto" disabled={pending} onClick={() => {
              if (!confirm("Delete this draft?")) return;
              start(async () => { const res = await deleteSmsDraftAction(id); if (res.error !== undefined) return setError(res.error); router.push("/marketing/sms"); });
            }}>Delete draft</button>
          )}
          {note && <span className="text-[12px] text-[var(--color-good)]">{note}</span>}
        </div>
        {!id && canSend && <p className="text-[11.5px] text-[var(--color-ink-400)]">Save the draft to send it.</p>}
        {testOpen && (
          <div className="flex flex-wrap items-end gap-2 rounded-lg border border-[var(--color-ink-200)] p-3">
            <label className="block flex-1 min-w-[200px]">
              <span className={labelCls}>Text the test to</span>
              <input className={field} value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="0712 345 678" inputMode="tel" />
            </label>
            <button type="button" className={primaryBtn} disabled={pending || !testTo.trim()} onClick={sendTest}>Send test</button>
            <span className="basis-full text-[11.5px] text-[var(--color-ink-400)]">Uses one of your SMS credits. The opt-out link in a test opts nobody out.</span>
          </div>
        )}
      </form>

      <div className="card p-5">
        <div className="text-[12px] text-[var(--color-ink-500)] mb-3">Preview for “Wanjiku Kamau”</div>
        <div className="max-w-[300px] rounded-2xl rounded-bl-md bg-[var(--color-ink-100)] px-3.5 py-2.5 text-[13.5px] leading-snug whitespace-pre-wrap break-words">
          {withOptOut(preview, sample?.link ?? "…")}
        </div>
        <p className="mt-3 text-[11.5px] text-[var(--color-ink-400)]">Every text ends with a short link that opts the person out of marketing. People who opted out, or whose number an opted-out contact holds, are never texted.</p>
      </div>
    </div>
  );
}

/**
 * A draft's editor, swapped for live progress once it starts. Draft and
 * sending pages render this at the same place, so when the server re-renders
 * the page as `sending` mid-start, this tab keeps running its send loop.
 * A page that simply loads as `sending` shows Resume and never auto-starts,
 * so two open tabs don't race.
 */
export function SmsCampaignLive({ status, editor, total, counts }: { status: string; editor: SmsEditorProps & { id: number }; total: number; counts: SmsCounts }) {
  const [run, setRun] = useState<{ total: number } | null>(null);
  if (status === "draft" && !run) return <SmsEditor {...editor} onStarted={(t) => setRun({ total: t })} />;
  return <SendProgress id={editor.id} total={run?.total ?? total} initial={run ? { sent: 0, failed: 0, unknown: 0, pending: run.total, sending: 0 } : counts} autoRun={!!run} />;
}
