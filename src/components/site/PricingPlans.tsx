"use client";

import { useEffect, useRef, useState } from "react";
import type { PricingPackage } from "@/lib/pricing-packages";
import s from "./site.module.css";

const fmt = (cents: number) => (cents / 100).toLocaleString("en-KE");

/** What each module brings, shown under every package that includes it. */
const MODULE_POINTS: Record<string, string> = {
  CRM: "Customers, quotes, invoices and M-Pesa prompts",
  Accounting: "Expenses, bills, banking, VAT and reports",
  Payroll: "PAYE, NSSF, SHIF, AHL and payslips",
};

type State = "idle" | "sending" | "sent" | "error";

/** Package cards plus the purchase-request form (posts to
 *  /api/purchase-request, which looks the price up by key). */
export function PricingPlans({ packages, best }: { packages: PricingPackage[]; best: string }) {
  const [open, setOpen] = useState<PricingPackage | null>(null);

  return (
    <>
      <div className={s.plans}>
        {packages.map((p) => (
          <article key={p.key} className={`${s.plan} ${p.key === best ? s.planBest : ""}`} data-reveal>
            {p.key === best && <span className={s.planFlag}>Everything</span>}
            <h2 className={s.planName}>{p.label}</h2>
            <p className={`${s.planPrice} ${s.num}`}>
              <small>KSh</small>
              {fmt(p.amountCents)}
            </p>
            <p className={s.planOnce}>One time, after your trial</p>
            <ul className={s.planList}>
              {p.modules.map((m) => (
                <li key={m}>{MODULE_POINTS[m] ?? m}</li>
              ))}
              <li>Setup and onboarding help</li>
            </ul>
            <button
              type="button"
              className={`${s.btn} ${s.planBtn} ${p.key === best ? "" : s.planBtnGhost}`}
              onClick={() => setOpen(p)}
            >
              Request this plan
            </button>
          </article>
        ))}
      </div>
      {open && <RequestForm pkg={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function RequestForm({ pkg, onClose }: { pkg: PricingPackage; onClose: () => void }) {
  const [state, setState] = useState<State>("idle");
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setState("sending");
    setError(null);
    try {
      const res = await fetch("/api/purchase-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: f.get("name"), phone: f.get("phone"), email: f.get("email"), packageKey: pkg.key }),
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

  return (
    <div className={s.reqBack} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className={s.req} role="dialog" aria-modal="true" aria-labelledby="req-title">
        {state === "sent" ? (
          <>
            <h2 id="req-title">Request sent.</h2>
            <p>We&apos;ll call you to arrange payment by M-Pesa and get {pkg.label} set up.</p>
            <div className={s.reqRow}>
              <button type="button" className={s.btn} onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 id="req-title">{pkg.label}</h2>
            <p>
              KSh {fmt(pkg.amountCents)} one time. Nothing is charged now: leave your details, we call you to set it up, then
              you pay by M-Pesa.
            </p>
            <form onSubmit={submit}>
              <label>
                Full name
                <input ref={first} name="name" required autoComplete="name" />
              </label>
              <label>
                Phone
                <input name="phone" type="tel" required autoComplete="tel" placeholder="07xx xxx xxx" />
              </label>
              <label>
                Email
                <input name="email" type="email" required autoComplete="email" placeholder="you@company.co.ke" />
              </label>
              {error && (
                <p className={s.reqErr} role="alert">
                  {error}
                </p>
              )}
              <div className={s.reqRow}>
                <button type="button" className={`${s.btn} ${s.planBtnGhost}`} onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" className={s.btn} disabled={state === "sending"}>
                  {state === "sending" ? "Sending…" : "Send request"}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
