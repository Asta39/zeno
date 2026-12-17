import Link from "next/link";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, campaigns, campaignRecipients, customerGroups, documents } from "@/db";
import { and, desc, eq, notInArray, sql } from "drizzle-orm";
import { SEGMENTS } from "@/lib/marketing-data";
import { addDays, RESULT_WINDOW_DAYS } from "@/lib/email-marketing";
import { getOrgSmsConfig } from "@/lib/sms";
import { todayISO } from "@/lib/money";
import { fmtMoney } from "../shared";
import { primaryBtn } from "../social/styles";
import { smsAccess, smsAudienceLabel, SmsStatusPill, SmsSetupBanner } from "./shared";

export const dynamic = "force-dynamic";

export default async function SmsPage() {
  const { access, money } = await smsAccess();
  const orgId = access.orgId;
  const { rows, groups, results, anchors, canSend } = await withOrg(async () => {
    // Results start at each campaign's first text (its earliest recipient
    // time), not when sending finished; old campaigns fall back to sent_at.
    const firsts = db.select({ campaignId: campaignRecipients.campaignId, first: sql<string | null>`min(${campaignRecipients.sentAt})`.as("first") })
      .from(campaignRecipients)
      .innerJoin(campaigns, eq(campaigns.id, campaignRecipients.campaignId))
      .where(and(eq(campaigns.orgId, orgId), eq(campaigns.status, "sent")))
      .groupBy(campaignRecipients.campaignId)
      .as("firsts");
    const anchor = sql`coalesce(${firsts.first}, ${campaigns.sentAt})`;
    const [rows, groups, results, anchors, cfg] = await Promise.all([
      db.select().from(campaigns).where(eq(campaigns.orgId, orgId)).orderBy(desc(campaigns.id)),
      db.select({ id: customerGroups.id, name: customerGroups.name }).from(customerGroups).where(eq(customerGroups.orgId, orgId)),
      // Who bought within the results window after each sent campaign, the
      // same rule as the campaign page (emailResults): issued invoices dated
      // from the send day to RESULT_WINDOW_DAYS later, by people texted.
      db.select({
        campaignId: campaignRecipients.campaignId,
        buyers: sql<number>`count(distinct ${documents.contactId})::int`,
        revenue: sql<string>`coalesce(sum(${documents.subtotalCents}), 0)`,
      })
        .from(campaignRecipients)
        .innerJoin(campaigns, eq(campaigns.id, campaignRecipients.campaignId))
        .leftJoin(firsts, eq(firsts.campaignId, campaigns.id))
        .innerJoin(documents, and(
          eq(documents.orgId, campaigns.orgId),
          eq(documents.contactId, campaignRecipients.contactId),
          eq(documents.type, "invoice"),
          eq(documents.isTemplate, false),
          notInArray(documents.status, ["draft", "void"]),
          sql`${documents.date} >= left(${anchor}, 10)`,
          sql`${documents.date} <= to_char(left(${anchor}, 10)::date + ${RESULT_WINDOW_DAYS}::int, 'YYYY-MM-DD')`,
        ))
        .where(and(eq(campaigns.orgId, orgId), eq(campaigns.status, "sent"), eq(campaignRecipients.status, "sent")))
        .groupBy(campaignRecipients.campaignId),
      db.select({ campaignId: firsts.campaignId, first: firsts.first }).from(firsts),
      getOrgSmsConfig(orgId),
    ]);
    return {
      rows, groups, canSend: !!cfg,
      results: new Map(results.map((r) => [r.campaignId, { buyers: Number(r.buyers), revenueCents: Number(r.revenue) }])),
      anchors: new Map(anchors.map((a) => [a.campaignId, a.first])),
    };
  });
  const today = todayISO();

  return (
    <>
      <PageHeader
        title="SMS"
        subtitle="Text offers and news to customers. Everyone who hasn't opted out can get them, and each text carries a short opt-out link."
        action={<Link href="/marketing/sms/new" className={primaryBtn}>New SMS</Link>}
      />
      {!canSend && <SmsSetupBanner canSettings={access.perms.has("settings")} />}
      {rows.length === 0 ? (
        <div className="card p-8 text-center">
          <div className="text-[15px] font-semibold">No SMS campaigns yet</div>
          <p className="text-[13px] text-[var(--color-ink-500)] mt-1 max-w-md mx-auto">Text one offer to a segment like Win-back or to people with an open quote, see what it costs before you send, and see who bought within {RESULT_WINDOW_DAYS} days.</p>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[820px] text-[13px]">
            <thead>
              <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                <th className="text-left font-semibold px-4 py-3">SMS</th>
                <th className="text-left font-semibold px-4 py-3">Audience</th>
                <th className="text-left font-semibold px-4 py-3">Status</th>
                <th className="text-right font-semibold px-4 py-3">Sent</th>
                <th className="text-right font-semibold px-4 py-3">Failed</th>
                <th className="text-right font-semibold px-4 py-3">Skipped</th>
                <th className="text-right font-semibold px-4 py-3">Bought</th>
                {money && <th className="text-right font-semibold px-4 py-3">Their sales</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const res = r.status === "sent" && r.sentAt ? results.get(r.id) ?? { buyers: 0, revenueCents: 0 } : null;
                const from = anchors.get(r.id) ?? r.sentAt;
                const soFar = from ? addDays(from.slice(0, 10), RESULT_WINDOW_DAYS) >= today : false;
                const draft = r.status === "draft";
                return (
                  <tr key={r.id} className="hairline-t">
                    <td className="px-4 py-3">
                      <Link href={`/marketing/sms/${r.id}`} className="font-medium hover:underline">{r.name}</Link>
                      <div className="text-[11.5px] text-[var(--color-ink-400)] truncate max-w-[320px]">{r.message}</div>
                    </td>
                    <td className="px-4 py-3 text-[var(--color-ink-600)]">{smsAudienceLabel(r, groups, SEGMENTS)}</td>
                    <td className="px-4 py-3">
                      <SmsStatusPill status={r.status} />
                      {r.sentAt && !draft && r.status !== "sending" && <div className="text-[11.5px] text-[var(--color-ink-400)] mt-0.5">{r.sentAt.slice(0, 10)}</div>}
                    </td>
                    <td className="px-4 py-3 text-right tnum">{draft ? "—" : r.status === "sending" ? `${r.successCount.toLocaleString("en-KE")} of ${r.recipientCount.toLocaleString("en-KE")}` : r.successCount.toLocaleString("en-KE")}</td>
                    <td className={`px-4 py-3 text-right tnum ${r.failureCount ? "text-[var(--color-bad)]" : ""}`}>{draft ? "—" : r.failureCount.toLocaleString("en-KE")}</td>
                    <td className="px-4 py-3 text-right tnum" title="Opted out, so not texted">{draft ? "—" : r.optedOutCount.toLocaleString("en-KE")}</td>
                    <td className="px-4 py-3 text-right tnum">
                      {res ? <>{res.buyers.toLocaleString("en-KE")}{soFar && <span className="block text-[11px] text-[var(--color-ink-400)]">so far</span>}</> : "—"}
                    </td>
                    {money && <td className="px-4 py-3 text-right tnum">{res ? fmtMoney(res.revenueCents) : "—"}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
