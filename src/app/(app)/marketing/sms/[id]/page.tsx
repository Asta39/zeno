import Link from "next/link";
import { notFound } from "next/navigation";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, campaigns, campaignRecipients, contacts, documents, marketingCampaigns, promoCodes } from "@/db";
import { and, eq, gte, inArray, lte, notInArray, sql } from "drizzle-orm";
import { SEGMENTS } from "@/lib/marketing-data";
import { emailResults, addDays, RESULT_WINDOW_DAYS } from "@/lib/email-marketing";
import { getOrgSmsConfig } from "@/lib/sms";
import type { SmsAudienceType } from "@/lib/sms-audience";
import { todayISO } from "@/lib/money";
import { Tile, fmtMoney } from "../../shared";
import { loadEmailOptions } from "../../email/load";
import { smsAccess, smsAudienceLabel, SmsStatusPill, SmsSetupBanner } from "../shared";
import { SmsCampaignLive } from "../SmsEditor";
import type { SmsCounts } from "../SendProgress";

export const dynamic = "force-dynamic";

/** Problems first in the recipient list. */
const STATUS_ORDER = sql`case ${campaignRecipients.status} when 'failed' then 0 when 'unknown' then 1 when 'sending' then 2 when 'pending' then 3 else 4 end`;
const RECIPIENT_LIMIT = 500;
const STATUS_LABEL: Record<string, string> = { sent: "Sent", failed: "Failed", unknown: "Unknown", pending: "Waiting", sending: "Sending" };

export default async function SmsDetailPage(props: { params: Promise<{ id: string }> }) {
  const id = Number((await props.params).id);
  if (!Number.isInteger(id)) notFound();
  const { access, money } = await smsAccess();
  const orgId = access.orgId;
  const data = await withOrg(async () => {
    const [c] = await db.select().from(campaigns).where(and(eq(campaigns.orgId, orgId), eq(campaigns.id, id)));
    if (!c) return null;
    const [opts, cfg, statusRows, promo, mc] = await Promise.all([
      loadEmailOptions(orgId),
      getOrgSmsConfig(orgId),
      db.select({ status: campaignRecipients.status, n: sql<number>`count(*)::int` }).from(campaignRecipients)
        .where(eq(campaignRecipients.campaignId, id)).groupBy(campaignRecipients.status),
      c.promoCodeId ? db.select({ code: promoCodes.code }).from(promoCodes).where(and(eq(promoCodes.orgId, orgId), eq(promoCodes.id, c.promoCodeId))).then((r) => r[0] ?? null) : null,
      c.marketingCampaignId ? db.select({ name: marketingCampaigns.name }).from(marketingCampaigns).where(and(eq(marketingCampaigns.orgId, orgId), eq(marketingCampaigns.id, c.marketingCampaignId))).then((r) => r[0] ?? null) : null,
    ]);
    const counts: SmsCounts = { sent: 0, failed: 0, unknown: 0, pending: 0, sending: 0 };
    for (const r of statusRows) if (r.status in counts) counts[r.status as keyof SmsCounts] = Number(r.n);
    const base = { c, opts, canSend: !!cfg, counts, promoCode: promo?.code ?? null, campaignName: mc?.name ?? null };
    if (c.status === "draft" || c.status === "sending") return { ...base, recipients: [], results: null };

    const recipients = await db.select({
      contactId: campaignRecipients.contactId, name: sql<string | null>`coalesce(${campaignRecipients.contactName}, ${contacts.displayName})`,
      phone: campaignRecipients.phone, status: campaignRecipients.status, error: campaignRecipients.error,
    })
      .from(campaignRecipients)
      .leftJoin(contacts, and(eq(contacts.id, campaignRecipients.contactId), eq(contacts.orgId, orgId)))
      .where(eq(campaignRecipients.campaignId, id))
      .orderBy(STATUS_ORDER, campaignRecipients.id)
      .limit(RECIPIENT_LIMIT);
    if (c.status !== "sent" || !c.sentAt) return { ...base, recipients, results: null };

    // The window starts at the first text, not when sending finished (a send
    // resumed the next day would miss day-one buyers and opt-outs).
    // Old campaigns without recipient times fall back to sent_at.
    const [first] = await db.select({ at: sql<string | null>`min(${campaignRecipients.sentAt})` })
      .from(campaignRecipients).where(eq(campaignRecipients.campaignId, id));
    const anchor = first?.at ?? c.sentAt;
    // Results read every texted person, not just the rows listed above.
    const sends = await db.select({ contactId: campaignRecipients.contactId, status: campaignRecipients.status })
      .from(campaignRecipients).where(and(eq(campaignRecipients.campaignId, id), eq(campaignRecipients.status, "sent")));
    const ids = [...new Set(sends.map((s) => s.contactId))];
    const from = anchor.slice(0, 10);
    const [invoices, optOuts] = ids.length ? await Promise.all([
      db.select({ contactId: documents.contactId, date: documents.date, netCents: documents.subtotalCents, promoCodeId: documents.promoCodeId }).from(documents)
        .where(and(eq(documents.orgId, orgId), eq(documents.type, "invoice"), eq(documents.isTemplate, false), notInArray(documents.status, ["draft", "void"]),
          inArray(documents.contactId, ids), gte(documents.date, from), lte(documents.date, addDays(from, RESULT_WINDOW_DAYS)))),
      db.select({ contactId: contacts.id, at: contacts.marketingConsentAt }).from(contacts)
        .where(and(eq(contacts.orgId, orgId), inArray(contacts.id, ids), eq(contacts.marketingConsent, "opted_out"))),
    ]) : [[], []];
    const results = emailResults({ sentAt: anchor, sends: sends.map((s) => ({ ...s, variant: null })), invoices, optOuts, promoCodeId: c.promoCodeId });
    return { ...base, recipients, results };
  });
  if (!data) notFound();
  const { c, opts, counts } = data;
  const audience = smsAudienceLabel(c, opts.groups, SEGMENTS);

  if (c.status === "draft" || c.status === "sending") {
    // One return for both, so the live view keeps its place (and its send
    // loop) when the page re-renders from draft to sending mid-start.
    const audienceKey = c.audienceKey ?? (c.audienceType === "group" && c.groupId ? String(c.groupId) : null);
    return (
      <>
        <PageHeader title={c.name} subtitle={c.status === "draft" ? "Draft" : `Sending · ${audience}`} />
        {c.status === "draft" && !data.canSend && <SmsSetupBanner canSettings={access.perms.has("settings")} />}
        <SmsCampaignLive
          status={c.status}
          total={c.recipientCount}
          counts={counts}
          editor={{
            id: c.id,
            initial: { name: c.name, message: c.message, audienceType: c.audienceType as SmsAudienceType, audienceKey, marketingCampaignId: c.marketingCampaignId, promoCodeId: c.promoCodeId },
            groups: opts.groups,
            segments: SEGMENTS,
            campaigns: opts.campaigns.filter((x) => x.status !== "done" || x.id === c.marketingCampaignId),
            // A draft's promo code may since have been switched off; keep it pickable.
            promos: c.promoCodeId && data.promoCode && !opts.promos.some((p) => p.id === c.promoCodeId) ? [...opts.promos, { id: c.promoCodeId, code: data.promoCode }] : opts.promos,
            businessName: access.orgRow.name,
            canSend: data.canSend,
            showPrice: money,
          }}
        />
      </>
    );
  }

  const r = data.results;
  const windowOpen = r ? r.to >= todayISO() : false;
  const pct = (x: number, d: number) => (d ? `${((x / d) * 100).toFixed(1)}%` : "—");
  const texted = counts.sent || c.successCount;

  return (
    <>
      <PageHeader title={c.name} subtitle={`${c.status === "failed" ? "Failed" : "Sent"} ${c.sentAt?.slice(0, 10) ?? ""} · ${audience}`} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
        <Tile label="Sent" value={texted.toLocaleString("en-KE")}
          sub={<span className="text-[12px]">
            {counts.failed > 0 || c.failureCount > 0 ? <span className="text-[var(--color-bad)]">{(counts.failed || c.failureCount).toLocaleString("en-KE")} failed</span> : "None failed"}
            {counts.unknown > 0 && <span className="text-[var(--color-warn)]"> · {counts.unknown} unknown</span>}
            {c.optedOutCount > 0 && <span className="text-[var(--color-ink-500)]"> · {c.optedOutCount} opted out, skipped</span>}
          </span>} />
        {r && (
          <>
            <Tile label={`Bought within ${RESULT_WINDOW_DAYS} days`} value={r.total.buyers.toLocaleString("en-KE")} sub={<span className="text-[12px] text-[var(--color-ink-500)]">{pct(r.total.buyers, r.total.sent)} of people texted</span>} />
            {money && <Tile label="Their sales in that time" value={fmtMoney(r.total.revenueCents)} sub={<span className="text-[12px] text-[var(--color-ink-500)]">before VAT</span>} />}
            {c.promoCodeId ? <Tile label={data.promoCode ? `Promo code ${data.promoCode} used` : "Promo code used"} value={r.total.redemptions.toLocaleString("en-KE")} /> : null}
            <Tile label="Opted out" value={r.total.unsubscribes.toLocaleString("en-KE")} tone={r.total.sent && r.total.unsubscribes / r.total.sent > 0.01 ? "warn" : undefined} sub={<span className="text-[12px] text-[var(--color-ink-500)]">{pct(r.total.unsubscribes, r.total.sent)} after this text</span>} />
          </>
        )}
      </div>
      {r && (
        <p className="text-[11.5px] text-[var(--color-ink-400)] mb-5">
          Counts invoices from {r.from} to {r.to}{windowOpen ? " (still counting)" : ""}. Someone buying after a text doesn&apos;t prove the text made them buy.
        </p>
      )}
      {!r && <div className="mb-5" />}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] gap-5 items-start">
        <div className="card p-5 space-y-3 text-[12.5px]">
          <div className="max-w-[300px] rounded-2xl rounded-bl-md bg-[var(--color-ink-100)] px-3.5 py-2.5 text-[13.5px] leading-snug whitespace-pre-wrap break-words">{c.message}</div>
          <dl className="space-y-1 text-[var(--color-ink-600)]">
            <div><dt className="inline text-[var(--color-ink-400)]">To: </dt><dd className="inline">{audience}</dd></div>
            {data.promoCode && <div><dt className="inline text-[var(--color-ink-400)]">Promo code: </dt><dd className="inline">{data.promoCode}</dd></div>}
            {data.campaignName && <div><dt className="inline text-[var(--color-ink-400)]">Campaign: </dt><dd className="inline"><Link className="hover:underline" href={`/marketing/campaigns/${c.marketingCampaignId}`}>{data.campaignName}</Link></dd></div>}
            {money && c.pricePerSmsCents != null && <div><dt className="inline text-[var(--color-ink-400)]">Price per SMS: </dt><dd className="inline">KSh {(c.pricePerSmsCents / 100).toFixed(2)}</dd></div>}
          </dl>
        </div>
        <div className="card overflow-x-auto">
          <div className="px-4 py-3 text-[13px] font-semibold">
            Recipients <SmsStatusPill status={c.status} />
          </div>
          {counts.unknown > 0 && <p className="px-4 -mt-1 pb-2 text-[12px] text-[var(--color-ink-500)]">Unknown: the SMS provider didn&apos;t answer, so these may have been delivered. They weren&apos;t retried, so nobody got the text twice.</p>}
          {data.recipients.length === 0 ? (
            <p className="px-4 pb-4 text-[12.5px] text-[var(--color-ink-500)]">No recipient rows recorded for this campaign.</p>
          ) : (
            <table className="w-full min-w-[560px] text-[12.5px]">
              <thead>
                <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                  <th className="text-left font-semibold px-4 py-2">Name</th>
                  <th className="text-left font-semibold px-4 py-2">Phone</th>
                  <th className="text-left font-semibold px-4 py-2">Status</th>
                  <th className="text-left font-semibold px-4 py-2">Why</th>
                </tr>
              </thead>
              <tbody>
                {data.recipients.map((x) => (
                  <tr key={x.contactId} className="hairline-t">
                    <td className="px-4 py-2"><Link href={`/contacts/${x.contactId}`} className="hover:underline">{x.name || "Removed contact"}</Link></td>
                    <td className="px-4 py-2 tnum">{x.phone}</td>
                    <td className={`px-4 py-2 ${x.status === "failed" ? "text-[var(--color-bad)]" : x.status === "unknown" ? "text-[var(--color-warn)]" : ""}`}>{STATUS_LABEL[x.status] ?? x.status}</td>
                    <td className="px-4 py-2 text-[var(--color-ink-500)]">{x.error ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {data.recipients.length === RECIPIENT_LIMIT && <p className="px-4 py-3 text-[11.5px] text-[var(--color-ink-400)]">Showing the first {RECIPIENT_LIMIT}, problems first.</p>}
        </div>
      </div>
    </>
  );
}
