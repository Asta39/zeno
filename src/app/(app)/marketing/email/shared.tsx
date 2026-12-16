import Link from "next/link";

const LINKS = [
  { href: "/marketing/email", label: "Emails" },
  { href: "/marketing/email/sequences", label: "Automatic follow-ups" },
  { href: "/marketing/email/domain", label: "Sending domain" },
];

export function EmailNav({ active }: { active: string }) {
  return (
    <div className="flex flex-wrap gap-1.5 mb-5 text-[12.5px]">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className={`rounded-full px-3 py-1.5 ${active === l.href ? "bg-[var(--color-ink-900)] text-white" : "bg-white border border-[var(--color-ink-200)] text-[var(--color-ink-600)] hover:bg-[var(--color-ink-50)]"}`}>
          {l.label}
        </Link>
      ))}
    </div>
  );
}

export function DomainBanner({ status, domain }: { status: string | null; domain: string | null }) {
  if (status === "verified") return null;
  return (
    <div className="card p-4 mb-5 flex flex-wrap items-center gap-3 text-[13px] border-l-4" style={{ borderLeftColor: "var(--color-warn)" }}>
      <div className="flex-1 min-w-[220px]">
        <div className="font-semibold">{domain ? `${domain} isn't verified yet` : "Set up your sending domain first"}</div>
        <div className="text-[var(--color-ink-500)]">Emails go out from your own address (like hello@yourbusiness.co.ke), so they land in inboxes and replies come to you. You can write drafts meanwhile.</div>
      </div>
      <Link href="/marketing/email/domain" className="rounded-lg bg-[var(--color-ink-900)] text-white px-3.5 py-2 text-[13px] font-medium whitespace-nowrap">{domain ? "Check DNS records" : "Set up domain"}</Link>
    </div>
  );
}

/** `allLabel` names the "all" audience: email reaches only people who agreed, SMS everyone who hasn't opted out. */
export function audienceLabel(type: string, key: string | null, groups: { id: number; name: string }[], segments: readonly { key: string; name: string }[], allLabel = "All customers who agreed to marketing") {
  if (type === "group") return `Group: ${groups.find((g) => String(g.id) === key)?.name ?? "deleted group"}`;
  if (type === "segment") return key === "win_back" ? "Segment: Win-back (at risk, needs attention, lapsed)" : `Segment: ${segments.find((s) => s.key === key)?.name ?? key}`;
  if (type === "open_quote") return "People with an open quote";
  return allLabel;
}
