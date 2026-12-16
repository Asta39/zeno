/** Shared class strings for marketing forms. No server imports: safe in client components. */
export const field =
  "w-full rounded-lg border border-[var(--color-ink-200)] bg-white px-3 py-2 text-[13px] outline-none focus:border-[var(--color-accent-500)] focus:ring-2 focus:ring-[var(--color-accent-100)] mt-1";
export const labelCls = "text-[12px] font-medium text-[var(--color-ink-600)]";
export const primaryBtn = "rounded-lg bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] text-white text-[13px] font-medium px-4 py-2 whitespace-nowrap shrink-0 disabled:opacity-50";
export const quietBtn = "rounded-lg border border-[var(--color-ink-200)] bg-white hover:bg-[var(--color-ink-50)] text-[13px] font-medium px-3.5 py-2 whitespace-nowrap disabled:opacity-50";

export const STATUS_TONE: Record<string, string> = {
  idea: "bg-[var(--color-ink-100)] text-[var(--color-ink-600)]",
  drafting: "bg-amber-50 text-amber-700",
  in_review: "bg-violet-50 text-violet-700",
  approved: "bg-sky-50 text-sky-700",
  scheduled: "bg-blue-50 text-blue-700",
  posted: "bg-emerald-50 text-emerald-700",
};
