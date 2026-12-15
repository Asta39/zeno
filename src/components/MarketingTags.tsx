"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setDocumentMarketingAction } from "@/lib/actions";

const field =
  "rounded-md border border-[var(--color-ink-200)] bg-white px-2 py-1.5 text-[12.5px] outline-none focus:border-[var(--color-accent-500)]";

/** Campaign / promo-code tags on an invoice, bill or expense, editable at any
 *  status: they only feed marketing reports, never the ledger. */
export function MarketingTags({
  docId,
  isInvoice,
  campaignId,
  promoCodeId,
  campaigns,
  promoCodes,
}: {
  docId: number;
  isInvoice: boolean;
  campaignId: number | null;
  promoCodeId: number | null;
  campaigns: { id: number; label: string }[];
  promoCodes: { id: number; code: string; campaignId: number | null }[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [c, setC] = useState<number | "">(campaignId ?? "");
  const [p, setP] = useState<number | "">(promoCodeId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const campaign = campaigns.find((x) => x.id === campaignId);
  const promo = promoCodes.find((x) => x.id === promoCodeId);

  function save() {
    setError(null);
    start(async () => {
      const res = await setDocumentMarketingAction(docId, {
        marketingCampaignId: c === "" ? null : Number(c),
        promoCodeId: isInvoice ? (p === "" ? null : Number(p)) : undefined,
      });
      if (res.error) return setError(res.error);
      setEditing(false);
      router.refresh();
    });
  }

  if (!editing) {
    return (
      <div className="card p-4 mb-4 text-[13px] flex flex-wrap items-center gap-x-8 gap-y-2">
        <div>
          <span className="text-[var(--color-ink-500)]">Campaign </span>
          {campaign ? (
            <Link href={`/marketing/campaigns/${campaign.id}`} className="font-medium hover:underline">{campaign.label}</Link>
          ) : (
            <span className="text-[var(--color-ink-400)]">None</span>
          )}
        </div>
        {isInvoice && (
          <div>
            <span className="text-[var(--color-ink-500)]">Promo code </span>
            {promo ? <span className="font-medium tracking-wide">{promo.code}</span> : <span className="text-[var(--color-ink-400)]">None</span>}
          </div>
        )}
        <button onClick={() => setEditing(true)} className="ml-auto text-[12px] font-medium text-[var(--color-accent-700)] hover:underline">
          Change
        </button>
      </div>
    );
  }

  return (
    <div className="card p-4 mb-4 text-[13px] flex flex-wrap items-end gap-3">
      <label className="block">
        <span className="block text-[11.5px] text-[var(--color-ink-500)] mb-1">Campaign</span>
        <select className={field} value={c} onChange={(e) => setC(e.target.value ? Number(e.target.value) : "")}>
          <option value="">None</option>
          {campaigns.map((x) => (
            <option key={x.id} value={x.id}>{x.label}</option>
          ))}
        </select>
      </label>
      {isInvoice && (
        <label className="block">
          <span className="block text-[11.5px] text-[var(--color-ink-500)] mb-1">Promo code</span>
          <select
            className={field}
            value={p}
            onChange={(e) => {
              const id = e.target.value ? Number(e.target.value) : "";
              setP(id);
              const pc = promoCodes.find((x) => x.id === id);
              if (pc?.campaignId && c === "") setC(pc.campaignId);
            }}
          >
            <option value="">None</option>
            {promoCodes.map((x) => (
              <option key={x.id} value={x.id}>{x.code}</option>
            ))}
          </select>
        </label>
      )}
      <button
        onClick={save}
        disabled={pending}
        className="rounded-md bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] disabled:opacity-50 text-white text-[12.5px] font-medium px-3 py-1.5"
      >
        {pending ? "Saving…" : "Save"}
      </button>
      <button onClick={() => setEditing(false)} className="text-[12.5px] text-[var(--color-ink-500)] hover:text-[var(--color-ink-900)] px-2 py-1.5">
        Cancel
      </button>
      <span className="basis-full text-[11px] text-[var(--color-ink-400)]">
        Tags only feed marketing reports. The amounts and the books don&apos;t change.
        {isInvoice ? " Changing the code here doesn't change the invoice's discount." : ""}
      </span>
      {error && <span className="basis-full text-[12px] text-[var(--color-bad)]">{error}</span>}
    </div>
  );
}
