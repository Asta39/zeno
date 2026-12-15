import { db, documents, documentLines, contacts, payments, bankAccounts, paymentGateways, items, accounts, costCenters, marketingCampaigns, promoCodes } from "@/db";
import { and, eq } from "drizzle-orm";
import { getOrg } from "@/lib/org";
import { bankAccountLabel } from "@/lib/bank-label";
import { canEditIssuedInvoice } from "@/lib/invoice-edit";
import { getAccess } from "@/lib/access";
import { notFound } from "next/navigation";
import Link from "next/link";
import { fmtKES, todayISO } from "@/lib/money";
import { TAX_CLASSES, type TaxClass } from "@/lib/tax";
import { displayDocument } from "@/lib/doc-display";
import { fmtMoney } from "@/lib/currency";
import { PageHeader, StatusPill, Th, Td } from "@/components/ui";
import { DocActions } from "@/components/DocActions";
import { LineDescription } from "@/components/LineDescription";
import { ETIMS_ENABLED } from "@/lib/features";
import { canApproveSpend, isSpendApprovalType } from "@/lib/spend-approvals";
import { DocRealtimeRefresh } from "@/components/DocRealtimeRefresh";
import { withholdingVatDueCents, remainingWithholdingCents } from "@/lib/wht";

const typeLabels: Record<string, string> = {
  invoice: "Invoice",
  quote: "Quote",
  credit_note: "Credit note",
  bill: "Bill",
  expense: "Expense",
  purchase_order: "Purchase order",
};

function docLinkHref(type: string, id: number): string {
  switch (type) {
    case "invoice": return `/sales/invoices/${id}`;
    case "quote": return `/sales/quotes/${id}`;
    case "credit_note": return `/sales/credit-notes/${id}`;
    case "bill": return `/purchases/bills/${id}`;
    case "expense": return `/purchases/expenses/${id}`;
    case "purchase_order": return `/purchases/orders/${id}`;
    default: return "#";
  }
}

const roleLabels: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  accountant: "Accountant",
  sales: "Sales",
  hr: "HR",
  inventory: "Inventory",
  staff: "Staff",
};

import { getInvoiceWithBillableExpenses } from "@/lib/actions";
import { MarketingTags } from "@/components/MarketingTags";

export async function DocDetail({ id, printHref }: { id: number; printHref?: string }) {
  const org = await getOrg();
  const orgId = org.id;
  const result = await getInvoiceWithBillableExpenses(id, orgId);
  if (!result) notFound();
  const { doc, lines } = result;
  const discounts = displayDocument(doc, lines);
  const m = (c: number) => fmtMoney(c, discounts.currency);
  const foreignDoc = discounts.currency !== "KES";
  // Each line's own amount; the whole-document discount is shown under the totals.
  const shown = (l: (typeof lines)[number]) => discounts.line(l);
  const contact = doc.contactId
    ? (await db.select().from(contacts).where(and(eq(contacts.orgId, orgId), eq(contacts.id, doc.contactId))).limit(1))[0]
    : null;
  // Cost attribution on expenses/bills — who the spend was for, and the
  // invoice it was rebilled on.
  const [taggedCustomer] = doc.customerContactId
    ? await db.select().from(contacts).where(and(eq(contacts.orgId, orgId), eq(contacts.id, doc.customerContactId))).limit(1)
    : [];
  const [rebilledOn] = doc.relatedInvoiceId
    ? await db.select().from(documents).where(and(eq(documents.orgId, orgId), eq(documents.id, doc.relatedInvoiceId))).limit(1)
    : [];

  // Marketing attribution: shown once the org uses campaigns or promo codes,
  // or when this document already carries a tag.
  const taggable = (doc.type === "invoice" || doc.type === "bill" || doc.type === "expense") && doc.status !== "void";
  const [mcRows, pcRows] = taggable
    ? await Promise.all([
        db.select({ id: marketingCampaigns.id, name: marketingCampaigns.name, status: marketingCampaigns.status }).from(marketingCampaigns).where(eq(marketingCampaigns.orgId, orgId)),
        doc.type === "invoice"
          ? db.select({ id: promoCodes.id, code: promoCodes.code, campaignId: promoCodes.marketingCampaignId, active: promoCodes.active }).from(promoCodes).where(eq(promoCodes.orgId, orgId))
          : Promise.resolve([] as { id: number; code: string; campaignId: number | null; active: boolean }[]),
      ])
    : [[], []];
  const showMarketingTags = taggable && (mcRows.length > 0 || pcRows.length > 0 || !!doc.marketingCampaignId || !!doc.promoCodeId);

  // Which GL account and cost center each line will post to — shown for
  // spend documents so an approver (including via the remote SMS link) can
  // confirm the books-of-accounts impact before approving, not just the total.
  const showPosting = ["bill", "expense", "purchase_order"].includes(doc.type);
  const accountsById = showPosting
    ? Object.fromEntries((await db.select({ id: accounts.id, name: accounts.name }).from(accounts).where(eq(accounts.orgId, orgId))).map((a) => [a.id, a.name]))
    : {};
  const costCentersById = showPosting
    ? Object.fromEntries((await db.select({ id: costCenters.id, name: costCenters.name, code: costCenters.code }).from(costCenters).where(eq(costCenters.orgId, orgId))).map((c) => [c.id, c.code ? `${c.code} · ${c.name}` : c.name]))
    : {};

  // Conversion lineage — e.g. a bill converted from a PO, or a credit note
  // from an invoice — shown both ways so a "closed" source doc is never
  // mistaken for the doc actually being viewed.
  const [convertedFrom] = doc.sourceDocId
    ? await db.select().from(documents).where(and(eq(documents.orgId, orgId), eq(documents.id, doc.sourceDocId))).limit(1)
    : [];
  const convertedTo = doc.type === "purchase_order" || doc.type === "quote"
    ? await db.select().from(documents).where(and(eq(documents.orgId, orgId), eq(documents.sourceDocId, id))).limit(20)
    : [];

  // Costs tagged to this invoice, shown on the invoice so margin is visible.
  const taggedCosts = doc.type === "invoice"
    ? await db
        .select({ id: documents.id, type: documents.type, number: documents.number, date: documents.date, totalCents: documents.totalCents })
        .from(documents)
        .where(and(eq(documents.orgId, orgId), eq(documents.relatedInvoiceId, id)))
    : [];

  const pays = await db.select().from(payments).where(and(eq(payments.orgId, orgId), eq(payments.documentId, id)));
  const banks = await db.select().from(bankAccounts).where(eq(bankAccounts.orgId, orgId));
  const gateways = await db.select().from(paymentGateways).where(and(eq(paymentGateways.orgId, orgId), eq(paymentGateways.enabled, true)));
  const access = await getAccess();
  const canApprove = isSpendApprovalType(doc.type)
    ? !!access?.perms.has("accountant") && canApproveSpend({
        access: access ? { isOwner: access.isOwner, role: access.role } : null,
        totalCents: doc.totalCents,
        accountantApprovalLimitCents: org.accountantApprovalLimitCents,
      })
    : !!access?.perms.has("accountant");
  const canEditIssuedInvoiceNow = doc.type === "invoice" && doc.status === "open" && doc.paidCents === 0
    ? canEditIssuedInvoice(access ? { isOwner: access.isOwner, role: access.role } : null, org)
    : false;

  return (
    <>
      <DocRealtimeRefresh docId={doc.id} />
      <PageHeader
        title={`${typeLabels[doc.type] ?? doc.type} ${doc.number}`}
        subtitle={
          [
            contact?.displayName,
            doc.date,
            doc.createdByName ? `Created by ${doc.createdByName}${doc.createdByRole ? ` (${roleLabels[doc.createdByRole] || doc.createdByRole})` : ""}` : null,
          ].filter(Boolean).join(" · ")
        }
        action={
          <StatusPill
            status={doc.status}
            overdue={(doc.status === "open" || doc.status === "partial") && !!doc.dueDate && doc.dueDate < todayISO()}
            docType={doc.type}
          />
        }
      />

      {taggedCosts.length > 0 && (
        <div className="card p-4 mb-4">
          <div className="text-[12px] font-semibold text-[var(--color-ink-600)] mb-2">
            Costs rebilled on this invoice
          </div>
          <div className="space-y-1 text-[13px]">
            {taggedCosts.map((c) => (
              <div key={c.id} className="flex justify-between gap-4">
                <Link
                  href={`/purchases/${c.type === "bill" ? "bills" : "expenses"}/${c.id}`}
                  className="hover:underline"
                >
                  {c.number} <span className="text-[var(--color-ink-400)]">· {c.date}</span>
                </Link>
                <span className="tnum">{fmtKES(c.totalCents)}</span>
              </div>
            ))}
          </div>
          <div className="hairline-t mt-2 pt-2 flex justify-between text-[13px] font-semibold">
            <span>Margin on this invoice</span>
            <span className="tnum">
              {fmtKES(doc.totalCents - taggedCosts.reduce((s, c) => s + c.totalCents, 0))}
            </span>
          </div>
        </div>
      )}

      {(convertedFrom || convertedTo.length > 0) && (
        <div className="card p-4 mb-4 text-[13px] flex flex-wrap gap-x-8 gap-y-2">
          {convertedFrom && (
            <div>
              <span className="text-[var(--color-ink-500)]">{doc.status === "merged" ? "Merged into " : "Converted from "}</span>
              <Link href={docLinkHref(convertedFrom.type, convertedFrom.id)} className="font-medium hover:underline">
                {typeLabels[convertedFrom.type] ?? convertedFrom.type} {convertedFrom.number}
              </Link>
            </div>
          )}
          {convertedTo.map((b) => (
            <div key={b.id}>
              <span className="text-[var(--color-ink-500)]">{b.type === "bill" ? "Billed as " : b.type === "quote" ? "Merged from " : "Invoiced as "}</span>
              <Link href={docLinkHref(b.type, b.id)} className="font-medium hover:underline">
                {typeLabels[b.type] ?? b.type} {b.number}
              </Link>
            </div>
          ))}
        </div>
      )}

      {(taggedCustomer || rebilledOn) && (
        <div className="card p-4 mb-4 text-[13px] flex flex-wrap gap-x-8 gap-y-2">
          {taggedCustomer && (
            <div>
              <span className="text-[var(--color-ink-500)]">Billable to </span>
              <Link href={`/contacts/${taggedCustomer.id}`} className="font-medium hover:underline">
                {taggedCustomer.displayName}
              </Link>
            </div>
          )}
          {rebilledOn && (
            <div>
              <span className="text-[var(--color-ink-500)]">Rebilled on </span>
              <Link href={`/sales/invoices/${rebilledOn.id}`} className="font-medium hover:underline">
                {rebilledOn.number}
              </Link>
              {rebilledOn.status === "void" && (
                <span className="text-[var(--color-bad)] ml-1">(voided)</span>
              )}
            </div>
          )}
        </div>
      )}

      {showMarketingTags && (
        <MarketingTags
          docId={doc.id}
          isInvoice={doc.type === "invoice"}
          campaignId={doc.marketingCampaignId ?? null}
          promoCodeId={doc.promoCodeId ?? null}
          campaigns={mcRows.map((c) => ({ id: c.id, label: c.status === "done" ? `${c.name} (finished)` : c.name }))}
          promoCodes={pcRows.filter((p) => p.active || p.id === doc.promoCodeId).map((p) => ({ id: p.id, code: p.code, campaignId: p.campaignId }))}
        />
      )}

      <DocActions
        doc={{
          id: doc.id,
          type: doc.type,
          status: doc.status,
          totalCents: doc.totalCents,
          paidCents: doc.paidCents,
          creditedCents: doc.creditedCents,
          payoutDestinationType: doc.payoutDestinationType,
          payoutDestination: doc.payoutDestination,
          payoutAccountNumber: doc.payoutAccountNumber,
        }}
        bankAccounts={banks.map((b) => ({ id: b.id, label: bankAccountLabel(b, org.mpesaTillGatewayId), kind: b.kind }))}
        canPayout={!!access?.perms.has("can_payout")}
        printHref={printHref}
        gateways={gateways.map(g => ({ id: g.gatewayId, name: g.gatewayId === "mpesa_daraja" ? "M-Pesa Daraja" : "Kopo Kopo" }))}
        preferredGatewayId={org.billPayoutGatewayId}
        contactPhone={contact?.phone || ""}
        whtSuggestionCents={
          doc.type === "invoice" && contact?.isWithholdingAgent
            ? remainingWithholdingCents(
                withholdingVatDueCents(lines.filter((l) => !l.isHeading)),
                pays.reduce((s, p) => s + p.whtCents, 0)
              )
            : null
        }
        canApprove={canApprove}
        canEditIssuedInvoice={canEditIssuedInvoiceNow}
        poLines={doc.type === "purchase_order" ? lines.map((l) => ({ id: l.id, description: l.description, qty: l.qty, billedQty: l.billedQty })) : undefined}
      />

      {doc.approvalNote && doc.status === "draft" && (
        <div className="mt-4 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-[13px] text-[var(--color-bad)]">
          <span className="font-medium">Rejected: </span>{doc.approvalNote}
        </div>
      )}

      <div className="card mt-5 overflow-x-auto">
        <table className="w-full min-w-[560px]">
          <thead className="hairline-b">
            <tr>
              <Th>#</Th>
              <Th>Description</Th>
              <Th right>Qty</Th>
              <Th right>Price</Th>
              <Th>VAT</Th>
              {showPosting && <Th>Category</Th>}
              {showPosting && <Th>Cost center</Th>}
              <Th right>Net</Th>
              <Th right>Amount</Th>
            </tr>
          </thead>
          <tbody>
            {(() => {
              if (org.customDocumentColumnName && !lines.some((l) => l.isHeading)) {
                const grouped = new Map<string, typeof lines>();
                for (const l of lines) {
                  const cat = l.customColumnValue || "Uncategorized";
                  if (!grouped.has(cat)) grouped.set(cat, []);
                  grouped.get(cat)!.push(l);
                }
                const elements = [];
                let seq = 0;
                for (const [cat, catLines] of grouped.entries()) {
                  elements.push(
                    <tr key={`cat-${cat}`} className="hairline-t bg-[var(--color-ink-50)]">
                      <td colSpan={showPosting ? 9 : 7} className="px-4 py-2 text-[13px] font-semibold text-[var(--color-ink-900)]">
                        {cat}
                      </td>
                    </tr>
                  );
                  for (const l of catLines) {
                    seq++;
                    elements.push(
                      <tr key={l.id} className="hairline-t">
                        <Td className="text-[var(--color-ink-400)]">{seq}</Td>
                        <Td><LineDescription itemName={l.itemName} description={l.description} /></Td>
                        <Td right>{l.qty}</Td>
                        <Td right>{m(shown(l).unitPriceCents)}</Td>
                        <Td className="text-[var(--color-ink-400)]">
                          {TAX_CLASSES[l.taxClass as TaxClass]?.label ?? l.taxClass}
                        </Td>
                        {showPosting && <Td className="text-[var(--color-ink-500)]">{("accountId" in l && l.accountId) ? accountsById[l.accountId] ?? "—" : "—"}</Td>}
                        {showPosting && <Td className="text-[var(--color-ink-500)]">{("costCenterId" in l && l.costCenterId) ? costCentersById[l.costCenterId] ?? "—" : "—"}</Td>}
                        <Td right>{m(shown(l).netCents)}</Td>
                        <Td right className="font-medium">{m(shown(l).grossCents)}</Td>
                      </tr>
                    );
                  }
                }
                return <>{elements}</>;
              }

              let seq = 0;
              return lines.map((l, i) => {
                if (l.isHeading) {
                  return (
                    <tr key={l.id} className="hairline-t bg-[var(--color-ink-50)]">
                      <td colSpan={showPosting ? 9 : 7} className="px-4 py-2 text-[13px] font-semibold text-[var(--color-ink-900)]">
                        {l.description}
                      </td>
                    </tr>
                  );
                }
                seq++;
                return (
                  <tr key={l.id} className="hairline-t">
                    <Td className="text-[var(--color-ink-400)]">{seq}</Td>
                    <Td><LineDescription itemName={l.itemName} description={l.description} /></Td>
                    <Td right>{l.qty}</Td>
                    <Td right>{m(shown(l).unitPriceCents)}</Td>
                    <Td className="text-[var(--color-ink-400)]">
                      {TAX_CLASSES[l.taxClass as TaxClass]?.label ?? l.taxClass}
                    </Td>
                    {showPosting && <Td className="text-[var(--color-ink-500)]">{("accountId" in l && l.accountId) ? accountsById[l.accountId] ?? "—" : "—"}</Td>}
                    {showPosting && <Td className="text-[var(--color-ink-500)]">{("costCenterId" in l && l.costCenterId) ? costCentersById[l.costCenterId] ?? "—" : "—"}</Td>}
                    <Td right>{m(shown(l).netCents)}</Td>
                    <Td right className="font-medium">{m(shown(l).grossCents)}</Td>
                  </tr>
                );
              });
            })()}
          </tbody>
        </table>
        <div className="hairline-t px-5 py-4 flex justify-end">
          <div className="w-72 space-y-1 text-[13px]">
            {discounts.hasDiscount && (
              <div className="flex justify-between">
                <span className="text-[var(--color-ink-600)]">{doc.taxInclusive ? "Subtotal (incl. VAT)" : "Subtotal"}</span>
                <span className="tnum">{m(discounts.grossBeforeDiscountsCents)}</span>
              </div>
            )}
            {discounts.lineDiscountCents > 0 && (
              <div className="flex justify-between">
                <span className="text-[var(--color-ink-600)]">Line discounts</span>
                <span className="tnum">− {m(discounts.lineDiscountCents)}</span>
              </div>
            )}
            {discounts.documentDiscountCents > 0 && (
              <div className="flex justify-between">
                <span className="text-[var(--color-ink-600)]">{discounts.documentDiscountLabel}</span>
                <span className="tnum">− {m(discounts.documentDiscountCents)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-[var(--color-ink-600)]">{discounts.hasDiscount ? "Subtotal before VAT" : "Subtotal"}</span>
              <span className="tnum">{m(foreignDoc ? discounts.subtotalCents : doc.subtotalCents)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--color-ink-600)]">VAT</span>
              <span className="tnum">{m(foreignDoc ? discounts.taxCents : doc.taxCents)}</span>
            </div>
            <div className="flex justify-between font-semibold text-[15px] pt-1 hairline-t mt-1">
              <span>Total</span>
              <span className="tnum">{m(foreignDoc ? discounts.totalCents : doc.totalCents)}</span>
            </div>
            {foreignDoc && (
              <div className="text-right text-[11.5px] text-[var(--color-ink-500)]">
                In the books: {fmtKES(doc.totalCents)} at {discounts.rate} KSh/{discounts.currency}
              </div>
            )}
            {(doc.paidCents > 0 || doc.creditedCents > 0) && (
              <>
                {doc.paidCents > 0 && (
                  <div className="flex justify-between text-[var(--color-good)]">
                    <span>Paid</span>
                    <span className="tnum">−{m(discounts.fromKes(doc.paidCents))}</span>
                  </div>
                )}
                {doc.creditedCents > 0 && (
                  <div className="flex justify-between text-[var(--color-good)]">
                    <span>Credited</span>
                    <span className="tnum">−{m(discounts.fromKes(doc.creditedCents))}</span>
                  </div>
                )}
                <div className="flex justify-between font-semibold">
                  <span>Balance due</span>
                  <span className="tnum">{m(foreignDoc ? discounts.totalCents - discounts.fromKes(doc.paidCents + doc.creditedCents) : doc.totalCents - doc.paidCents - doc.creditedCents)}</span>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {ETIMS_ENABLED && doc.cuInvoiceNumber && (
        <div className="card mt-4 px-5 py-3.5 text-[12.5px] text-[var(--color-ink-600)] flex flex-wrap items-center gap-x-6 gap-y-1">
          <span className="font-medium text-[var(--color-ink-900)]">KRA eTIMS</span>
          <span>CU Invoice No: <span className="tnum font-medium">{doc.cuInvoiceNumber}</span></span>
          <span>CU Serial: <span className="tnum">{doc.cuSerial}</span></span>
          <span className="text-[var(--color-warn)]">Simulated device — not fiscally valid</span>
        </div>
      )}

      {pays.length > 0 && (
        <>
          <h2 className="text-[15px] font-semibold mt-7 mb-3">Payments</h2>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[560px]">
              <thead className="hairline-b">
                <tr>
                  <Th>Date</Th>
                  <Th>Number</Th>
                  <Th>Method</Th>
                  <Th>Reference</Th>
                  <Th right>WHT</Th>
                  <Th right>Amount</Th>
                </tr>
              </thead>
              <tbody>
                {pays.map((p) => (
                  <tr key={p.id} className="hairline-t">
                    <Td className="text-[var(--color-ink-400)]">{p.date}</Td>
                    <Td>{p.number}</Td>
                    <Td className="capitalize">{p.method}</Td>
                    <Td>{p.reference ?? "—"}</Td>
                    <Td right>{p.whtCents ? fmtKES(p.whtCents) : "—"}</Td>
                    <Td right className="font-medium">{fmtKES(p.amountCents)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {doc.notes && (
        <p className="mt-5 text-[13px] text-[var(--color-ink-600)] whitespace-pre-wrap">{doc.notes}</p>
      )}
    </>
  );
}
