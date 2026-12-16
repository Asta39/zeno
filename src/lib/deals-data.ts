import "server-only";
import { db, documents, contacts, documentAssignments, deals, marketingCampaigns, marketingSends, members } from "@/db";
import { and, desc, eq, exists, gte, inArray, ne, notInArray, or, sql } from "drizzle-orm";
import { withOrg, currentOrgId } from "@/lib/org";
import { getAccess, canViewAllData } from "@/lib/access";
import { addDays } from "@/lib/kpis";
import { nairobiDateISO } from "@/lib/timezone";
import { LEAD_SOURCES, normalizeSource } from "@/lib/marketing";
import {
  DECIDED_WINDOW_DAYS, FOLLOWED_UP_STATUSES, LEAD_WINDOW_DAYS,
  attribution, headline, isNewLead, quoteColumn,
  type Attribution, type BoardFilters, type BoardInvoice, type BoardLead, type BoardQuote, type Column, type Tag,
} from "@/lib/deals-board";

/** Filter value for contacts with no source recorded. */
export const NO_SOURCE = "none";

export interface BoardData {
  /** `draft`: the lead's draft quote to finish, only one the viewer can see. */
  leads: (BoardLead & Attribution & { draft: { id: number; number: string } | null })[];
  /** `invoiceVisible` is false when Data Segregation hides the quote's invoice
   *  from the viewer: the card keeps its column but `invoice` then carries
   *  the quote's own amount and no number. `paidPct` counts payments and
   *  credits, capped at 100. */
  quotes: (BoardQuote & {
    attribution: Attribution; tag: Tag; column: Exclude<Column, "leads">; invoiceVisible: boolean; paidPct: number | null;
  })[];
  /** Only with `filters.contactId`: that customer's quotes that aren't on the
   *  board today (older wins and losses), so their page shows the full history. */
  offBoard: (BoardQuote & { attribution: Attribution; invoiceVisible: boolean; paidPct: number | null })[];
  headline: ReturnType<typeof headline>;
  /** Open deals typed in by hand; with `filters.contactId`, all of that customer's, won and lost included. */
  handDeals: { id: number; title: string; contactName: string | null; stage: string; amountCents: number }[];
  options: { sources: string[]; campaigns: { id: number; name: string }[]; owners: { id: number; name: string }[] };
}

const BOARD_STATUSES = ["open", "accepted", "converted", "declined"];

/**
 * The Deals board, read live from quotes, their invoices and recent customer
 * contacts. `today` is the Nairobi calendar day (quote dates are Kenyan
 * local dates). Follows Data Segregation exactly like the document lists:
 * a restricted user sees only quotes assigned to them and leads they own.
 *
 * With `filters.contactId` the board narrows to that customer, and every one
 * of their open, accepted, converted and declined quotes is loaded whatever
 * its age (one customer's quotes are few), so `offBoard` can list the ones
 * the board's windows leave out.
 */
export async function loadBoard(filters: BoardFilters, today: string): Promise<BoardData> {
  const access = await getAccess();
  if (!access) throw new Error("Not signed in");
  const viewAll = canViewAllData(access);
  // A restricted login with no member row (shouldn't happen) sees nothing.
  const me = access.memberId ?? -1;
  const contactId = filters.contactId;

  return withOrg(async () => {
    const orgId = currentOrgId();
    // One spare day on each window: decidedAt/createdAt are UTC timestamps,
    // and the pure rules make the exact cut on the calendar day.
    const decidedCutoff = addDays(today, -(DECIDED_WINDOW_DAYS + 1));
    const leadCutoff = addDays(today, -(LEAD_WINDOW_DAYS + 1));
    const monthStart = `${today.slice(0, 7)}-01`;
    const decidedOn = sql`coalesce(${documents.decidedAt}, ${documents.date})`;
    // Whether the viewer may open a document: always, unless Data Segregation
    // limits them to documents assigned to them (as the document lists do).
    const visibleToMe = viewAll
      ? sql<boolean>`true`
      : sql<boolean>`EXISTS (SELECT 1 FROM document_assignments da WHERE da.doc_id = ${documents.id} AND da.member_id = ${me})`;

    const [quoteRows, leadRows, handRows, campaignRows, memberRows] = await Promise.all([
      // 1. Quotes that can sit on the board or count in the headline: every
      //    open and accepted quote, plus declined and converted ones decided
      //    inside the win-rate window, plus converted ones whose invoice is
      //    still a draft or is dated this month.
      db
        .select({
          id: documents.id, number: documents.number, contactId: documents.contactId, date: documents.date,
          validUntil: documents.dueDate, status: documents.status, decidedAt: documents.decidedAt,
          netCents: documents.subtotalCents, campaignId: documents.marketingCampaignId,
          contactName: contacts.displayName, contactSource: contacts.source, contactCampaignId: contacts.marketingCampaignId,
        })
        .from(documents)
        .leftJoin(contacts, eq(documents.contactId, contacts.id))
        .where(
          and(
            eq(documents.orgId, orgId),
            eq(documents.type, "quote"),
            eq(documents.isTemplate, false),
            inArray(documents.status, BOARD_STATUSES),
            contactId !== undefined ? eq(documents.contactId, contactId) : undefined,
            contactId !== undefined ? undefined : or(
              inArray(documents.status, ["open", "accepted"]),
              sql`${decidedOn} >= ${decidedCutoff}`,
              and(
                eq(documents.status, "converted"),
                sql`EXISTS (SELECT 1 FROM documents inv WHERE inv.org_id = ${orgId} AND inv.source_doc_id = ${documents.id}
                  AND inv.type = 'invoice' AND inv.is_template = false AND (inv.status = 'draft' OR inv.date >= ${monthStart}))`
              )
            ),
            viewAll
              ? undefined
              : exists(
                  db.select().from(documentAssignments).where(
                    and(eq(documentAssignments.documentId, documents.id), eq(documentAssignments.memberId, me))
                  )
                )
          )
        ),
      // 2. Customers added in the lead window (isNewLead makes the exact cut).
      db
        .select({
          id: contacts.id, name: contacts.displayName, createdAt: contacts.createdAt, ownerId: contacts.assignedMemberId,
          source: contacts.source, campaignId: contacts.marketingCampaignId,
        })
        .from(contacts)
        .where(
          and(
            eq(contacts.orgId, orgId),
            inArray(contacts.kind, ["customer", "both"]),
            eq(contacts.archived, false),
            gte(contacts.createdAt, leadCutoff),
            contactId !== undefined ? eq(contacts.id, contactId) : undefined,
            viewAll ? undefined : eq(contacts.assignedMemberId, me)
          )
        ),
      // 3. Open deals typed in by hand before the board was built from quotes.
      //    They have no owner of their own; a restricted user sees those for
      //    customers assigned to them.
      db
        .select({ id: deals.id, title: deals.title, contactName: contacts.displayName, stage: deals.stage, amountCents: deals.amountCents })
        .from(deals)
        .leftJoin(contacts, eq(deals.contactId, contacts.id))
        .where(
          and(
            eq(deals.orgId, orgId),
            contactId !== undefined ? eq(deals.contactId, contactId) : notInArray(deals.stage, ["won", "lost"]),
            viewAll ? undefined : eq(contacts.assignedMemberId, me)
          )
        )
        .orderBy(desc(deals.updatedAt)),
      db.select({ id: marketingCampaigns.id, name: marketingCampaigns.name }).from(marketingCampaigns).where(eq(marketingCampaigns.orgId, orgId)),
      db
        .select({ id: members.id, name: members.name, email: members.email })
        .from(members)
        .where(and(eq(members.orgId, orgId), eq(members.active, true))),
    ]);

    const quoteIds = quoteRows.map((q) => q.id);
    const leadIds = leadRows.map((l) => l.id);
    const [invoiceRows, assignmentRows, leadQuoteRows, leadInvoiceRows, followUpRows] = await Promise.all([
      quoteIds.length
        ? db
            .select({
              id: documents.id, number: documents.number, status: documents.status, date: documents.date,
              netCents: documents.subtotalCents, totalCents: documents.totalCents, paidCents: documents.paidCents,
              creditedCents: documents.creditedCents, sourceDocId: documents.sourceDocId, visible: visibleToMe,
            })
            .from(documents)
            .where(and(eq(documents.orgId, orgId), eq(documents.type, "invoice"), eq(documents.isTemplate, false), inArray(documents.sourceDocId, quoteIds)))
            .orderBy(desc(documents.id))
        : [],
      quoteIds.length
        ? db
            .select({ documentId: documentAssignments.documentId, memberId: documentAssignments.memberId })
            .from(documentAssignments)
            .where(and(eq(documentAssignments.orgId, orgId), inArray(documentAssignments.documentId, quoteIds)))
        : [],
      leadIds.length
        ? db
            .select({ id: documents.id, number: documents.number, status: documents.status, contactId: documents.contactId, visible: visibleToMe })
            .from(documents)
            .where(and(eq(documents.orgId, orgId), eq(documents.type, "quote"), eq(documents.isTemplate, false), inArray(documents.contactId, leadIds)))
            .orderBy(desc(documents.id))
        : [],
      leadIds.length
        ? db
            .selectDistinct({ contactId: documents.contactId })
            .from(documents)
            .where(
              and(
                eq(documents.orgId, orgId), eq(documents.type, "invoice"), eq(documents.isTemplate, false),
                ne(documents.status, "void"), inArray(documents.contactId, leadIds)
              )
            )
        : [],
      // The last follow-up SMS on each quote, sent, still going out (so a
      // card doesn't nudge again mid-send) or unanswered by the provider (it
      // may have been delivered): the nudge waits six days after it.
      quoteIds.length
        ? db
            .select({ quoteId: marketingSends.quoteId, at: sql<string>`max(${marketingSends.sentAt})` })
            .from(marketingSends)
            .where(and(eq(marketingSends.orgId, orgId), inArray(marketingSends.status, [...FOLLOWED_UP_STATUSES]), inArray(marketingSends.quoteId, quoteIds)))
            .groupBy(marketingSends.quoteId)
        : [],
    ]);

    // The most recent invoice made from each quote (rows come newest first).
    const invoiceByQuote = new Map<number, (typeof invoiceRows)[number]>();
    for (const r of invoiceRows) {
      if (r.sourceDocId === null || invoiceByQuote.has(r.sourceDocId)) continue;
      invoiceByQuote.set(r.sourceDocId, r);
    }
    // sent_at is a UTC timestamp; quote dates and "today" are Nairobi days.
    const followUpByQuote = new Map<number, string>();
    for (const f of followUpRows) if (f.quoteId !== null && f.at) followUpByQuote.set(f.quoteId, nairobiDateISO(new Date(f.at)));
    const ownersByQuote = new Map<number, number[]>();
    for (const a of assignmentRows) ownersByQuote.set(a.documentId, [...(ownersByQuote.get(a.documentId) ?? []), a.memberId]);

    const allQuotes = quoteRows.map((r) => {
      const inv = invoiceByQuote.get(r.id);
      const invoiceVisible = !!inv && Boolean(inv.visible);
      // A hidden invoice still decides the column (its status and date), but
      // its number and amounts stay private: the card and totals use the quote's.
      const invoice: BoardInvoice | null = !inv
        ? null
        : invoiceVisible
          ? { id: inv.id, number: inv.number, status: inv.status, date: inv.date, netCents: inv.netCents, totalCents: inv.totalCents, paidCents: inv.paidCents }
          : { id: inv.id, number: "", status: inv.status, date: inv.date, netCents: r.netCents, totalCents: 0, paidCents: 0 };
      const paidPct = inv && invoiceVisible && inv.totalCents > 0
        ? Math.min(100, Math.round(((inv.paidCents + inv.creditedCents) / inv.totalCents) * 100))
        : null;
      const q: BoardQuote = {
        id: r.id, number: r.number, contactId: r.contactId ?? 0, contactName: r.contactName ?? "No customer",
        date: r.date, validUntil: r.validUntil, status: r.status, decidedAt: r.decidedAt, netCents: r.netCents,
        campaignId: r.campaignId, ownerIds: ownersByQuote.get(r.id) ?? [], invoice,
        lastFollowUpAt: followUpByQuote.get(r.id) ?? null,
      };
      return {
        ...q, invoiceVisible, paidPct,
        attribution: attribution(q, { source: normalizeSource(r.contactSource), campaignId: r.contactCampaignId }),
      };
    });

    // Every quote counts toward whether a contact is still a new lead, but
    // only a draft the viewer can see is offered as "Finish and send".
    const quotesByContact = new Map<number, BoardLead["quotes"]>();
    const draftByContact = new Map<number, { id: number; number: string }>();
    for (const r of leadQuoteRows) {
      if (r.contactId === null) continue;
      quotesByContact.set(r.contactId, [...(quotesByContact.get(r.contactId) ?? []), { id: r.id, number: r.number, status: r.status }]);
      if (r.status === "draft" && r.visible && !draftByContact.has(r.contactId)) draftByContact.set(r.contactId, { id: r.id, number: r.number });
    }
    const invoiced = new Set(leadInvoiceRows.map((r) => r.contactId));
    const allLeads = leadRows
      .map((r): BoardLead => ({
        contactId: r.id, name: r.name, createdAt: r.createdAt, ownerId: r.ownerId, source: normalizeSource(r.source),
        campaignId: r.campaignId, hasInvoice: invoiced.has(r.id), quotes: quotesByContact.get(r.id) ?? [],
      }))
      .filter((l) => isNewLead(l, today))
      .map((l) => ({ ...l, draft: draftByContact.get(l.contactId) ?? null }));

    // Filter options come from what's on the board before filtering, so a
    // choice never empties its own list.
    const seenSources = new Set<string | null>([...allLeads.map((l) => l.source), ...allQuotes.map((q) => q.attribution.source)]);
    const sources: string[] = LEAD_SOURCES.filter((s) => seenSources.has(s));
    if (seenSources.has(null)) sources.push(NO_SOURCE);
    const seenCampaigns = new Set<number | null | undefined>([
      ...allLeads.map((l) => l.campaignId), ...allQuotes.map((q) => q.attribution.campaignId), filters.campaignId,
    ]);

    const matches = (a: Attribution, owners: number[]) =>
      (!filters.source || (filters.source === NO_SOURCE ? a.source === null : a.source === filters.source)) &&
      (!filters.campaignId || a.campaignId === filters.campaignId) &&
      (!filters.ownerId || owners.includes(filters.ownerId));

    const filteredQuotes = allQuotes.filter((q) => matches(q.attribution, q.ownerIds));
    const leads = allLeads.filter((l) => matches(l, l.ownerId === null ? [] : [l.ownerId]));
    const quotes: BoardData["quotes"] = [];
    const offBoard: BoardData["offBoard"] = [];
    for (const q of filteredQuotes) {
      const placed = quoteColumn(q, today);
      if (placed) quotes.push({ ...q, column: placed.column, tag: placed.tag });
      else if (contactId !== undefined) offBoard.push(q);
    }

    return {
      leads,
      quotes,
      offBoard,
      headline: headline(filteredQuotes, today),
      handDeals: handRows,
      options: {
        sources,
        campaigns: campaignRows.filter((c) => seenCampaigns.has(c.id)).sort((a, b) => a.name.localeCompare(b.name)),
        owners: memberRows.map((m) => ({ id: m.id, name: m.name || m.email })).sort((a, b) => a.name.localeCompare(b.name)),
      },
    };
  });
}
