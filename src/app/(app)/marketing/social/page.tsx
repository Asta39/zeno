import Link from "next/link";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, socialPosts } from "@/db";
import { and, eq, gte, isNull, lte, or } from "drizzle-orm";
import { todayISO } from "@/lib/money";
import { monthGrid, shiftMonth, calendarDate, pillarMix, platformByKey, formatLabel, statusLabel, engagementRate } from "@/lib/social";
import { marketingAccess } from "../shared";
import { SocialNav, loadSocialOptions, accountLabel, STATUS_TONE, primaryBtn } from "./shared";

export const dynamic = "force-dynamic";

const MONTH_FMT = new Intl.DateTimeFormat("en-KE", { month: "long", year: "numeric", timeZone: "UTC" });
const DAY_FMT = new Intl.DateTimeFormat("en-KE", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export default async function SocialCalendarPage(props: { searchParams: Promise<{ month?: string; view?: string; account?: string }> }) {
  const sp = await props.searchParams;
  const { access } = await marketingAccess();
  const today = todayISO();
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : today.slice(0, 7);
  const view = sp.view === "list" ? "list" : "month";
  const accountFilter = Number(sp.account) || null;
  const weeks = monthGrid(month);
  const from = weeks[0][0];
  const to = weeks.at(-1)![6];
  const canApprove = access.isOwner || access.perms.has("marketing_approve");

  const { opts, posts, review, undated } = await withOrg(async () => {
    const opts = await loadSocialOptions(access.orgId);
    const acc = accountFilter ? eq(socialPosts.accountId, accountFilter) : undefined;
    // A post belongs on the day it went out, else the day it's planned for.
    const posts = await db.select().from(socialPosts).where(and(
      eq(socialPosts.orgId, access.orgId),
      acc,
      or(
        and(gte(socialPosts.postedAt, from), lte(socialPosts.postedAt, `${to}T23:59`)),
        and(isNull(socialPosts.postedAt), gte(socialPosts.planDate, from), lte(socialPosts.planDate, to)),
      ),
    ));
    const review = canApprove
      ? await db.select().from(socialPosts).where(and(eq(socialPosts.orgId, access.orgId), eq(socialPosts.status, "in_review")))
      : [];
    const undated = await db.select().from(socialPosts).where(and(eq(socialPosts.orgId, access.orgId), acc, isNull(socialPosts.planDate), isNull(socialPosts.postedAt)));
    return { opts, posts, review, undated };
  });

  const accountById = new Map(opts.accounts.map((a) => [a.id, a]));
  const pillarById = new Map(opts.pillars.map((p) => [p.id, p]));
  const byDay = new Map<string, typeof posts>();
  for (const p of posts) {
    const d = calendarDate(p);
    if (!d) continue;
    byDay.set(d, [...(byDay.get(d) ?? []), p]);
  }
  for (const list of byDay.values()) list.sort((a, b) => (a.planTime ?? a.postedAt?.slice(11) ?? "").localeCompare(b.planTime ?? b.postedAt?.slice(11) ?? ""));
  const monthPosts = posts.filter((p) => calendarDate(p)?.startsWith(month));
  const mix = pillarMix(monthPosts);
  const sorted = [...monthPosts].sort((a, b) => (calendarDate(a) ?? "").localeCompare(calendarDate(b) ?? ""));

  const q = (o: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const merged = { month, view, account: accountFilter ? String(accountFilter) : null, ...o };
    for (const [k, v] of Object.entries(merged)) if (v && !(k === "view" && v === "month")) p.set(k, v);
    return `/marketing/social?${p.toString()}`;
  };
  const platformShort = (accountId: number | null) => {
    const a = accountId ? accountById.get(accountId) : null;
    return a ? platformByKey(a.platform)?.label ?? a.platform : "No account";
  };

  return (
    <>
      <PageHeader title="Social" subtitle="Plan posts, get them approved, then log how they did." action={<Link href="/marketing/social/new" className={primaryBtn}>New post</Link>} />
      <SocialNav active="/marketing/social" />

      {review.length > 0 && (
        <div className="card p-4 mb-5 border-l-4" style={{ borderLeftColor: "rgb(139 92 246)" }}>
          <div className="text-[13px] font-semibold mb-2">Waiting for your approval ({review.length})</div>
          <ul className="space-y-1 text-[13px]">
            {review.map((p) => (
              <li key={p.id}>
                <Link href={`/marketing/social/${p.id}`} className="hover:underline">{p.title}</Link>
                <span className="text-[var(--color-ink-400)]"> · {platformShort(p.accountId)}{p.planDate ? ` · for ${p.planDate}` : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {opts.accounts.length === 0 && (
        <div className="card p-4 mb-5 text-[13px] text-[var(--color-ink-600)]">
          Start by adding your accounts (Instagram, TikTok…) and a few content pillars under <Link href="/marketing/social/accounts" className="underline">Accounts & pillars</Link>.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Link href={q({ month: shiftMonth(month, -1) })} className="rounded-lg border border-[var(--color-ink-200)] bg-white px-2.5 py-1.5 text-[13px]" aria-label="Previous month">‹</Link>
        <div className="text-[15px] font-semibold min-w-[150px] text-center">{MONTH_FMT.format(new Date(`${month}-01T00:00:00Z`))}</div>
        <Link href={q({ month: shiftMonth(month, 1) })} className="rounded-lg border border-[var(--color-ink-200)] bg-white px-2.5 py-1.5 text-[13px]" aria-label="Next month">›</Link>
        {month !== today.slice(0, 7) && <Link href={q({ month: today.slice(0, 7) })} className="text-[12.5px] text-[var(--color-ink-500)] hover:underline ml-1">Today</Link>}
        <div className="ml-auto flex flex-wrap gap-1.5 text-[12.5px]">
          <Link href={q({ view: "month" })} className={`rounded-full px-3 py-1.5 ${view === "month" ? "bg-[var(--color-ink-900)] text-white" : "border border-[var(--color-ink-200)] bg-white"}`}>Month</Link>
          <Link href={q({ view: "list" })} className={`rounded-full px-3 py-1.5 ${view === "list" ? "bg-[var(--color-ink-900)] text-white" : "border border-[var(--color-ink-200)] bg-white"}`}>List</Link>
        </div>
      </div>

      {opts.accounts.length > 1 && (
        <div className="flex flex-wrap gap-1.5 mb-4 text-[12px]">
          <Link href={q({ account: null })} className={`rounded-full px-2.5 py-1 ${!accountFilter ? "bg-[var(--color-ink-100)] font-medium" : "text-[var(--color-ink-500)]"}`}>All accounts</Link>
          {opts.accounts.filter((a) => !a.archived).map((a) => (
            <Link key={a.id} href={q({ account: String(a.id) })} className={`rounded-full px-2.5 py-1 ${accountFilter === a.id ? "bg-[var(--color-ink-100)] font-medium" : "text-[var(--color-ink-500)]"}`}>{accountLabel(a)}</Link>
          ))}
        </div>
      )}

      {monthPosts.length > 0 && (
        <div className="card p-4 mb-4">
          <div className="flex items-center justify-between text-[12.5px] mb-2">
            <span className="font-medium">Pillar mix this month</span>
            <span className="text-[var(--color-ink-400)]">{monthPosts.length} post{monthPosts.length === 1 ? "" : "s"}</span>
          </div>
          <div className="flex h-2.5 rounded-full overflow-hidden bg-[var(--color-ink-100)]">
            {mix.map((m) => (
              <div key={m.pillarId ?? "none"} style={{ width: `${m.share * 100}%`, background: m.pillarId ? pillarById.get(m.pillarId)?.color : "#d4d4d8" }} title={`${m.pillarId ? pillarById.get(m.pillarId)?.name : "No pillar"}: ${m.count}`} />
            ))}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[11.5px] text-[var(--color-ink-500)]">
            {mix.map((m) => (
              <span key={m.pillarId ?? "none"} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ background: m.pillarId ? pillarById.get(m.pillarId)?.color : "#d4d4d8" }} />
                {m.pillarId ? pillarById.get(m.pillarId)?.name : "No pillar"} {Math.round(m.share * 100)}%
              </span>
            ))}
          </div>
          {mix[0] && mix[0].pillarId && mix[0].share > 0.5 && monthPosts.length >= 6 && (
            <p className="text-[11.5px] text-[var(--color-warn)] mt-2">{pillarById.get(mix[0].pillarId)?.name} is over half of this month. Mixing in other pillars keeps the feed from feeling repetitive.</p>
          )}
        </div>
      )}

      {view === "month" && (
        <div className="card overflow-hidden hidden md:block mb-5">
          <div className="grid grid-cols-7 text-[11px] font-semibold text-[var(--color-ink-500)] border-b border-[var(--color-ink-100)]">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="px-2 py-2">{d}</div>)}
          </div>
          {weeks.map((week) => (
            <div key={week[0]} className="grid grid-cols-7 border-b last:border-b-0 border-[var(--color-ink-100)]">
              {week.map((day) => {
                const inMonth = day.startsWith(month);
                const list = byDay.get(day) ?? [];
                return (
                  <div key={day} className={`group min-h-[104px] border-r last:border-r-0 border-[var(--color-ink-100)] p-1.5 ${inMonth ? "" : "bg-[var(--color-ink-50)]/60"}`}>
                    <div className="flex items-center justify-between">
                      <span className={`text-[11.5px] tnum ${day === today ? "bg-[var(--color-accent-500)] text-white rounded-full px-1.5" : inMonth ? "text-[var(--color-ink-600)]" : "text-[var(--color-ink-300)]"}`}>{Number(day.slice(8))}</span>
                      <Link href={`/marketing/social/new?date=${day}`} className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[13px] leading-none text-[var(--color-ink-400)] hover:text-[var(--color-ink-900)] px-1" aria-label={`New post on ${day}`}>+</Link>
                    </div>
                    <div className="mt-1 space-y-1">
                      {list.slice(0, 4).map((p) => (
                        <Link key={p.id} href={`/marketing/social/${p.id}`} className="block rounded-md px-1.5 py-1 text-[11px] leading-tight bg-white border border-[var(--color-ink-100)] hover:border-[var(--color-ink-300)]" style={{ borderLeft: `3px solid ${p.pillarId ? pillarById.get(p.pillarId)?.color ?? "#d4d4d8" : "#d4d4d8"}` }}>
                          <span className="block truncate font-medium">{p.title}</span>
                          <span className="block truncate text-[var(--color-ink-400)]">{platformShort(p.accountId)} · {statusLabel(p.status)}</span>
                        </Link>
                      ))}
                      {list.length > 4 && <Link href={q({ view: "list" })} className="block text-[11px] text-[var(--color-ink-500)] px-1">+{list.length - 4} more</Link>}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}

      <div className={view === "month" ? "md:hidden mb-5" : "mb-5"}>
        {sorted.length === 0 ? (
          <div className="card p-6 text-center text-[13px] text-[var(--color-ink-500)]">Nothing planned this month yet.</div>
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[720px] text-[13px]">
              <thead>
                <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                  <th className="text-left font-semibold px-4 py-3">Day</th>
                  <th className="text-left font-semibold px-4 py-3">Post</th>
                  <th className="text-left font-semibold px-4 py-3">Account</th>
                  <th className="text-left font-semibold px-4 py-3">Status</th>
                  <th className="text-right font-semibold px-4 py-3">Reach</th>
                  <th className="text-right font-semibold px-4 py-3">Engagement</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((p) => {
                  const d = calendarDate(p)!;
                  const rate = engagementRate(p);
                  return (
                    <tr key={p.id} className="hairline-t">
                      <td className="px-4 py-2.5 whitespace-nowrap text-[var(--color-ink-500)]">{DAY_FMT.format(new Date(`${d}T00:00:00Z`))}{p.planTime && !p.postedAt ? ` · ${p.planTime}` : ""}</td>
                      <td className="px-4 py-2.5">
                        <Link href={`/marketing/social/${p.id}`} className="font-medium hover:underline">{p.title}</Link>
                        <div className="text-[11.5px] text-[var(--color-ink-400)]">{formatLabel(p.format)}{p.pillarId ? ` · ${pillarById.get(p.pillarId)?.name ?? ""}` : ""}</div>
                      </td>
                      <td className="px-4 py-2.5">{p.accountId && accountById.has(p.accountId) ? accountLabel(accountById.get(p.accountId)!) : "—"}</td>
                      <td className="px-4 py-2.5"><span className={`rounded-full px-2 py-0.5 text-[11.5px] ${STATUS_TONE[p.status] ?? ""}`}>{statusLabel(p.status)}</span></td>
                      <td className="px-4 py-2.5 text-right tnum">{p.reach?.toLocaleString("en-KE") ?? p.views?.toLocaleString("en-KE") ?? "—"}</td>
                      <td className="px-4 py-2.5 text-right tnum">{rate === null ? "—" : `${(rate * 100).toFixed(1)}%`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {undated.length > 0 && (
        <div className="card p-4">
          <div className="text-[13px] font-semibold mb-2">Ideas without a date ({undated.length})</div>
          <ul className="space-y-1 text-[13px]">
            {undated.map((p) => (
              <li key={p.id}>
                <Link href={`/marketing/social/${p.id}`} className="hover:underline">{p.title}</Link>
                <span className="text-[var(--color-ink-400)]"> · {platformShort(p.accountId)} · {statusLabel(p.status)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
