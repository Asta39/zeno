import Link from "next/link";
import { db, socialAccounts, contentPillars, marketingCampaigns, members, marketingAssets } from "@/db";
import { and, asc, desc, eq } from "drizzle-orm";
import { platformByKey } from "@/lib/social";

// Plain style strings live in styles.ts so client forms can import them without the database.
export { field, labelCls, primaryBtn, quietBtn, STATUS_TONE } from "./styles";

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


