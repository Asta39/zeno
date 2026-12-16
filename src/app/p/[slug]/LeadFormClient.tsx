"use client";

import { submitForm } from "@/lib/form-submit";
import { useEffect, useState, useTransition } from "react";
import { submitLeadAction } from "@/lib/lead-public";
import { LEAD_SOURCES } from "@/lib/marketing";

const input = "w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-[15px] outline-none focus:border-gray-900 focus:ring-2 focus:ring-gray-200";

export interface PublicForm {
  slug: string;
  title: string;
  intro: string | null;
  askEmail: boolean;
  requireEmail: boolean;
  askCompany: boolean;
  askMessage: boolean;
  askSource: boolean;
  consentText: string | null;
}

export function LeadFormClient({ orgSlug, orgName, form, tracking, accent }: {
  orgSlug: string;
  orgName: string;
  form: PublicForm;
  tracking: { ref: string | null; utmSource: string | null; utmMedium: string | null; utmCampaign: string | null };
  accent?: string | null;
}) {
  const [startedAt, setStartedAt] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null | false>(false);
  const [pending, start] = useTransition();
  useEffect(() => setStartedAt(Date.now()), []);

  if (done !== false) {
    return (
      <div className="text-center py-8">
        <div className="mx-auto mb-3 h-12 w-12 rounded-full bg-emerald-50 grid place-items-center text-emerald-600 text-2xl">✓</div>
        <h2 className="text-lg font-semibold">Thank you</h2>
        <p className="text-sm text-gray-600 mt-1 whitespace-pre-wrap">{done || `${orgName} will be in touch soon.`}</p>
      </div>
    );
  }

  return (
    <form
      onSubmit={submitForm((fd) => {
        setError(null);
        start(async () => {
          const res = await submitLeadAction(orgSlug, form.slug, {
            name: String(fd.get("name") || ""),
            phone: String(fd.get("phone") || ""),
            email: String(fd.get("email") || ""),
            company: String(fd.get("company") || ""),
            message: String(fd.get("message") || ""),
            heardFrom: String(fd.get("heardFrom") || ""),
            consent: fd.get("consent") === "on",
            website: String(fd.get("website") || ""),
            startedAt,
            ...tracking,
          });
          if ("error" in res) return setError(res.error);
          setDone(res.thankYou);
        });
      })}
      className="space-y-3.5"
    >
      <div>
        <h2 className="text-lg font-semibold">{form.title}</h2>
        {form.intro && <p className="text-sm text-gray-600 mt-1 whitespace-pre-wrap">{form.intro}</p>}
      </div>
      <label className="block text-sm">
        <span className="font-medium">Your name</span>
        <input name="name" required autoComplete="name" className={input + " mt-1"} />
      </label>
      <label className="block text-sm">
        <span className="font-medium">Phone</span>
        <input name="phone" required type="tel" inputMode="tel" autoComplete="tel" placeholder="0712 345 678" className={input + " mt-1"} />
      </label>
      {form.askEmail && (
        <label className="block text-sm">
          <span className="font-medium">Email{!form.requireEmail && <span className="font-normal text-gray-400"> (optional)</span>}</span>
          <input name="email" type="email" autoComplete="email" required={form.requireEmail} className={input + " mt-1"} />
        </label>
      )}
      {form.askCompany && (
        <label className="block text-sm">
          <span className="font-medium">Business name <span className="font-normal text-gray-400">(optional)</span></span>
          <input name="company" autoComplete="organization" className={input + " mt-1"} />
        </label>
      )}
      {form.askMessage && (
        <label className="block text-sm">
          <span className="font-medium">What can we help with? <span className="font-normal text-gray-400">(optional)</span></span>
          <textarea name="message" rows={3} className={input + " mt-1"} />
        </label>
      )}
      {form.askSource && (
        <label className="block text-sm">
          <span className="font-medium">How did you hear about us?</span>
          <select name="heardFrom" className={input + " mt-1"} defaultValue="">
            <option value="">Choose one (optional)</option>
            {LEAD_SOURCES.filter((s) => s !== "SMS campaign").map((s) => <option key={s} value={s}>{s === "Referral" ? "A friend or customer told me" : s}</option>)}
          </select>
        </label>
      )}
      {/* Honeypot: invisible to people, tempting to bots. */}
      <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
        <label>Website <input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <label className="flex items-start gap-2.5 text-sm text-gray-700">
        <input type="checkbox" name="consent" className="mt-1 h-4 w-4" />
        <span>{form.consentText || `Send me offers and news from ${orgName} by SMS and email. I can opt out any time.`}</span>
      </label>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button disabled={pending || !startedAt} className="w-full rounded-xl px-4 py-3 text-[15px] font-semibold text-white disabled:opacity-60" style={{ background: accent || "#111827" }}>
        {pending ? "Sending…" : "Send"}
      </button>
      <p className="text-[11.5px] text-gray-400 text-center">Your details go to {orgName} only.</p>
    </form>
  );
}
