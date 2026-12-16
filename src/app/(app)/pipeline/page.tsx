import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePerm } from "@/lib/guard";
import { getAccess } from "@/lib/access";
import { fmtKESCompact } from "@/lib/money";
import { nairobiDateISO } from "@/lib/timezone";
import { convertQuoteToInvoice, moveDealStage } from "@/lib/actions";
import { loadBoard, NO_SOURCE, type BoardData } from "@/lib/deals-data";
import { needsNudge, type Tag } from "@/lib/deals-board";
import { PageHeader } from "@/components/ui";
import { Tile } from "../marketing/shared";
import { quoteFollowUpDefaultsMany } from "@/lib/deal-actions";
import { BoardFilters } from "./BoardFilters";
import { FollowUpButton } from "./FollowUpButton";

export const dynamic = "force-dynamic";

/** Stages of the deals typed in by hand before the board was built from quotes. */
const STAGES = [
  { key: "lead", label: "Lead" },
  { key: "qualified", label: "Qualified" },
  { key: "proposal", label: "Quote sent" },
  { key: "negotiation", label: "Negotiation" },
  { key: "won", label: "Won" },
  { key: "lost", label: "Lost" },
] as const;

const TAG_LABEL: Record<Exclude<Tag, null>, string> = {
  invoice_drafted: "Invoice drafted",
  invoice_voided: "Invoice voided",
  expired: "Expired",
  draft_quote: "Draft quote",
};

type Quote = BoardData["quotes"][number];

const day = (d: string) => d.slice(0, 10);
const ageDays = (from: string, to: string) =>
  Math.round((Date.parse(`${day(to)}T00:00:00Z`) - Date.parse(`${day(from)}T00:00:00Z`)) / 86_400_000);
const ago = (d: string, today: string) => {
  const n = ageDays(d, today);
  return n <= 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`;
};
const shortDate = (d: string) =>
  new Date(`${day(d)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Compact KES for the headline tiles, with a plain "KSh 0" for nothing. */
const tileKES = (cents: number) => (cents === 0 ? "KSh 0" : fmtKESCompact(cents));

const num = (s: string | string[] | undefined) => {
  const n = Number(typeof s === "string" ? s : "");
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

export default async function PipelinePage(props: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  await requirePerm("pipeline");
  const sp = await props.searchParams;
  // Deal values are sales estimates, but still money: a role that sees neither
  // the books nor marketing money (e.g. a marketer with that switched off)
  // works the board by count only.
  const access = await getAccess();
  const showAmounts = !access || access.perms.has("financials") || access.perms.has("marketing_financials");
  const canQuote = !access || access.perms.has("quotes");
  const canInvoice = !access || access.perms.has("invoices");

  const today = nairobiDateISO();
  const board = await loadBoard(
    {
      source: typeof sp.source === "string" && sp.source ? sp.source : undefined,
      campaignId: num(sp.campaign),
      ownerId: num(sp.owner),
    },
    today
  );
  const campaignName = new Map(board.options.campaigns.map((c) => [c.id, c.name]));
  const ownerName = new Map(board.options.owners.map((o) => [o.id, o.name]));

  async function convert(formData: FormData) {
    "use server";
    await requirePerm("invoices");
    const quoteId = Number(formData.get("quoteId"));
    let invoiceId: number;
    try {
      invoiceId = await convertQuoteToInvoice(quoteId);
    } catch {
      // Already converted (another tab) or failed: the quote page shows where it stands.
      redirect(`/sales/quotes/${quoteId}`);
    }
    redirect(`/sales/invoices/${invoiceId}`);
  }

  async function move(formData: FormData) {
    "use server";
    await requirePerm("pipeline");
    await moveDealStage(Number(formData.get("dealId")), String(formData.get("stage")));
    redirect("/pipeline");
  }

  const inColumn = (c: Quote["column"]) => board.quotes.filter((q) => q.column === c);
  // Quote sent: longest waiting first. Everything else: newest first.
  const sent = inColumn("sent").sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const byNewest = (a: Quote, b: Quote) => b.date.localeCompare(a.date) || b.id - a.id;
  // The prefilled follow-up, and why it can't go, for each quote with no reply.
  const nudgedIds = sent.filter((q) => needsNudge(q, today) !== null).map((q) => q.id);
  const followUpRes = nudgedIds.length ? await quoteFollowUpDefaultsMany(nudgedIds) : { byId: {} };
  const followUps = followUpRes.error === undefined ? followUpRes.byId : {};
  const accepted = inColumn("accepted").sort(byNewest);
  const won = inColumn("won").sort((a, b) => b.invoice!.date.localeCompare(a.invoice!.date) || b.id - a.id);
  const lost = inColumn("lost").sort(byNewest);
  const leads = [...board.leads].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const sum = (qs: Quote[], f: (q: Quote) => number) => qs.reduce((s, q) => s + f(q), 0);
  const h = board.headline;

  const sourceLabel = (s: string) => (s === NO_SOURCE ? "Not recorded" : s);
  const Attribution = ({ source, campaignId }: { source: string | null; campaignId: number | null }) => {
    const parts = [source, campaignId ? campaignName.get(campaignId) : null].filter(Boolean);
    if (!parts.length) return null;
    return (
      <span className="inline-block mt-1.5 rounded-full bg-[var(--color-accent-50)] text-[var(--color-accent-700)] px-2 py-px text-[10.5px]">
        {parts.join(" · ")}
      </span>
    );
  };
  const Amount = ({ cents }: { cents: number }) =>
    showAmounts ? <div className="text-[12.5px] font-semibold tnum mt-1">{fmtKESCompact(cents)}</div> : null;
  const action = "inline-block mt-2 text-[11.5px] font-semibold text-[var(--color-accent-600)] hover:underline";
  const card = "card px-3 py-2.5 text-[12.5px]";
  const meta = "text-[11px] text-[var(--color-ink-400)] mt-0.5";

  const columns: { key: string; label: string; note: string; figure: string; muted?: boolean; body: React.ReactNode; empty: string }[] = [
    {
      key: "leads",
      label: "New leads",
      note: "Customers added in the last 30 days. No quote yet.",
      figure: leads.length ? String(leads.length) : "",
      empty: "New customers from forms, links and manual adds show here.",
      body: leads.map((l) => {
        const draft = l.draft;
        return (
          <div key={l.contactId} className={card}>
            <Link href={`/contacts/${l.contactId}`} className="font-medium leading-tight hover:text-[var(--color-accent-600)]">{l.name}</Link>
            <div className={meta}>
              Added {ago(l.createdAt, today)} · {l.ownerId ? ownerName.get(l.ownerId) ?? "assigned" : "unassigned"}
            </div>
            <Attribution source={l.source} campaignId={l.campaignId} />
            {draft ? (
              <>
                <div className={meta}>{TAG_LABEL.draft_quote} {draft.number}</div>
                {canQuote && <Link href={`/sales/quotes/${draft.id}`} className={action}>Finish and send →</Link>}
              </>
            ) : (
              canQuote && <Link href={`/sales/quotes/new?contact=${l.contactId}`} className={action}>+ Create quote</Link>
            )}
          </div>
        );
      }),
    },
    {
      key: "sent",
      label: "Quote sent",
      note: "Open quotes",
      figure: sent.length ? (showAmounts ? fmtKESCompact(sum(sent, (q) => q.netCents)) : String(sent.length)) : "",
      empty: "Issued quotes waiting on the customer show here.",
      body: sent.map((q) => {
        const nudge = needsNudge(q, today);
        const f = followUps[q.id];
        return (
          <div key={q.id} className={card}>
            <Link href={`/sales/quotes/${q.id}`} className="font-medium leading-tight hover:text-[var(--color-accent-600)]">{q.contactName}</Link>
            <div className={meta}>
              {q.number} · sent {ago(q.date, today)}
              {q.validUntil && ` · valid till ${shortDate(q.validUntil)}`}
            </div>
            <Amount cents={q.netCents} />
            <Attribution {...q.attribution} />
            {nudge === null && q.lastFollowUpAt && <div className={meta}>Followed up {ago(q.lastFollowUpAt, today)}</div>}
            {nudge !== null && (
              <FollowUpButton
                quoteId={q.id}
                days={nudge}
                sinceFollowUp={!!q.lastFollowUpAt && q.lastFollowUpAt > day(q.date)}
                text={f?.text ?? ""}
                to={f?.to ?? null}
                reason={f ? f.reason : followUpRes.error ?? "Couldn't load the follow-up"}
              />
            )}
          </div>
        );
      }),
    },
    {
      key: "accepted",
      label: "Accepted",
      note: "Customer said yes. Not invoiced yet.",
      figure: accepted.length ? (showAmounts ? fmtKESCompact(sum(accepted, (q) => q.netCents)) : String(accepted.length)) : "",
      empty: "Quotes the customer accepted show here until they're invoiced.",
      body: accepted.map((q) => (
        <div key={q.id} className={card}>
          <Link href={`/sales/quotes/${q.id}`} className="font-medium leading-tight hover:text-[var(--color-accent-600)]">{q.contactName}</Link>
          <div className={meta}>
            {q.number} · {q.tag === "invoice_drafted" ? `${TAG_LABEL.invoice_drafted}${q.invoiceVisible ? ` ${q.invoice!.number}` : ""}` : q.decidedAt ? `accepted ${ago(q.decidedAt, today)}` : `quoted ${ago(q.date, today)}`}
          </div>
          <Amount cents={q.netCents} />
          <Attribution {...q.attribution} />
          {q.tag === "invoice_drafted" ? (
            canInvoice && q.invoiceVisible && <Link href={`/sales/invoices/${q.invoice!.id}`} className={action}>Issue invoice →</Link>
          ) : (
            canInvoice && (
              <form action={convert}>
                <input type="hidden" name="quoteId" value={q.id} />
                <button className={action}>Convert to invoice →</button>
              </form>
            )
          )}
        </div>
      )),
    },
    {
      key: "won",
      label: "Won",
      note: "Invoiced this month.",
      figure: won.length ? (showAmounts ? fmtKESCompact(sum(won, (q) => q.invoice!.netCents)) : String(won.length)) : "",
      empty: "Quotes turned into issued invoices this month show here.",
      body: won.map((q) => {
        // A hidden invoice (Data Segregation) shows as the quote, with the quote's amount.
        const inv = q.invoice!;
        return (
          <div key={q.id} className={card}>
            <Link
              href={q.invoiceVisible ? `/sales/invoices/${inv.id}` : `/sales/quotes/${q.id}`}
              className="font-medium leading-tight hover:text-[var(--color-accent-600)]"
            >
              {q.contactName}
            </Link>
            <div className={meta}>{q.invoiceVisible ? `${inv.number} · ${q.paidPct ?? 0}% paid` : `${q.number} · invoiced`}</div>
            <Amount cents={inv.netCents} />
            <Attribution {...q.attribution} />
          </div>
        );
      }),
    },
    {
      key: "lost",
      label: "Lost",
      note: "Declined or past the valid-till date, last 30 days.",
      figure: lost.length ? String(lost.length) : "",
      muted: true,
      empty: "Declined and expired quotes show here for 30 days.",
      body: lost.map((q) => (
        <div key={q.id} className={`${card} opacity-75`}>
          <Link href={`/sales/quotes/${q.id}`} className="font-medium leading-tight hover:text-[var(--color-accent-600)]">{q.contactName}</Link>
          <div className={meta}>
            {q.number} ·{" "}
            {q.tag === "expired"
              ? `expired ${shortDate(q.validUntil!)}`
              : q.tag === "invoice_voided"
                ? TAG_LABEL.invoice_voided
                : `declined ${shortDate(q.decidedAt ?? q.date)}`}
          </div>
          <Amount cents={q.netCents} />
          <Attribution {...q.attribution} />
        </div>
      )),
    },
  ];

  return (
    <>
      <PageHeader title="Deals" subtitle="Built from your quotes. Leads and quotes move across the board as things happen." />

      {showAmounts && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
          <Tile label={`Open quotes (${h.openCount})`} value={tileKES(h.openCents)} />
          <Tile label="Won this month" value={tileKES(h.wonThisMonthCents)} />
          <Tile label="Quotes won, last 90 days" value={h.winRate === null ? "—" : `${Math.round(h.winRate * 100)}%`} />
          <Tile
            label="Quote to yes, typical"
            value={h.medianDaysToYes === null ? "—" : `${h.medianDaysToYes} ${h.medianDaysToYes === 1 ? "day" : "days"}`}
          />
        </div>
      )}

      <BoardFilters
        sources={board.options.sources.map((s) => ({ value: s, label: sourceLabel(s) }))}
        campaigns={board.options.campaigns}
        owners={board.options.owners}
      />

      <div className="flex gap-3 items-start overflow-x-auto pb-2 lg:grid lg:grid-cols-5 lg:overflow-visible">
        {columns.map((c) => (
          <div key={c.key} className="w-[230px] shrink-0 lg:w-auto min-w-0">
            <div className="flex items-baseline justify-between px-1">
              <span className="text-[12px] font-semibold text-[var(--color-ink-600)]">{c.label}</span>
              <span className="text-[11px] text-[var(--color-ink-400)] tnum">{c.figure}</span>
            </div>
            <div className="px-1 pb-2 text-[10.5px] text-[var(--color-ink-400)]">{c.note}</div>
            <div className="space-y-2">
              {Array.isArray(c.body) && c.body.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--color-ink-200)] px-3 py-4 text-[11px] text-[var(--color-ink-400)]">
                  {c.empty}
                </div>
              ) : (
                c.body
              )}
            </div>
          </div>
        ))}
      </div>

      {board.handDeals.length > 0 && (
        <details className="card mt-6 px-4 py-3">
          <summary className="cursor-pointer text-[13px] font-medium">
            Deals added by hand <span className="text-[var(--color-ink-400)] font-normal">({board.handDeals.length})</span>
          </summary>
          <p className="text-[11.5px] text-[var(--color-ink-400)] mt-1">
            Deals typed in before the board was built from quotes. Move each to Won or Lost to close it out.
          </p>
          <div className="mt-3 divide-y divide-[var(--color-ink-100)]">
            {board.handDeals.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center gap-3 py-2 text-[12.5px]">
                <div className="flex-1 min-w-[180px]">
                  <div className="font-medium">{d.title}</div>
                  {d.contactName && <div className="text-[11px] text-[var(--color-ink-400)]">{d.contactName}</div>}
                </div>
                {showAmounts && <div className="tnum font-semibold">{fmtKESCompact(d.amountCents)}</div>}
                <form action={move} className="flex gap-1.5 items-center">
                  <input type="hidden" name="dealId" value={d.id} />
                  <select
                    name="stage"
                    defaultValue={d.stage}
                    className="rounded border border-[var(--color-ink-200)] text-[11.5px] px-1.5 py-1 bg-white"
                  >
                    {STAGES.map((s) => (
                      <option key={s.key} value={s.key}>{s.label}</option>
                    ))}
                  </select>
                  <button className="text-[11.5px] text-[var(--color-accent-600)] font-medium">Move</button>
                </form>
              </div>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
