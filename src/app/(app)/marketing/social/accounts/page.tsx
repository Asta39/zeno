import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, socialFollowerCounts, socialPosts } from "@/db";
import { and, eq, gte } from "drizzle-orm";
import { todayISO } from "@/lib/money";
import { platformByKey, followerGrowth } from "@/lib/social";
import { marketingAccess } from "../../shared";
import { SocialNav, loadSocialOptions } from "../shared";
import { AccountForm, FollowerEntry, ArchiveToggle, PillarForm } from "./AccountForms";

export const dynamic = "force-dynamic";

const daysAgo = (today: string, n: number) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

export default async function SocialAccountsPage() {
  const { access } = await marketingAccess();
  const today = todayISO();
  const since = daysAgo(today, 30);
  const { opts, counts, posts } = await withOrg(async () => ({
    opts: await loadSocialOptions(access.orgId),
    counts: await db.select().from(socialFollowerCounts).where(eq(socialFollowerCounts.orgId, access.orgId)),
    posts: await db.select({ accountId: socialPosts.accountId, pillarId: socialPosts.pillarId }).from(socialPosts)
      .where(and(eq(socialPosts.orgId, access.orgId), eq(socialPosts.status, "posted"), gte(socialPosts.postedAt, since))),
  }));
  const countsBy = new Map<number, { date: string; followers: number }[]>();
  for (const c of counts) countsBy.set(c.accountId, [...(countsBy.get(c.accountId) ?? []), c]);
  const postsBy = new Map<number, number>();
  const pillarUse = new Map<number, number>();
  for (const p of posts) {
    if (p.accountId) postsBy.set(p.accountId, (postsBy.get(p.accountId) ?? 0) + 1);
    if (p.pillarId) pillarUse.set(p.pillarId, (pillarUse.get(p.pillarId) ?? 0) + 1);
  }
  const accounts = [...opts.accounts].sort((a, b) => Number(a.archived) - Number(b.archived));
  const pillars = [...opts.pillars].sort((a, b) => Number(a.archived) - Number(b.archived));

  return (
    <>
      <PageHeader title="Accounts & pillars" subtitle="Your brand's profiles and the themes you post about." />
      <SocialNav active="/marketing/social/accounts" />
      <div className="mb-5"><AccountForm team={opts.team} /></div>

      <div className="card overflow-x-auto mb-2">
        <table className="w-full min-w-[820px] text-[13px]">
          <thead>
            <tr className="text-[11.5px] text-[var(--color-ink-500)]">
              <th className="text-left font-semibold px-4 py-3">Account</th>
              <th className="text-right font-semibold px-4 py-3">Followers</th>
              <th className="text-right font-semibold px-4 py-3">Last 30 days</th>
              <th className="text-right font-semibold px-4 py-3">Posts, 30 days</th>
              <th className="text-left font-semibold px-4 py-3">Add a follower count</th>
              <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {accounts.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-[var(--color-ink-500)]">No accounts yet. Add each profile your brand posts from.</td></tr>
            )}
            {accounts.map((a) => {
              const list = (countsBy.get(a.id) ?? []).sort((x, y) => x.date.localeCompare(y.date));
              const latest = list.at(-1);
              const g = followerGrowth(list, since, today);
              return (
                <tr key={a.id} className={`hairline-t align-top ${a.archived ? "text-[var(--color-ink-400)]" : ""}`}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{platformByKey(a.platform)?.label ?? a.platform} {a.url ? <a href={a.url} target="_blank" rel="noopener noreferrer" className="hover:underline">{a.handle}</a> : a.handle}</div>
                    {a.goal && <div className="text-[11.5px] text-[var(--color-ink-400)]">{a.goal}</div>}
                    {a.ownerMemberId && <div className="text-[11.5px] text-[var(--color-ink-400)]">Looked after by {opts.team.find((m) => m.id === a.ownerMemberId)?.name ?? "—"}</div>}
                  </td>
                  <td className="px-4 py-3 text-right tnum">
                    {latest ? latest.followers.toLocaleString("en-KE") : "—"}
                    {latest && <div className="text-[11px] text-[var(--color-ink-400)]">{latest.date}</div>}
                  </td>
                  <td className={`px-4 py-3 text-right tnum ${g.change === null ? "" : g.change >= 0 ? "text-[var(--color-good)]" : "text-[var(--color-bad)]"}`}>
                    {g.change === null || list.length < 2 ? "—" : `${g.change >= 0 ? "+" : ""}${g.change.toLocaleString("en-KE")}${g.rate !== null ? ` (${(g.rate * 100).toFixed(1)}%)` : ""}`}
                  </td>
                  <td className="px-4 py-3 text-right tnum">{postsBy.get(a.id) ?? 0}</td>
                  <td className="px-4 py-3">{!a.archived && <FollowerEntry accountId={a.id} today={today} />}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-3">
                    <AccountForm team={opts.team} initial={a} />
                    <ArchiveToggle id={a.id} archived={a.archived} kind="account" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11.5px] text-[var(--color-ink-400)] mb-8">Note the follower count once a week (same day each week) and the growth figures fill in.</p>

      <div className="flex items-end justify-between mb-3">
        <div>
          <h2 className="text-[15px] font-semibold">Content pillars</h2>
          <p className="text-[12.5px] text-[var(--color-ink-500)]">Three to five themes you keep coming back to. The calendar shows each month's mix.</p>
        </div>
        <PillarForm used={opts.pillars.map((p) => p.color)} />
      </div>
      {pillars.length === 0 ? (
        <div className="card p-6 text-center text-[13px] text-[var(--color-ink-500)]">No pillars yet. Good starters: product in use, behind the scenes, customer stories, tips, offers.</div>
      ) : (
        <div className="card divide-y divide-[var(--color-ink-100)]">
          {pillars.map((p) => (
            <div key={p.id} className={`px-4 py-3 flex flex-wrap items-center gap-3 text-[13px] ${p.archived ? "text-[var(--color-ink-400)]" : ""}`}>
              <span className="h-3 w-3 rounded-full shrink-0" style={{ background: p.color }} />
              <div className="flex-1 min-w-[200px]">
                <div className="font-medium">{p.name}</div>
                {p.description && <div className="text-[11.5px] text-[var(--color-ink-400)]">{p.description}</div>}
              </div>
              <span className="text-[12px] text-[var(--color-ink-500)] tnum">{pillarUse.get(p.id) ?? 0} posts in 30 days</span>
              <span className="space-x-3 whitespace-nowrap">
                <PillarForm initial={p} used={[]} />
                <ArchiveToggle id={p.id} archived={p.archived} kind="pillar" />
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
