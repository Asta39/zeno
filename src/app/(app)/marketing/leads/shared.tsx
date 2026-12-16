import Link from "next/link";

const LINKS = [
  { href: "/marketing/leads", label: "Forms" },
  { href: "/marketing/leads/links", label: "Tracked links & QR" },
  { href: "/marketing/leads/bio", label: "Link-in-bio page" },
];

export function LeadsNav({ active }: { active: string }) {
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

export const daysAgo = (today: string, n: number) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
