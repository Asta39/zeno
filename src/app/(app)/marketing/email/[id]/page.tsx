import { notFound } from "next/navigation";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, emailCampaigns, marketingSends, documents, contacts } from "@/db";
import { and, eq, gte, inArray, lte, notInArray } from "drizzle-orm";
import { SEGMENTS } from "@/lib/marketing-data";
import { emailResults, abVerdict, addDays, RESULT_WINDOW_DAYS, textToHtml } from "@/lib/email-marketing";
import { todayISO } from "@/lib/money";
import { marketingAccess, Tile, fmtMoney } from "../../shared";
import { EmailNav, DomainBanner, audienceLabel } from "../shared";
import { EmailEditor } from "../EmailForms";
import { loadEmailOptions } from "../load";

export const dynamic = "force-dynamic";

export default async function EmailDetailPage(props: { params: Promise<{ id: string }> }) {
  const id = Number((await props.params).id);
  if (!Number.isInteger(id)) notFound();
  const { access, money } = await marketingAccess();
  const data = await withOrg(async () => {
    const [c] = await db.select().from(emailCampaigns).where(and(eq(emailCampaigns.orgId, access.orgId), eq(emailCampaigns.id, id)));
    if (!c) return null;
    const opts = await loadEmailOptions(access.orgId);
    if (c.status !== "sent" || !c.sentAt) return { c, opts, results: null };
    const sends = await db.select({ contactId: marketingSends.contactId, variant: marketingSends.variant, status: marketingSends.status, to: marketingSends.toAddress, error: marketingSends.error })
      .from(marketingSends).where(and(eq(marketingSends.orgId, access.orgId), eq(marketingSends.emailCampaignId, id)));
    const ids = [...new Set(sends.map((s) => s.contactId))];
    const from = c.sentAt.slice(0, 10);
    const [invoices, optOuts] = ids.length ? await Promise.all([
      db.select({ contactId: documents.contactId, date: documents.date, netCents: documents.subtotalCents, promoCodeId: documents.promoCodeId }).from(documents)
        .where(and(eq(documents.orgId, access.orgId), eq(documents.type, "invoice"), eq(documents.isTemplate, false), notInArray(documents.status, ["draft", "void"]),
          inArray(documents.contactId, ids), gte(documents.date, from), lte(documents.date, addDays(from, RESULT_WINDOW_DAYS)))),
      db.select({ contactId: contacts.id, at: contacts.marketingConsentAt }).from(contacts)
        .where(and(eq(contacts.orgId, access.orgId), inArray(contacts.id, ids), eq(contacts.marketingConsent, "opted_out"))),
    ]) : [[], []];
    return { c, opts, sends, results: emailResults({ sentAt: c.sentAt, sends, invoices, optOuts, promoCodeId: c.promoCodeId }) };
  });
  if (!data) notFound();
  const { c, opts } = data;
  const o = access.orgRow;

  if (c.status === "draft") {
    return (
      <>
        <PageHeader title={c.name} subtitle="Draft" />
        <EmailNav active="/marketing/email" />
        <DomainBanner status={o.emailDomainStatus} domain={o.emailDomain} />
        <EmailEditor
          initial={{ id: c.id, name: c.name, subject: c.subject, subjectB: c.subjectB, body: c.body, audienceType: c.audienceType as "all" | "group" | "segment", audienceKey: c.audienceKey, marketingCampaignId: c.marketingCampaignId, promoCodeId: c.promoCodeId }}
          groups={opts.groups}
          segments={SEGMENTS}
          campaigns={opts.campaigns.filter((x) => x.status !== "done" || x.id === c.marketingCampaignId)}
          promos={opts.promos}
          businessName={o.name}
          canSend={o.emailDomainStatus === "verified"}
        />
      </>
    );
  }

  const r = data.results;
  const today = todayISO();
  const windowOpen = r ? r.to >= today : false;
  const verdict = r && c.subjectB ? abVerdict(r.A, r.B) : null;
  const failed = "sends" in data && data.sends ? data.sends.filter((s) => s.status === "failed") : [];
  const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : "—");

  return (
    <>
      <PageHeader title={c.name} subtitle={`${c.status === "sending" ? "Sending" : `Sent ${c.sentAt?.slice(0, 10)}`} · ${audienceLabel(c.audienceType, c.audienceKey, opts.groups, SEGMENTS)}`} />
      <EmailNav active="/marketing/email" />
      {c.status === "sending" && <div className="card p-4 mb-5 text-[13px]">This email is still being sent. Refresh in a minute.</div>}
      {r && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
            <Tile label="Delivered to the mail service" value={r.total.sent.toLocaleString("en-KE")} sub={c.failedCount ? <span className="text-[12px] text-[var(--color-bad)]">{c.failedCount} failed</span> : undefined} />
            <Tile label={`Bought within ${RESULT_WINDOW_DAYS} days`} value={r.total.buyers.toLocaleString("en-KE")} sub={<span className="text-[12px] text-[var(--color-ink-500)]">{pct(r.total.buyers, r.total.sent)} of people emailed</span>} />
            {money && <Tile label="Their sales in that time" value={fmtMoney(r.total.revenueCents)} sub={<span className="text-[12px] text-[var(--color-ink-500)]">before VAT</span>} />}
            {c.promoCodeId ? <Tile label="Promo code used" value={r.total.redemptions.toLocaleString("en-KE")} /> : null}
            <Tile label="Unsubscribed" value={r.total.unsubscribes.toLocaleString("en-KE")} tone={r.total.sent && r.total.unsubscribes / r.total.sent > 0.01 ? "warn" : undefined} sub={<span className="text-[12px] text-[var(--color-ink-500)]">{pct(r.total.unsubscribes, r.total.sent)}</span>} />
          </div>
          <p className="text-[11.5px] text-[var(--color-ink-400)] mb-5">
            Counts invoices from {r.from} to {r.to}{windowOpen ? " (still counting)" : ""}. Someone buying after an email doesn't prove the email made them buy. Opens aren't shown: Apple Mail hides them, so they mislead.
          </p>
          {c.subjectB && verdict && (
            <div className="card overflow-x-auto mb-5">
              <div className="px-4 pt-4 text-[13px] font-semibold">Subject line test</div>
              <p className={`px-4 pt-1 text-[12.5px] ${verdict.winner ? "text-[var(--color-good)] font-medium" : "text-[var(--color-ink-500)]"}`}>{verdict.note}{windowOpen && !verdict.winner ? " Results can still change until the 14 days are up." : ""}</p>
              <table className="w-full min-w-[620px] text-[13px] mt-2">
                <thead>
                  <tr className="text-[11.5px] text-[var(--color-ink-500)]">
                    <th className="text-left font-semibold px-4 py-2">Subject</th>
                    <th className="text-right font-semibold px-4 py-2">Sent</th>
                    <th className="text-right font-semibold px-4 py-2">Bought</th>
                    <th className="text-right font-semibold px-4 py-2">Rate</th>
                    {money && <th className="text-right font-semibold px-4 py-2">Sales</th>}
                    <th className="text-right font-semibold px-4 py-2">Unsubscribed</th>
                  </tr>
                </thead>
                <tbody>
                  {(["A", "B"] as const).map((v) => (
                    <tr key={v} className="hairline-t">
                      <td className="px-4 py-2.5"><b className="mr-1.5">{v}</b>{v === "A" ? c.subject : c.subjectB}{verdict.winner === v && <span className="ml-2 text-[11px] text-[var(--color-good)]">winner</span>}</td>
                      <td className="px-4 py-2.5 text-right tnum">{r[v].sent}</td>
                      <td className="px-4 py-2.5 text-right tnum">{r[v].buyers}</td>
                      <td className="px-4 py-2.5 text-right tnum">{pct(r[v].buyers, r[v].sent)}</td>
                      {money && <td className="px-4 py-2.5 text-right tnum">{fmtMoney(r[v].revenueCents)}</td>}
                      <td className="px-4 py-2.5 text-right tnum">{r[v].unsubscribes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <div className="card overflow-hidden">
          <div className="px-4 py-3 text-[12px] text-[var(--color-ink-500)] border-b border-[var(--color-ink-100)]">Subject: <b className="text-[var(--color-ink-800)]">{c.subject}</b></div>
          <div className="p-5 text-[14px] leading-relaxed" dangerouslySetInnerHTML={{ __html: textToHtml(c.body) }} />
        </div>
        {failed.length > 0 && (
          <div className="card">
            <div className="px-4 py-3 text-[13px] font-semibold">Didn't send ({failed.length})</div>
            <ul className="divide-y divide-[var(--color-ink-100)] text-[12.5px] max-h-[360px] overflow-auto">
              {failed.slice(0, 100).map((f, i) => <li key={i} className="px-4 py-2"><span className="font-medium">{f.to}</span><div className="text-[var(--color-ink-500)]">{f.error}</div></li>)}
            </ul>
          </div>
        )}
      </div>
    </>
  );
}
