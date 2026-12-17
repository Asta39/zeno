import { db, documents, documentLines, payments, members, org } from "@/db";
import { currentOrgId } from "@/lib/org";
import { and, eq, lte, notInArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { daysBetween, monthRanges, type Range } from "@/lib/kpis";
import { quoteDecision } from "@/lib/deals-board";
import {
  attributeDoc, buildStaffSnapshots, sumSnapshots,
  type AttributionCtx, type Person, type PersonKey, type StaffFacts, type StaffSnapshot,
} from "@/lib/staff-kpis";

/**
 * Staff KPI loader. Server only (imports the database); call inside an org
 * context, like `snapshotFor`. Loads the raw invoices, payments and quotes up
 * to a date in a fixed number of queries, whatever the number of staff, and
 * hands them to the pure builder in `staff-kpis.ts`.
 *
 * The invoice and payment filters match `docStatsByMonth` in kpis.ts exactly,
 * so the All staff Total equals the Whole business figures. Invoices are
 * loaded whatever their date (the builder applies the range), so a deposit
 * paid before its invoice's date still counts for the invoice's creator.
 */

const INVOICE_EXCLUDED = ["draft", "void"];
const QUOTE_EXCLUDED = ["draft", "void", "merged"];
/** Invoices made from a quote (`source_doc_id`), joined onto the quote. */
const inv = alias(documents, "inv");

/** The org's name (the owner's display name) and every member, active or not. One query. */
async function loadRoster(): Promise<{ orgName: string; members: { id: number; name: string; email: string; active: boolean }[] }> {
  const orgId = currentOrgId();
  const rows = await db
    .select({ orgName: org.name, id: members.id, name: members.name, email: members.email, active: members.active })
    .from(org)
    .leftJoin(members, eq(members.orgId, org.id))
    .where(eq(org.id, orgId));
  const out: { id: number; name: string; email: string; active: boolean }[] = [];
  for (const r of rows) if (r.id !== null) out.push({ id: r.id, name: r.name ?? "", email: r.email ?? "", active: r.active ?? false });
  return { orgName: rows[0]?.orgName ?? "", members: out };
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** The owner first (named after the org), then active members by name, then inactive members by name. */
export async function staffPeople(): Promise<Person[]> {
  const { orgName, members: roster } = await loadRoster();
  // A blank-named member goes by their email, as in getAccess and attributeDoc.
  const ms = roster.map((m) => ({ ...m, name: m.name.trim() || m.email }));
  const toPerson = (m: { id: number; name: string; active: boolean }): Person =>
    ({ key: `m${m.id}`, name: m.name, active: m.active, memberId: m.id });
  return [
    { key: "owner", name: orgName, active: true, memberId: null },
    ...ms.filter((m) => m.active).sort(byName).map(toPerson),
    ...ms.filter((m) => !m.active).sort(byName).map(toPerson),
  ];
}

/**
 * Every counted invoice and customer payment dated up to `to` (not only those
 * in a range: Owed needs the whole history), and every counted quote dated up
 * to `to` with its Deals board outcome as of `today`. Four queries.
 *
 * `namesOnly` is one Person per name-only creator (`n:<name>`) found.
 */
export async function loadStaffFacts(to: string, today: string): Promise<{ facts: StaffFacts; namesOnly: Person[] }> {
  const orgId = currentOrgId();
  const [invoiceRows, paymentRows, quoteRows, roster] = await Promise.all([
    // 1. Issued invoices with the cost of goods on their lines.
    db
      .select({
        id: documents.id, date: documents.date,
        subtotalCents: documents.subtotalCents, totalCents: documents.totalCents, creditedCents: documents.creditedCents,
        createdByMemberId: documents.createdByMemberId, createdByName: documents.createdByName,
        cogsCents: sql<string>`coalesce(sum(${documentLines.cogsCents}), 0)`,
      })
      .from(documents)
      .leftJoin(documentLines, and(eq(documentLines.documentId, documents.id), eq(documentLines.orgId, orgId)))
      .where(and(eq(documents.orgId, orgId), eq(documents.type, "invoice"), eq(documents.isTemplate, false),
        notInArray(documents.status, INVOICE_EXCLUDED)))
      .groupBy(documents.id),
    // 2. Customer payments.
    db
      .select({ invoiceId: payments.documentId, date: payments.date, amountCents: payments.amountCents })
      .from(payments)
      .where(and(eq(payments.orgId, orgId), eq(payments.direction, "in"), lte(payments.date, to))),
    // 3. Counted quotes, each with the status of every invoice made from it.
    db
      .select({
        id: documents.id, date: documents.date, status: documents.status, decidedAt: documents.decidedAt,
        validUntil: documents.dueDate, subtotalCents: documents.subtotalCents,
        createdByMemberId: documents.createdByMemberId, createdByName: documents.createdByName,
        invoiceId: inv.id, invoiceStatus: inv.status,
      })
      .from(documents)
      .leftJoin(inv, and(eq(inv.orgId, orgId), eq(inv.sourceDocId, documents.id), eq(inv.type, "invoice"), eq(inv.isTemplate, false)))
      .where(and(eq(documents.orgId, orgId), eq(documents.type, "quote"), eq(documents.isTemplate, false),
        notInArray(documents.status, QUOTE_EXCLUDED), lte(documents.date, to))),
    // 4. The org name and members (inactive too), for attribution.
    loadRoster(),
  ]);

  const ctx: AttributionCtx = { members: roster.members, orgName: roster.orgName };
  const names = new Set<string>();
  const attribute = (d: { createdByMemberId: number | null; createdByName: string | null }) => {
    const key = attributeDoc(d, ctx);
    if (key.startsWith("n:")) names.add(key);
    return key;
  };

  const invoices: StaffFacts["invoices"] = invoiceRows.map((r) => ({
    id: r.id, person: attribute(r), date: r.date,
    subtotalCents: r.subtotalCents, totalCents: r.totalCents, creditedCents: r.creditedCents, cogsCents: Number(r.cogsCents),
  }));

  // Payments on invoices that aren't counted (draft, void) land on `unlinked`
  // in the builder, because their invoice isn't in `invoices`.
  const paymentFacts: StaffFacts["payments"] = paymentRows.map((r) => ({ invoiceId: r.invoiceId, date: r.date, amountCents: r.amountCents }));

  // One row per quote and invoice made from it. Like the Deals board
  // (deals-data.ts), the quote's invoice is the most recent one made from it
  // (highest id), whatever its status.
  const quoteById = new Map<number, { row: (typeof quoteRows)[number]; invoice: { id: number; status: string } | null }>();
  for (const r of quoteRows) {
    const made = r.invoiceId !== null && r.invoiceStatus !== null ? { id: r.invoiceId, status: r.invoiceStatus } : null;
    const cur = quoteById.get(r.id);
    if (!cur) quoteById.set(r.id, { row: r, invoice: made });
    else if (made && (!cur.invoice || made.id > cur.invoice.id)) cur.invoice = made;
  }

  const quotes: StaffFacts["quotes"] = [...quoteById.values()].map(({ row: r, invoice }) => ({
    person: attribute(r), date: r.date, subtotalCents: r.subtotalCents,
    decision: quoteDecision(
      { status: r.status, date: r.date, decidedAt: r.decidedAt, validUntil: r.validUntil, invoice: invoice ? { status: invoice.status } : null },
      today
    ),
  }));

  const namesOnly: Person[] = [...names].sort().map((key) => ({ key: key as PersonKey, name: key.slice(2), active: false, memberId: null }));
  return { facts: { invoices, payments: paymentFacts, quotes }, namesOnly };
}

/** Every person's snapshot for one range (the scorecard and All staff table). */
export async function staffSnapshotsFor(range: Range, today: string): Promise<Map<PersonKey, StaffSnapshot>> {
  const { facts } = await loadStaffFacts(range.to, today);
  return buildStaffSnapshots(facts, range);
}

/** One person's snapshot per calendar month, the `count` months ending with the month of `to` (the trend page). */
export async function monthlyStaffSnapshots(
  key: PersonKey, to: string, today: string, count = 12,
): Promise<{ month: string; range: Range; snapshot: StaffSnapshot }[]> {
  const { facts } = await loadStaffFacts(to, today);
  return monthRanges(to, count).map(({ month, range }) => ({
    month,
    range,
    snapshot: buildStaffSnapshots(facts, range).get(key) ?? sumSnapshots([], daysBetween(range.from, range.to)),
  }));
}
