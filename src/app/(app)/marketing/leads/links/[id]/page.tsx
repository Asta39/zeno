import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, trackedLinks, trackedLinkClicks, leadFormSubmissions, contacts } from "@/db";
import { and, desc, eq, gte } from "drizzle-orm";
import { todayISO } from "@/lib/money";
import { appOrigin } from "@/lib/receipts/tokens";
import { mediumLabel, isInternal } from "@/lib/leads";
import { marketingAccess, Tile } from "../../../shared";
import { loadSocialOptions } from "../../../social/shared";
import { LeadsNav, daysAgo } from "../../shared";
import { TrackedLinkForm, CopyUrl, ActiveToggle } from "../../LeadForms";

export const dynamic = "force-dynamic";

export default async function TrackedLinkPage(props: { params: Promise<{ id: string }> }) {
  const id = Number((await props.params).id);
  if (!Number.isInteger(id)) notFound();
  const { access } = await marketingAccess();
  const today = todayISO();
  const since = daysAgo(today, 29);
  const origin = await appOrigin();
  const data = await withOrg(async () => {
    const [link] = await db.select().from(trackedLinks).where(and(eq(trackedLinks.orgId, access.orgId), eq(trackedLinks.id, id)));
    if (!link) return null;
    const [clicks, recentClicks, signups, brought, opts] = await Promise.all([
      db.select({ at: trackedLinkClicks.at }).from(trackedLinkClicks).where(and(eq(trackedLinkClicks.orgId, access.orgId), eq(trackedLinkClicks.linkId, id))),
      db.select({ at: trackedLinkClicks.at, device: trackedLinkClicks.device, referrer: trackedLinkClicks.referrer }).from(trackedLinkClicks)
        .where(and(eq(trackedLinkClicks.orgId, access.orgId), eq(trackedLinkClicks.linkId, id), gte(trackedLinkClicks.at, since))),
      db.select({ id: leadFormSubmissions.id }).from(leadFormSubmissions).where(and(eq(leadFormSubmissions.orgId, access.orgId), eq(leadFormSubmissions.linkId, id))),
      db.select({ id: contacts.id, name: contacts.displayName, createdAt: contacts.createdAt }).from(contacts)
        .where(and(eq(contacts.orgId, access.orgId), eq(contacts.firstLinkId, id))).orderBy(desc(contacts.id)).limit(20),
      loadSocialOptions(access.orgId),
    ]);
    return { link, clicks, recentClicks, signups, brought, opts };
  });
  if (!data) notFound();
  const { link, clicks, recentClicks, signups, brought, opts } = data;
  const short = `${origin}/l/${link.code}`;
  const [svg, png] = await Promise.all([
    QRCode.toString(short, { type: "svg", margin: 1, errorCorrectionLevel: "M" }),
    QRCode.toDataURL(short, { width: 1024, margin: 2, errorCorrectionLevel: "M" }),
  ]);

  const days: string[] = [];
  for (let i = 29; i >= 0; i--) days.push(daysAgo(today, i));
  const perDay = new Map<string, number>();
  for (const c of recentClicks) perDay.set(c.at.slice(0, 10), (perDay.get(c.at.slice(0, 10)) ?? 0) + 1);
  const max = Math.max(1, ...perDay.values());
  const mobile = recentClicks.filter((c) => c.device === "mobile").length;
  const refs = new Map<string, number>();
  for (const c of recentClicks) refs.set(c.referrer ?? "Direct or app", (refs.get(c.referrer ?? "Direct or app") ?? 0) + 1);
  const topRefs = [...refs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const rate = clicks.length ? (signups.length / clicks.length) * 100 : null;
  const fileName = `qr-${link.code}.png`;

  return (
    <>
      <PageHeader title={link.label} subtitle={`${link.source ?? "No source"} · ${mediumLabel(link.medium)}${link.active ? "" : " · turned off"}`} />
      <LeadsNav active="/marketing/leads/links" />
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-5 items-start">
        <div className="space-y-5">
          <div className="card p-4 flex flex-wrap items-center gap-3 text-[13px]">
            <a href={short} target="_blank" rel="noopener noreferrer" className="font-semibold underline">{short.replace(/^https?:\/\//, "")}</a>
            <CopyUrl url={short} />
            <span className="text-[var(--color-ink-400)]">→</span>
            <span className="break-all text-[var(--color-ink-600)]">{isInternal(link.destination) ? `${origin}${link.destination}` : link.destination}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Tile label="Clicks, 30 days" value={recentClicks.length.toLocaleString("en-KE")} />
            <Tile label="All-time clicks" value={clicks.length.toLocaleString("en-KE")} />
            <Tile label="Form sign-ups" value={signups.length.toLocaleString("en-KE")} />
            <Tile label="Sign-ups per click" value={rate === null ? "—" : `${rate.toFixed(1)}%`} />
          </div>
          <div className="card p-5">
            <div className="text-[13px] font-semibold mb-3">Clicks per day, last 30 days</div>
            <div className="flex items-end gap-[3px] h-[90px]" role="img" aria-label={`Clicks per day. Most in one day: ${max}`}>
              {days.map((d) => (
                <div key={d} className="flex-1 rounded-t bg-[var(--color-accent-500)]" style={{ height: `${((perDay.get(d) ?? 0) / max) * 100}%`, minHeight: perDay.get(d) ? 3 : 1, opacity: perDay.get(d) ? 1 : 0.2 }} title={`${d}: ${perDay.get(d) ?? 0}`} />
              ))}
            </div>
            <div className="flex justify-between text-[11px] text-[var(--color-ink-400)] mt-1"><span>{days[0]}</span><span>{today}</span></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mt-5 text-[12.5px]">
              <div>
                <div className="font-medium mb-1">Device</div>
                {recentClicks.length ? <p className="text-[var(--color-ink-600)]">{Math.round((mobile / recentClicks.length) * 100)}% phone, {100 - Math.round((mobile / recentClicks.length) * 100)}% computer</p> : <p className="text-[var(--color-ink-400)]">No clicks yet</p>}
              </div>
              <div>
                <div className="font-medium mb-1">Came from</div>
                {topRefs.length ? topRefs.map(([r, n]) => <div key={r} className="flex justify-between text-[var(--color-ink-600)]"><span>{r}</span><span className="tnum">{n}</span></div>) : <p className="text-[var(--color-ink-400)]">No clicks yet</p>}
              </div>
            </div>
          </div>
          {brought.length > 0 && (
            <div className="card">
              <div className="px-4 py-3 text-[13px] font-semibold">Contacts this link brought in</div>
              <ul className="divide-y divide-[var(--color-ink-100)] text-[13px]">
                {brought.map((c) => <li key={c.id} className="px-4 py-2.5 flex justify-between"><Link href={`/contacts/${c.id}`} className="hover:underline">{c.name}</Link><span className="text-[11.5px] text-[var(--color-ink-400)]">{c.createdAt.slice(0, 10)}</span></li>)}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap gap-3 items-center">
            <TrackedLinkForm campaigns={opts.campaigns.map((c) => ({ id: c.id, name: c.name }))} defaultDestination={link.destination} initial={link} />
            <ActiveToggle id={link.id} active={link.active} kind="link" />
          </div>
        </div>
        <div className="card p-5 text-center">
          <div className="mx-auto w-[220px] [&_svg]:w-full [&_svg]:h-auto" dangerouslySetInnerHTML={{ __html: svg }} />
          <div className="mt-2 text-[12px] font-medium tracking-wide">{short.replace(/^https?:\/\//, "")}</div>
          <a href={png} download={fileName} className="inline-block mt-4 rounded-lg bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] text-white text-[13px] font-medium px-4 py-2">Download PNG</a>
          <a href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} download={`qr-${link.code}.svg`} className="block mt-2 text-[12px] text-[var(--color-ink-500)] hover:underline">Download SVG (for print)</a>
          <p className="text-[11.5px] text-[var(--color-ink-400)] mt-3 text-left">Print the short address under the code too, for people who'd rather type it. Test-scan it once before printing.</p>
        </div>
      </div>
    </>
  );
}
