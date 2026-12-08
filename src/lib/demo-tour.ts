/**
 * One tour invoice per visitor (docs/DEMO-SANDBOX.md §6).
 *
 * The demo company is shared, so a single tour invoice would be paid by the
 * first visitor for everyone after them, and any "re-arm" on entry would undo
 * the payment of someone still mid-tour. Instead every /demo entry gets its
 * own copy of the seeded tour invoice (DEMO_TOUR_INVOICE_ID): same customer,
 * lines, dates and KSh 45,000 deposit, linked to the tour quote like a real
 * conversion. Its id travels in an httpOnly cookie. The nightly reset restores
 * the golden snapshot, which drops the day's copies.
 *
 * Everything goes through the app's own actions inside the demo org context,
 * so each copy is posted to the ledger exactly like a real invoice.
 */
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, documents, documentAssignments, documentLines, notifications, payments, paymentEvents } from "@/db";
import { orgContext } from "./org";
import type { TaxClass } from "./tax";
import { demoOrgId, demoTourDocs, runAsDemoSystem } from "./demo";

/** httpOnly: only the server reads it; it names the visitor's own invoice. */
export const DEMO_INVOICE_COOKIE = "zeno_demo_inv";

/** Creates this visitor's tour invoice. Returns its id, or null if the demo
 *  is not configured or the template is missing. */
export async function createVisitorTourInvoice(): Promise<number | null> {
  const orgId = demoOrgId();
  const { quoteId, invoiceId: templateId } = demoTourDocs();
  if (!orgId || !quoteId || !templateId) return null;

  const [template] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.orgId, orgId), eq(documents.id, templateId)))
    .limit(1);
  if (!template) return null;
  const lines = await db
    .select()
    .from(documentLines)
    .where(and(eq(documentLines.orgId, orgId), eq(documentLines.documentId, templateId)))
    .orderBy(asc(documentLines.position));
  // The seeded deposit: recorded by hand, so it has no gateway event.
  const [deposit] = await db
    .select({ p: payments })
    .from(payments)
    .leftJoin(paymentEvents, and(eq(paymentEvents.orgId, orgId), eq(paymentEvents.paymentId, payments.id)))
    .where(and(eq(payments.orgId, orgId), eq(payments.documentId, templateId), eq(payments.direction, "in"), isNull(paymentEvents.id)))
    .orderBy(asc(payments.id))
    .limit(1);

  const { saveDocument, issueDocument, recordPayment } = await import("./actions");
  return orgContext.run(orgId, () =>
    runAsDemoSystem(async () => {
      const id = await saveDocument({
        type: "invoice",
        contactId: template.contactId,
        date: template.date,
        dueDate: template.dueDate,
        taxInclusive: template.taxInclusive,
        notes: template.notes ?? undefined,
        lines: lines.map((l) => ({
          itemId: l.itemId,
          description: l.description,
          qty: l.qty,
          unitPriceCents: l.unitPriceCents,
          discountPct: l.discountPct,
          taxClass: l.taxClass as TaxClass,
          accountId: l.accountId,
          warehouseId: l.warehouseId,
          isHeading: l.isHeading,
        })),
      });
      // saveDocument assigns a new document to the guest who created it and
      // sends them a "New Assignment" alert. Every visitor shares that guest,
      // so the bell would fill with one alert per visit. Drop both.
      await db.delete(notifications).where(and(eq(notifications.orgId, orgId), eq(notifications.link, `/sales/invoices/${id}`)));
      await db.delete(documentAssignments).where(and(eq(documentAssignments.orgId, orgId), eq(documentAssignments.documentId, id)));
      // "Converted from Quote QT-0380", and the mark that locks it from guests.
      await db.update(documents).set({ sourceDocId: quoteId }).where(and(eq(documents.orgId, orgId), eq(documents.id, id)));
      const issued = await issueDocument(id);
      if (issued.error) throw new Error(issued.error);
      if (deposit) {
        const p = deposit.p;
        await recordPayment({
          direction: "in",
          documentId: id,
          date: p.date,
          amountCents: p.amountCents,
          method: p.method,
          bankAccountId: p.bankAccountId ?? undefined,
          reference: p.reference ?? undefined,
        });
      }
      return id;
    }),
  );
}

/** True for the seeded tour documents and every visitor copy. */
export async function isTourDoc(docId: number): Promise<boolean> {
  const orgId = demoOrgId();
  const { quoteId, invoiceId } = demoTourDocs();
  if (!orgId) return false;
  if (docId === quoteId || docId === invoiceId) return true;
  if (!quoteId) return false;
  const [d] = await db
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.orgId, orgId), eq(documents.id, docId), eq(documents.type, "invoice"), eq(documents.sourceDocId, quoteId)))
    .limit(1);
  return !!d;
}

/** The invoice this visitor's tour follows: their own copy if the cookie
 *  still names one (it is gone after the nightly reset), else the template. */
export async function visitorTourInvoice(cookieValue: string | undefined): Promise<{ id: number; number: string } | null> {
  const orgId = demoOrgId();
  const { invoiceId } = demoTourDocs();
  if (!orgId) return null;
  const fromCookie = Number(cookieValue);
  for (const id of [Number.isInteger(fromCookie) && fromCookie > 0 ? fromCookie : null, invoiceId]) {
    if (!id || !(await isTourDoc(id))) continue;
    const [d] = await db
      .select({ id: documents.id, number: documents.number })
      .from(documents)
      .where(and(eq(documents.orgId, orgId), eq(documents.id, id), eq(documents.type, "invoice")))
      .limit(1);
    if (d) return d;
  }
  return null;
}
