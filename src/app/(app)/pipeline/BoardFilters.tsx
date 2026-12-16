"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

/** Channel, campaign and owner selects for the Deals board. Each change
 *  rewrites ?source=&campaign=&owner= and the server re-reads the board. */
export function BoardFilters({
  sources,
  campaigns,
  owners,
}: {
  sources: { value: string; label: string }[];
  campaigns: { id: number; name: string }[];
  owners: { id: number; name: string }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();

  function set(key: "source" | "campaign" | "owner", value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    const qs = next.toString();
    start(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  }

  const select =
    "rounded-full border border-[var(--color-ink-200)] bg-white px-3 py-1.5 text-[12.5px] text-[var(--color-ink-600)] outline-none focus:border-[var(--color-accent-500)]";
  const active = params.has("source") || params.has("campaign") || params.has("owner");

  return (
    <div className={`flex flex-wrap items-center gap-2 mb-4 ${pending ? "opacity-60" : ""}`}>
      <select aria-label="Channel" className={select} value={params.get("source") ?? ""} onChange={(e) => set("source", e.target.value)}>
        <option value="">Channel: All</option>
        {sources.map((s) => (
          <option key={s.value} value={s.value}>{s.label}</option>
        ))}
      </select>
      <select aria-label="Campaign" className={select} value={params.get("campaign") ?? ""} onChange={(e) => set("campaign", e.target.value)}>
        <option value="">Campaign: All</option>
        {campaigns.map((c) => (
          <option key={c.id} value={String(c.id)}>{c.name}</option>
        ))}
      </select>
      <select aria-label="Owner" className={select} value={params.get("owner") ?? ""} onChange={(e) => set("owner", e.target.value)}>
        <option value="">Owner: Everyone</option>
        {owners.map((o) => (
          <option key={o.id} value={String(o.id)}>{o.name}</option>
        ))}
      </select>
      {active && (
        <button
          type="button"
          onClick={() => start(() => router.replace(pathname, { scroll: false }))}
          className="text-[12px] text-[var(--color-accent-600)] font-medium px-1"
        >
          Clear
        </button>
      )}
    </div>
  );
}
