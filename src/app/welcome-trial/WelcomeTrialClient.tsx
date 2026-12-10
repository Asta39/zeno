"use client";
import { AppIcon, type AppIconName } from "@/components/AppIcon";
import { errMsg } from "@/lib/err-msg";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { completeWelcomeTrialAction, type ModulePreference } from "./actions";
import { AfterTrialSteps, PlanGrid } from "@/components/billing/PlanPicker";

/** Plan tiles use the pricing-page package keys; the stored preference keeps its own names. */
const PREF_BY_PLAN: Record<string, ModulePreference> = {
  crm: "crm",
  crm_accounting: "crm_accounting",
  crm_payroll: "crm_payroll",
  crm_accounting_payroll: "all",
};

const TRIAL_FEATURES = [
  { icon: "receipt", label: "Invoicing, quotes & credit notes", desc: "KRA-compliant VAT on every line" },
  { icon: "users", label: "Customers, vendors & deals", desc: "Full contact history, pipeline, and account statements" },
  { icon: "package", label: "Bills, purchase orders & inventory", desc: "FIFO costing, warehouses, stock transfers" },
  { icon: "wallet", label: "Bank & M-Pesa reconciliation", desc: "Match statements, categorize, mirror the real books" },
  { icon: "user-cog", label: "Payroll, loans & salary advances", desc: "PAYE, NSSF, SHIF, AHL — statutory-compliant" },
  { icon: "laptop", label: "Fixed assets & depreciation", desc: "Full asset register, straight-line depreciation" },
  { icon: "map-pin", label: "Multi-location reporting", desc: "P&L and cost centers broken down by branch" },
  { icon: "user-plus", label: "Unlimited staff & role permissions", desc: "Fine-grained access per team member" },
];


export function WelcomeTrialClient({ orgName, trialDays, perStaffFeeKes }: { orgName: string; trialDays: number; perStaffFeeKes: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [plan, setPlan] = useState<string | null>(null);
  const selected = plan ? PREF_BY_PLAN[plan] ?? null : null;
  const [error, setError] = useState<string | null>(null);

  function finish(pref: ModulePreference | null) {
    setError(null);
    startTransition(async () => {
      try {
        await completeWelcomeTrialAction(pref);
        router.push("/home");
        router.refresh();
      } catch (err) {
        setError(errMsg(err, "Something went wrong. Please try again."));
      }
    });
  }

  return (
    <div className="min-h-screen bg-[var(--color-ink-50)]">
      <div className="max-w-3xl mx-auto px-4 py-12 space-y-16">
        {/* Hero */}
        <div className="pt-12 pb-2 text-center">
          <div className="px-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 text-xs font-semibold rounded-full bg-[#cfdc00] text-[#1d1d1f] mb-4">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              Trial started
            </div>
            <h1 className="text-4xl md:text-5xl font-extrabold text-[var(--color-ink-900)] tracking-tight">
              Welcome to Zeno, <br className="md:hidden" /> {orgName}
            </h1>
            <p className="mt-4 text-base text-[var(--color-ink-600)] max-w-2xl mx-auto">
              You have {trialDays} days of full, unrestricted access — every module below, no card required. Here's what's included and what happens next.
            </p>
          </div>
        </div>

        {/* What's included */}
        <div>
          <h2 className="text-2xl font-bold text-center text-[var(--color-ink-900)] tracking-tight">Everything's unlocked for your trial</h2>
          <p className="text-center text-[13.5px] text-[var(--color-ink-500)] mt-2 max-w-lg mx-auto">
            Every module is open while you try it, exactly as it works for a paying business.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-8">
            {TRIAL_FEATURES.map((f) => (
              <div key={f.label} className="card p-4 flex items-start gap-3">
                <AppIcon name={f.icon as AppIconName} size={30} />
                <div>
                  <div className="text-[13.5px] font-semibold text-[var(--color-ink-900)]">{f.label}</div>
                  <div className="text-[12px] text-[var(--color-ink-500)] mt-0.5">{f.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* What happens when it ends */}
        <AfterTrialSteps trialDays={trialDays} perStaffFeeKes={perStaffFeeKes} />

        {/* Module preference */}
        <div>
          <h2 className="text-2xl font-bold text-center text-[var(--color-ink-900)] tracking-tight">Which plan will you keep?</h2>
          <p className="text-center text-[13.5px] text-[var(--color-ink-500)] mt-2 max-w-lg mx-auto">
            Every module stays open during your trial. This just tells us what to set up when you continue. You can change it any time.
          </p>
          <div className="mt-8">
            <PlanGrid value={plan} onChange={setPlan} />
          </div>
        </div>

        {error && (
          <div className="rounded-lg bg-red-50 border border-red-100 px-4 py-3 text-[13px] text-[var(--color-bad)]">{error}</div>
        )}

        <div className="flex flex-col items-center gap-3 pb-4">
          <button
            type="button"
            disabled={pending}
            onClick={() => finish(selected)}
            className="w-full sm:w-auto rounded-lg bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] disabled:opacity-60 text-white text-[14px] font-semibold px-8 py-3"
          >
            {pending ? "Setting things up…" : "Continue to my dashboard"}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => finish(null)}
            className="text-[12.5px] text-[var(--color-ink-500)] hover:text-[var(--color-ink-700)] disabled:opacity-60"
          >
            I'll decide later
          </button>
        </div>
      </div>
    </div>
  );
}
