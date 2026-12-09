"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Demo company banner + guided 4-step tour (docs/DEMO-SANDBOX.md §8).
 *  Rendered only for the shared demo guest. */

type Step = { n: 1 | 2 | 3 | 4; title: string; body: string };

const STEPS: Step[] = [
  { n: 1, title: "The quote", body: "Day one: 500 calendars for Upendo Sacco, VAT on every line. One click turns it into an invoice." },
  { n: 2, title: "The deposit", body: "Next day: invoice {invoice}. The KSh 45,000 deposit is already on it. The balance was due three days later." },
  { n: 3, title: "Send the M-Pesa prompt", body: "The balance is overdue and the customer keeps saying “tomorrow”. Click “Request via Gateway (STK)” and send. In the demo no real phone is contacted." },
  { n: 4, title: "Paid", body: "Seconds later: balance KSh 0. The payment is matched to the invoice and posted to your M-Pesa account." },
];

const KEY = "zeno-demo-tour";

export function DemoTour({
  quoteId,
  invoiceId,
  invoiceNumber,
}: {
  quoteId: number | null;
  /** This visitor's own copy of the tour invoice (src/lib/demo-tour.ts). */
  invoiceId: number | null;
  invoiceNumber: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [step, setStep] = useState<number>(0); // 0 = closed
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const fromUrl = Number(params.get("tour"));
    const saved = Number(localStorage.getItem(KEY) ?? "1");
    setStep(fromUrl >= 1 && fromUrl <= 4 ? fromUrl : saved);
    setReady(true);
  }, [params]);

  useEffect(() => {
    if (ready) localStorage.setItem(KEY, String(step));
  }, [step, ready]);

  useEffect(() => {
    const onPaid = () => setStep(4);
    window.addEventListener("zeno-demo-paid", onPaid);
    return () => window.removeEventListener("zeno-demo-paid", onPaid);
  }, []);

  const goTo = (n: number) => {
    setStep(n);
    const href = n === 1 && quoteId ? `/sales/quotes/${quoteId}` : n >= 2 && invoiceId ? `/sales/invoices/${invoiceId}` : null;
    if (href && pathname !== href) router.push(`${href}?tour=${n}`);
  };

  const found = STEPS.find((s) => s.n === step);
  const current = found && { ...found, body: found.body.replace("{invoice}", invoiceNumber ?? "INV-0412") };

  return (
    <>
      <div className="no-print relative z-40 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-[#1D1D1F] px-4 py-2 text-center text-[12.5px] text-white">
        <span>You&rsquo;re in a demo company. Changes reset tonight.</span>
        <span className="flex items-center gap-3">
          {!current && (
            <button type="button" onClick={() => goTo(1)} className="underline-offset-2 hover:underline">
              Tour
            </button>
          )}
          <a href="/demo/exit?to=/signup" className="font-medium text-[#cfdc00] underline-offset-2 hover:underline">
            Start free trial &rsaquo;
          </a>
          <a href="/demo/exit?to=/" className="text-white/70 underline-offset-2 hover:underline">
            Back to zenobooks.co.ke
          </a>
        </span>
      </div>

      {ready && current && (
        <div
          role="dialog"
          aria-label={`Demo tour, step ${current.n} of 4`}
          className="no-print fixed inset-x-0 bottom-0 z-50 border-t border-[#D2D2D7] bg-white px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-4 shadow-[0_-16px_32px_-8px_rgba(29,29,31,.18)] md:inset-x-auto md:bottom-6 md:left-1/2 md:w-[560px] md:-translate-x-1/2 md:rounded-2xl md:border"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-[12px] font-medium text-[#6E6E73]">
                {STEPS.map((s) => (
                  <span
                    key={s.n}
                    className={`h-1 w-8 rounded-full ${s.n <= current.n ? "bg-[var(--color-accent-500)]" : "bg-[#D2D2D7]"}`}
                  />
                ))}
                <span className="ml-1">Step {current.n} of 4</span>
              </div>
              <div className="mt-2 text-[17px] font-semibold text-[#1D1D1F]">{current.title}</div>
              <p className="mt-1 text-[15px] leading-relaxed text-[#515154]">{current.body}</p>
            </div>
            <button
              type="button"
              aria-label="Close the tour and explore freely"
              onClick={() => setStep(0)}
              className="shrink-0 rounded-full px-2 text-[20px] leading-none text-[#6E6E73] hover:text-[#1D1D1F]"
            >
              &times;
            </button>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {current.n < 3 && (
              <button
                type="button"
                onClick={() => goTo(current.n + 1)}
                className="h-11 rounded-full bg-[var(--color-accent-500)] px-6 text-[15px] font-medium text-white hover:bg-[var(--color-accent-600)]"
              >
                Next &rsaquo;
              </button>
            )}
            {current.n === 3 && (
              <span className="text-[13px] text-[#6E6E73]">Waiting for you to send the prompt&hellip;</span>
            )}
            {current.n === 4 && (
              <>
                <a
                  href="/demo/exit?to=/signup"
                  className="inline-flex h-11 items-center rounded-full bg-[var(--color-accent-500)] px-6 text-[15px] font-medium text-white hover:bg-[var(--color-accent-600)]"
                >
                  Start your 30-day free trial
                </a>
                <a
                  href="https://wa.me/254115706542?text=Hi%2C%20I%20tried%20the%20Zeno%20demo.%20Can%20I%20get%20a%2010-minute%20walkthrough%3F"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[15px] font-medium text-[#1D1D1F] underline-offset-2 hover:underline"
                >
                  10-minute walkthrough on WhatsApp &rsaquo;
                </a>
              </>
            )}
            <button type="button" onClick={() => setStep(0)} className="ml-auto text-[13px] text-[#6E6E73] hover:text-[#1D1D1F]">
              Explore freely
            </button>
          </div>
        </div>
      )}
    </>
  );
}
