import Link from "next/link";
import { db, socialAccounts, contentPillars, marketingCampaigns, members, marketingAssets } from "@/db";
import { and, asc, desc, eq } from "drizzle-orm";
import { platformByKey } from "@/lib/social";

export const field =
  "w-full rounded-lg border border-[var(--color-ink-200)] bg-white px-3 py-2 text-[13px] outline-none focus:border-[var(--color-accent-500)] focus:ring-2 focus:ring-[var(--color-accent-100)] mt-1";
export const labelCls = "text-[12px] font-medium text-[var(--color-ink-600)]";
export const primaryBtn = "rounded-lg bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] text-white text-[13px] font-medium px-4 py-2 whitespace-nowrap shrink-0 disabled:opacity-50";
export const quietBtn = "rounded-lg border border-[var(--color-ink-200)] bg-white hover:bg-[var(--color-ink-50)] text-[13px] font-medium px-3.5 py-2 whitespace-nowrap disabled:opacity-50";

const LINKS = [
  { href: "/marketing/social", label: "Calendar" },
  { href: "/marketing/social/accounts", label: "Accounts & pillars" },
  { href: "/marketing/social/assets", label: "Asset library" },
  { href: "/marketing/social/import", label: "Import results" },
];

/** Second-level links inside Social. */
export function SocialNav({ active }: { active: string }) {
  return (
    <div className="flex flex-wrap gap-1.5 mb-5 text-[12.5px]">
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className={`rounded-full px-3 py-1.5 ${active === l.href ? "bg-[var(--color-ink-900)] text-white" : "bg-white border border-[var(--color-ink-200)] text-[var(--color-ink-600)] hover:bg-[var(--color-ink-50)]"}`}
        >
          {l.label}
        </Link>
      ))}
    </div>
  );
}

export const accountLabel = (a: { platform: string; handle: string }) => `${platformByKey(a.platform)?.label ?? a.platform} ${a.handle}`;

/** Everything the post form's pickers need. Call inside withOrg. */
export async function loadSocialOptions(orgId: number) {
  const [accounts, pillars, campaigns, team, assets] = await Promise.all([
    db.select().from(socialAccounts).where(eq(socialAccounts.orgId, orgId)).orderBy(asc(socialAccounts.platform), asc(socialAccounts.handle)),
    db.select().from(contentPillars).where(eq(contentPillars.orgId, orgId)).orderBy(asc(contentPillars.name)),
    db.select({ id: marketingCampaigns.id, name: marketingCampaigns.name, status: marketingCampaigns.status }).from(marketingCampaigns).where(eq(marketingCampaigns.orgId, orgId)).orderBy(desc(marketingCampaigns.id)),
    db.select({ id: members.id, name: members.name, email: members.email }).from(members).where(and(eq(members.orgId, orgId), eq(members.active, true))),
    db.select().from(marketingAssets).where(eq(marketingAssets.orgId, orgId)).orderBy(desc(marketingAssets.id)),
  ]);
  return {
    accounts,
    pillars,
    campaigns,
    team: team.map((m) => ({ id: m.id, name: m.name || m.email })),
    assets,
  };
}
export type SocialOptions = Awaited<ReturnType<typeof loadSocialOptions>>;

export const STATUS_TONE: Record<string, string> = {
  idea: "bg-[var(--color-ink-100)] text-[var(--color-ink-600)]",
  drafting: "bg-amber-50 text-amber-700",
  in_review: "bg-violet-50 text-violet-700",
  approved: "bg-sky-50 text-sky-700",
  scheduled: "bg-blue-50 text-blue-700",
  posted: "bg-emerald-50 text-emerald-700",
};
