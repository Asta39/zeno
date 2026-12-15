"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createPromoCodeAction, setPromoCodeActiveAction } from "@/lib/marketing-actions";
import { parseKES } from "@/lib/money";

const field =
  "w-full rounded-lg border border-[var(--color-ink-200)] bg-white px-3 py-2 text-[13px] outline-none focus:border-[var(--color-accent-500)] focus:ring-2 focus:ring-[var(--color-accent-100)] mt-1";
const labelCls = "text-[12px] font-medium text-[var(--color-ink-600)]";

/** New promo code. With `campaignId` the code is filed under that campaign. */
export function PromoCodeForm({ campaigns, campaignId }: { campaigns: { id: number; name: string }[]; campaignId?: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<"" | "percent" | "fixed">("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="rounded-lg bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] text-white text-[13px] font-medium px-4 py-2 whitespace-nowrap shrink-0">
        New promo code
      </button>
    );
  }

  function submit(fd: FormData) {
    setError(null);
    const raw = String(fd.get("discount") || "");
    start(async () => {
      const res = await createPromoCodeAction({
        code: String(fd.get("code") || ""),
        marketingCampaignId: campaignId ?? (Number(fd.get("campaignId")) || null),
        partner: String(fd.get("partner") || "") || null,
        discountType: type || null,
        discountValue: type === "fixed" ? parseKES(raw) || 0 : Number(raw) || 0,
        validFrom: String(fd.get("validFrom") || "") || null,
        validTo: String(fd.get("validTo") || "") || null,
      });
      if (res.error) return setError(res.error);
      setOpen(false);
      setType("");
      router.refresh();
    });
  }

  return (
    <form action={submit} className="card p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 w-full">
      <label className="block">
        <span className={labelCls}>Code</span>
        <input name="code" required className={field + " uppercase tracking-wide"} placeholder="WANJIKU10" maxLength={24} />
      </label>
      {!campaignId && (
        <label className="block">
          <span className={labelCls}>Campaign</span>
          <select name="campaignId" className={field} defaultValue="">
            <option value="">None</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
      )}
      <label className="block">
        <span className={labelCls}>Creator or partner <span className="font-normal text-[var(--color-ink-400)]">(optional)</span></span>
        <input name="partner" className={field} placeholder="@wanjiku.styles" />
      </label>
      <label className="block">
        <span className={labelCls}>Discount</span>
        <select value={type} onChange={(e) => setType(e.target.value as typeof type)} className={field}>
          <option value="">None, tracking only</option>
          <option value="percent">Percentage off</option>
          <option value="fixed">Amount off (KSh)</option>
        </select>
      </label>
      {type && (
        <label className="block">
          <span className={labelCls}>{type === "percent" ? "Percent off" : "KSh off"}</span>
          <input name="discount" required inputMode="decimal" className={field} placeholder={type === "percent" ? "10" : "500"} />
        </label>
      )}
      <label className="block">
        <span className={labelCls}>Valid from</span>
        <input type="date" name="validFrom" className={field} />
      </label>
      <label className="block">
        <span className={labelCls}>Valid until</span>
        <input type="date" name="validTo" className={field} />
      </label>
      {error && <div className="sm:col-span-3 text-[12.5px] text-[var(--color-bad)]">{error}</div>}
      <div className="sm:col-span-3 flex items-center gap-2">
        <button disabled={pending} className="rounded-lg bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] disabled:opacity-50 text-white text-[13px] font-medium px-4 py-2 whitespace-nowrap shrink-0">
          {pending ? "Saving…" : "Create code"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-[13px] text-[var(--color-ink-500)] hover:text-[var(--color-ink-900)] px-3 py-2">
          Cancel
        </button>
        <span className="text-[11.5px] text-[var(--color-ink-400)] ml-auto">
          Staff pick the code on the invoice; its discount fills in automatically.
        </span>
      </div>
    </form>
  );
}

export function PromoToggle({ id, active }: { id: number; active: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await setPromoCodeActiveAction(id, !active);
          if (res.error) alert(res.error);
          router.refresh();
        })
      }
      className="text-[12px] font-medium text-[var(--color-accent-700)] hover:underline disabled:opacity-50"
    >
      {active ? "Turn off" : "Turn on"}
    </button>
  );
}
