"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PrimaryButton } from "@/components/ui";
import { createPrepaidAction } from "../actions";

type Opt = { id: number; label: string };

const input =
  "w-full rounded-lg border border-[var(--color-ink-200)] bg-white px-3 py-2 text-[13px] outline-none focus:border-[var(--color-accent-500)] focus:ring-2 focus:ring-[var(--color-accent-100)] mt-1";
const label = "text-[12px] font-medium text-[var(--color-ink-600)]";
const hint = "text-[11px] text-[var(--color-ink-400)] mt-1";

function addMonths(ym: string, n: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toLocaleDateString("en-KE", { month: "short", year: "numeric", timeZone: "UTC" });
}

export function NewPrepaidForm({ holdingAccounts, expenseAccounts, banks, defaultHoldingId }: {
  holdingAccounts: Opt[];
  expenseAccounts: Opt[];
  banks: Opt[];
  defaultHoldingId?: number;
}) {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [kind, setKind] = useState<"spread" | "deposit">("spread");
  const [amount, setAmount] = useState("");
  const [months, setMonths] = useState("1");
  const [startMonth, setStartMonth] = useState(today.slice(0, 7));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const n = parseInt(months, 10);
  const total = parseFloat(amount);
  const preview = kind === "spread" && total > 0 && n > 0 && /^\d{4}-\d{2}$/.test(startMonth)
    ? `KSh ${(total / n).toLocaleString("en-KE", { maximumFractionDigits: 2 })} a month, ${addMonths(startMonth, 0)}${n > 1 ? ` – ${addMonths(startMonth, n - 1)}` : ""}`
    : null;

  async function save(fd: FormData) {
    setError(null);
    setSaving(true);
    const res = await createPrepaidAction(fd);
    setSaving(false);
    if (res.error) return setError(res.error);
    router.push("/accounting/prepaid");
    router.refresh();
  }

  return (
    <form action={save} className="card p-6 max-w-2xl grid grid-cols-1 sm:grid-cols-2 gap-4">
      <input type="hidden" name="kind" value={kind} />
      <div className="col-span-2 flex gap-2">
        {([["spread", "Expense it monthly"], ["deposit", "Deposit (keep as an asset)"]] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setKind(k)}
            className={`rounded-lg px-3 py-1.5 text-[12.5px] font-medium border transition-colors ${kind === k ? "border-[var(--color-accent-500)] bg-[var(--color-accent-50)] text-[var(--color-accent-700)]" : "border-[var(--color-ink-200)] text-[var(--color-ink-600)]"}`}>
            {l}
          </button>
        ))}
      </div>

      <label className="block col-span-2">
        <span className={label}>Name</span>
        <input name="name" required placeholder={kind === "deposit" ? "e.g. Office rent deposit" : "e.g. Office rent Jan–Mar 2027"} className={input} />
      </label>

      <label className="block">
        <span className={label}>Amount paid (KSh)</span>
        <input name="amount" type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} className={input} />
      </label>

      <label className="block">
        <span className={label}>Date paid</span>
        <input name="paidDate" type="date" required defaultValue={today} className={input} />
        <p className={hint}>The day the money actually left the account.</p>
      </label>

      <label className="block col-span-2">
        <span className={label}>Paid from</span>
        <select name="paidFromBankAccountId" defaultValue={banks[0]?.id ?? ""} className={input}>
          {banks.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          <option value="">Already recorded elsewhere — don't touch any bank account</option>
        </select>
        <p className={hint}>Reduces this account on the date paid and adds the line to its transactions for reconciliation.</p>
      </label>

      <label className="block col-span-2">
        <span className={label}>Hold it in</span>
        <select name="prepaidAccountId" required defaultValue={defaultHoldingId ?? ""} className={input}>
          <option value="">Select a current-asset account…</option>
          {holdingAccounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
      </label>

      {kind === "spread" && (
        <>
          <label className="block col-span-2">
            <span className={label}>Expense it to</span>
            <select name="expenseAccountId" required defaultValue="" className={input}>
              <option value="">Select an expense account…</option>
              {expenseAccounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className={label}>First month it covers</span>
            <input name="startMonth" type="month" required value={startMonth} onChange={(e) => setStartMonth(e.target.value)} className={input} />
          </label>
          <label className="block">
            <span className={label}>Months covered</span>
            <input name="months" type="number" min="1" max="120" required value={months} onChange={(e) => setMonths(e.target.value)} className={input} />
          </label>
          {preview && <p className="col-span-2 text-[12.5px] text-[var(--color-ink-600)]">{preview}, posted on the 1st of each month.</p>}
        </>
      )}
      {kind === "deposit" && (
        <p className="col-span-2 text-[12.5px] text-[var(--color-ink-500)]">A deposit stays in the account above and is never expensed.</p>
      )}

      <div className="col-span-2 pt-1 flex items-center gap-3">
        <PrimaryButton className="px-5 py-2.5" disabled={saving}>{saving ? "Saving…" : "Save"}</PrimaryButton>
        {error && <span className="text-[12px] text-[var(--color-bad)]">{error}</span>}
      </div>
    </form>
  );
}
