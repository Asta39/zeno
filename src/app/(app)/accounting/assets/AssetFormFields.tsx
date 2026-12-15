const input =
  "w-full rounded-lg border border-[var(--color-ink-200)] bg-white px-3 py-2 text-[13px] outline-none focus:border-[var(--color-accent-500)] focus:ring-2 focus:ring-[var(--color-accent-100)] mt-1";
const label = "text-[12px] font-medium text-[var(--color-ink-600)]";

type Opt = { id: number; code?: string; name: string };

export type AssetDefaults = {
  name: string;
  purchaseDate: string;
  usefulLifeMonths: number;
  purchaseCostCents: number;
  salvageValueCents: number;
  paidFromBankAccountId: number | null;
  assetAccountId: number;
  depreciationAccountId: number;
  expenseAccountId: number;
};

/** The register/edit asset fields, shared by the new and edit pages. */
export function AssetFormFields({
  assetAccounts,
  expenseAccounts,
  banks,
  defaults: d,
}: {
  assetAccounts: Opt[];
  expenseAccounts: Opt[];
  banks: Opt[];
  defaults?: AssetDefaults;
}) {
  return (
    <>
        <label className="block col-span-2">
          <span className={label}>Asset Name / Description</span>
          <input name="name" type="text" required defaultValue={d?.name} placeholder="e.g. Delivery Van KCA 123X" className={input} />
        </label>

        <label className="block">
          <span className={label}>Purchase Date</span>
          <input name="purchaseDate" type="date" required defaultValue={d?.purchaseDate ?? new Date().toISOString().slice(0, 10)} className={input} />
        </label>

        <label className="block">
          <span className={label}>Useful Life (Months)</span>
          <input name="usefulLifeMonths" type="number" min="1" required defaultValue={d?.usefulLifeMonths} placeholder="e.g. 36" className={input} />
        </label>

        <label className="block">
          <span className={label}>Purchase Cost (KES)</span>
          <input name="purchaseCost" type="number" step="0.01" min="0.01" required defaultValue={d ? d.purchaseCostCents / 100 : undefined} placeholder="0.00" className={input} />
        </label>

        <label className="block">
          <span className={label}>Salvage / Residual Value (KES)</span>
          <input name="salvageValue" type="number" step="0.01" min="0" defaultValue={d ? d.salvageValueCents / 100 : 0} className={input} />
          <p className="text-[11px] text-[var(--color-ink-400)] mt-1">Value at the end of its useful life</p>
        </label>

        <label className="block col-span-2">
          <span className={label}>Paid from</span>
          <select name="paidFromBankAccountId" defaultValue={d?.paidFromBankAccountId ?? ""} className={input}>
            <option value="">Skip — I already booked this purchase elsewhere (bill/expense)</option>
            {banks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <p className="text-[11px] text-[var(--color-ink-400)] mt-1">
            Pick the account this was actually paid from so the cost debits the asset account and credits this account — <strong>without this, the asset&apos;s value won&apos;t show up under its asset account at all</strong>, only in this register. Skip only if the purchase already hit the books another way (a bill/expense) — picking a bank on top of that would double-count it. You can record it later from the asset list if you skip by mistake.
          </p>
        </label>

        <div className="col-span-2 hairline-t pt-4">
          <div className="text-[12px] font-semibold text-[var(--color-ink-600)] mb-3">Account Mapping</div>
        </div>

        <label className="block col-span-2">
          <span className={label}>Asset Account</span>
          <select name="assetAccountId" required defaultValue={d?.assetAccountId ?? ""} className={input}>
            <option value="">Select asset account…</option>
            {assetAccounts.map(a => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
          </select>
          <p className="text-[11px] text-[var(--color-ink-400)] mt-1">
            Tangible (vehicles, computers) or intangible (software licenses, patents) — pick whichever account this asset belongs to.
          </p>
        </label>

        <label className="block col-span-2">
          <span className={label}>Accumulated Depreciation / Amortization Account</span>
          <select name="depreciationAccountId" required defaultValue={d?.depreciationAccountId ?? ""} className={input}>
            <option value="">Select contra-asset account…</option>
            {assetAccounts.map(a => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
          </select>
        </label>

        <label className="block col-span-2">
          <span className={label}>Depreciation / Amortization Expense Account</span>
          <select name="expenseAccountId" required defaultValue={d?.expenseAccountId ?? ""} className={input}>
            <option value="">Select expense account…</option>
            {expenseAccounts.map(a => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
          </select>
          <p className="text-[11px] text-[var(--color-ink-400)] mt-1">
            This is the operating expense account the monthly cost posts to — e.g. "Amortization Expense" for an intangible asset.
          </p>
        </label>

    </>
  );
}
