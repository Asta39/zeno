"use client";

import { useState } from "react";
import { PRICING_PACKAGES, type PricingPackage } from "@/lib/pricing-packages";

/** The same four packages, prices and order as the public pricing page
 *  (src/app/pricing/page.tsx), so what a trial user sees in the app never
 *  differs from what the website promised. */
const ORDER = [
  "crm",
  "crm_payroll",
  "crm_accounting",
  "crm_accounting_payroll",
];
export const PLAN_PACKAGES: PricingPackage[] = ORDER.map((k) =>
  PRICING_PACKAGES.find((p) => p.key === k),
).filter((p): p is PricingPackage => p !== undefined);
const BEST = "crm_accounting_payroll";
const MODULES = ["CRM", "Accounting", "Payroll"] as const;

const ksh = (cents: number) => (cents / 100).toLocaleString("en-KE");
export const PRICE_RANGE = `KSh ${ksh(PLAN_PACKAGES[0].amountCents)} to KSh ${ksh(
  Math.max(...PLAN_PACKAGES.map((p) => p.amountCents)),
)}`;

/** "2026-12-09" → "9 December 2026". */
export function fmtDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });
}

/** Three steps from trial to paid, on a dark panel like the website's dark sections. */
export function AfterTrialSteps({
  trialDays,
  perStaffFeeKes,
  endsOn,
  ended = false,
}: {
  trialDays?: number;
  perStaffFeeKes: number;
  endsOn?: string;
  ended?: boolean;
}) {
  const steps: [string, string][] = [
    [
      endsOn
        ? `Your trial ${ended ? "ended" : "ends"} on ${fmtDay(endsOn)}.`
        : `Your trial ends after ${trialDays ?? 30} days.`,
      ended
        ? "Nothing was deleted. Your books, customers and invoices are exactly as you left them."
        : "Nothing is deleted. Your books, customers and invoices stay exactly as you left them.",
    ],
    [
      "Pay once for your plan.",
      `${PRICE_RANGE}, depending on the modules you keep. By M-Pesa, no card.`,
    ],
    [
      `Then KSh ${perStaffFeeKes.toLocaleString("en-KE")} per staff member a month.`,
      "For everyone who logs in. Covers hosting, nightly backups, tax updates and support.",
    ],
  ];
  return (
    <div className="rounded-3xl bg-[#0c0c0d] text-[#f5f5f7] px-6 py-8 sm:px-10 sm:py-10">
      <div className="text-[12px] font-medium text-[#8e8e93]">
        After your trial
      </div>
      <ol className="mt-6 grid gap-8 sm:grid-cols-3 sm:gap-6">
        {steps.map(([title, desc], i) => (
          <li
            key={title}
            className="sm:border-l sm:border-[#2c2c2e] sm:pl-6 first:sm:border-l-0 first:sm:pl-0"
          >
            <div className="text-[40px] leading-none font-medium tnum text-[#cfdc00]">
              {i + 1}
            </div>
            <div className="mt-4 text-[15px] font-semibold leading-snug">
              {title}
            </div>
            <div className="mt-1.5 text-[13px] leading-relaxed text-[#a1a1a6]">
              {desc}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Four selectable plan tiles with their one-time prices. */
export function PlanGrid({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (key: string) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Plan"
      className="grid grid-cols-1 sm:grid-cols-2 gap-3"
    >
      {PLAN_PACKAGES.map((p) => {
        const on = value === p.key;
        return (
          <button
            key={p.key}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(p.key)}
            className={`relative text-left rounded-2xl bg-white p-5 transition-[border-color,box-shadow] duration-150 border ${
              on
                ? "border-[var(--color-ink-900)] shadow-[0_0_0_1px_var(--color-ink-900)]"
                : "border-[var(--color-ink-200)] hover:border-[var(--color-ink-400)]"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="text-[14px] font-semibold text-[var(--color-ink-900)]">
                {p.label}
              </div>
              <span
                aria-hidden
                className={`mt-0.5 grid place-items-center w-5 h-5 shrink-0 rounded-full border transition-colors ${
                  on
                    ? "bg-[#cfdc00] border-[#8f9800]"
                    : "border-[var(--color-ink-300)]"
                }`}
              >
                {on && (
                  <svg
                    viewBox="0 0 20 20"
                    className="w-3.5 h-3.5"
                    fill="none"
                    stroke="#1d1d1f"
                    strokeWidth={2.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M5.5 10.5l3 3 6-6.5" />
                  </svg>
                )}
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-1.5">
              <span className="text-[13px] text-[var(--color-ink-500)]">
                KSh
              </span>
              <span className="text-[30px] leading-none font-semibold tracking-tight tnum text-[var(--color-ink-900)]">
                {ksh(p.amountCents)}
              </span>
              <span className="ml-1 text-[12px] text-[var(--color-ink-500)]">
                one time
              </span>
            </div>
            <div className="mt-4 flex flex-wrap gap-1.5">
              {MODULES.map((m) => {
                const has = p.modules.includes(m);
                return (
                  <span
                    key={m}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium ${
                      has
                        ? "bg-[var(--color-ink-100)] text-[var(--color-ink-800)]"
                        : "text-[var(--color-ink-400)] line-through decoration-[var(--color-ink-300)]"
                    }`}
                  >
                    {m}
                  </span>
                );
              })}
              {p.key === BEST && (
                <span className="ml-auto inline-flex items-center rounded-full bg-[#cfdc00] px-2.5 py-1 text-[11.5px] font-medium text-[#1d1d1f]">
                  Everything
                </span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}

type SendState = "idle" | "sending" | "sent" | "error";

/** Plan tiles plus a short request form. Posts to /api/purchase-request,
 *  which prices the package server-side by key; we then call to set it up
 *  and take payment by M-Pesa. */
export function PlanRequest({
  orgName,
  defaultName,
  defaultPhone,
  defaultEmail,
  defaultPlan,
  perStaffFeeKes,
}: {
  orgName: string;
  defaultName: string;
  defaultPhone: string;
  defaultEmail: string;
  defaultPlan?: string | null;
  perStaffFeeKes: number;
}) {
  const [plan, setPlan] = useState<string | null>(
    defaultPlan && PLAN_PACKAGES.some((p) => p.key === defaultPlan)
      ? defaultPlan
      : BEST,
  );
  const [state, setState] = useState<SendState>("idle");
  const [error, setError] = useState<string | null>(null);
  const pkg = PLAN_PACKAGES.find((p) => p.key === plan) ?? null;

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pkg) return;
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name") || "").trim();
    setState("sending");
    setError(null);
    try {
      const res = await fetch("/api/purchase-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name:
            orgName && name && !name.includes(orgName)
              ? `${name} (${orgName})`
              : name,
          phone: f.get("phone"),
          email: f.get("email"),
          packageKey: pkg.key,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Something went wrong. Please try again.");
        setState("error");
        return;
      }
      setState("sent");
    } catch {
      setError("Something went wrong. Please try again.");
      setState("error");
    }
  }

  if (state === "sent" && pkg) {
    return (
      <div className="rounded-2xl border border-[var(--color-ink-200)] bg-white p-6 text-center">
        <div className="mx-auto grid place-items-center w-10 h-10 rounded-full bg-[#cfdc00]">
          <svg
            viewBox="0 0 20 20"
            className="w-5 h-5"
            fill="none"
            stroke="#1d1d1f"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5.5 10.5l3 3 6-6.5" />
          </svg>
        </div>
        <div className="mt-4 text-[16px] font-semibold text-[var(--color-ink-900)]">
          Request sent
        </div>
        <p className="mt-1.5 text-[13px] text-[var(--color-ink-500)] max-w-sm mx-auto">
          We&apos;ll call you to set up {pkg.label} and take the KSh{" "}
          {ksh(pkg.amountCents)} by M-Pesa.
        </p>
      </div>
    );
  }

  const input =
    "w-full rounded-lg border border-[var(--color-ink-200)] bg-white px-3 py-2.5 text-[13.5px] focus:outline-none focus:border-[var(--color-ink-900)]";

  return (
    <div className="space-y-5">
      <PlanGrid value={plan} onChange={setPlan} />
      <form
        onSubmit={submit}
        className="rounded-2xl border border-[var(--color-ink-200)] bg-white p-5 sm:p-6"
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-[12px] font-medium text-[var(--color-ink-600)]">
            Your name
            <input
              name="name"
              required
              defaultValue={defaultName}
              autoComplete="name"
              className={`${input} mt-1.5`}
            />
          </label>
          <label className="text-[12px] font-medium text-[var(--color-ink-600)]">
            Phone
            <input
              name="phone"
              type="tel"
              required
              defaultValue={defaultPhone}
              autoComplete="tel"
              placeholder="07xx xxx xxx"
              className={`${input} mt-1.5`}
            />
          </label>
          <label className="text-[12px] font-medium text-[var(--color-ink-600)]">
            Email
            <input
              name="email"
              type="email"
              required
              defaultValue={defaultEmail}
              autoComplete="email"
              className={`${input} mt-1.5`}
            />
          </label>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-[13px] text-[var(--color-bad)]">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[12.5px] text-[var(--color-ink-500)]">
            {pkg ? (
              <>
                <b className="font-semibold text-[var(--color-ink-900)]">
                  KSh {ksh(pkg.amountCents)}
                </b>{" "}
                once, then KSh {perStaffFeeKes.toLocaleString("en-KE")} per
                staff member a month. Nothing is charged now.
              </>
            ) : (
              "Pick a plan above."
            )}
          </p>
          <button
            type="submit"
            disabled={!pkg || state === "sending"}
            className="shrink-0 rounded-full bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] disabled:opacity-60 text-[14px] font-semibold px-6 py-2.5"
          >
            {state === "sending" ? "Sending…" : "Request this plan"}
          </button>
        </div>
      </form>
    </div>
  );
}
