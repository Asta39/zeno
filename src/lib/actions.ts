"use server";
import { assertNotDemoGuest, assertDocNotLocked, demoBlockedResult, isDemoOrg } from "@/lib/demo";
import crypto from "crypto";
import { getAccess } from "@/lib/access";

import {
  db,
  org,
  contacts,
  deals,
  items,
  documents,
  documentLines,
  payments,
  bankAccounts,
  bankTransactions,
  activities,
  accounts,
  documentAssignments,
  notifications,
  customerGroups,
  contactGroupMemberships,
  itemGroups,
  itemTypes,
  paymentGateways,
  paymentEvents,
  costCenters,
  reminderLog,
  approvalRequestTokens,
  stockLots,
  paymentRuns,
  paymentRunItems,
  marketingCampaigns,
  promoCodes,
} from "@/db";
import { normalizeSource, isConsent } from "@/lib/marketing";
import { getGateway } from "@/lib/payments/gateway";
import { notifyAccountantOfPayout } from "@/lib/payout-notify";
import { shortRef } from "@/lib/payments/ref-format";
import { canEditIssuedInvoice } from "@/lib/invoice-edit";
import { MERGEABLE_QUOTE_STATUSES, mergeQuotesError, mergedQuoteLines, mergedQuoteNotes, mergedQuoteDiscount } from "@/lib/quote-merge";
import { eq, and, ne, desc, isNull, sql, inArray } from "drizzle-orm";
import { currentOrgId, withOrg, seedOrgDefaults, orgContext } from "@/lib/org";
import { revalidatePath as nextRevalidatePath } from "next/cache";
import { isForeign, toKesCents, fromKesCents } from "./currency";

/** Copying a document: prices/discount in the source's own currency, since
 *  _saveDocument converts foreign amounts to KES itself. */
function sourcePrice(doc: { currency: string }, line: { unitPriceCents: number; fxUnitPriceCents: number | null }): number {
  return isForeign(doc.currency) && line.fxUnitPriceCents != null ? line.fxUnitPriceCents : line.unitPriceCents;
}
function sourceDiscount(doc: { currency: string; fxRate: number; discountType: string | null; discountValue: number }): DocumentDiscount | null {
  const d = storedDiscount(doc);
  return d && d.type === "fixed" && isForeign(doc.currency) ? { type: "fixed", value: fromKesCents(d.value, doc.fxRate) } : d;
}
import { computeDocument, storedDiscount, type TaxClass, type DocumentDiscount, TAX_CLASSES } from "./tax";
import {
  postInvoice,
  postCreditNote,
  postBill,
  postExpense,
  postPayment,
  postEntry,
  reverseEntry,
  voidDocument,
  voidInvoiceToDraft,
  acct,
  mirrorBankTxn,
  isKopoKopoRouted,
  postKopoKopoFee,
} from "./posting";
import { addLot, consumeFifo, stockOnHand } from "./inventory";
import { SYS } from "./coa";
import { nowISO, todayISO, fmtKES } from "./money";
import { getTaxDevice } from "./etims";
import { ETIMS_ENABLED } from "./features";
import { getUser } from "./supabase/server";

/** revalidatePath, but safe when called outside a Next request (scripts, tests). */
function revalidatePath(path: string, type?: "page" | "layout") {
  try {
    nextRevalidatePath(path, type);
  } catch {
    /* running outside Next request context */
  }
}

import { getOrg } from "@/lib/org";
import { notifyOrg } from "@/lib/notifications";
import { logAudit, logAuditMany } from "./audit";
import { buildBalanceAdjustmentLines } from "./account-balance-adjustments";
import {
  canApproveSpend,
  getApprovalRequestByToken,
  getApprovalRequestAnyState,
  isSpendApprovalType,
  markApprovalTokenUsed,
  sendSpendApprovalSms,
} from "./spend-approvals";

const DOC_MODULE: Record<string, "quotes" | "invoices" | "credit_notes" | "bills" | "purchase_orders" | "expenses"> = {
  quote: "quotes",
  invoice: "invoices",
  credit_note: "credit_notes",
  bill: "bills",
  purchase_order: "purchase_orders",
  expense: "expenses",
};

export type NumberKind = "invoice" | "quote" | "credit_note" | "purchase_order" | "payment";
const NUMBER_COLUMN: Record<NumberKind, string> = {
  invoice: "next_invoice_no",
  quote: "next_quote_no",
  credit_note: "next_credit_note_no",
  purchase_order: "next_po_no",
  payment: "next_payment_no",
};

/** Atomically claim the next number: one UPDATE ... RETURNING on only the
 *  counter being used. The old read-then-write-all-five version held the org
 *  row longer, and two concurrent saves could hand out the same number or
 *  roll back each other's counters. */
async function claimNumber(kind: NumberKind, runner: { execute: typeof db.execute }, orgId: number): Promise<string> {
  const col = sql.raw(NUMBER_COLUMN[kind]);
  const res: any = await runner.execute(
    sql`update org set ${col} = ${col} + 1 where id = ${orgId} returning ${col} - 1 as n, invoice_prefix`
  );
  const row = (Array.isArray(res) ? res[0] : res?.rows?.[0]) as { n: number; invoice_prefix: string } | undefined;
  if (!row) throw new Error("Organization not found");
  const prefix = kind === "invoice" ? row.invoice_prefix
    : kind === "quote" ? "QT-"
    : kind === "credit_note" ? "CN-"
    : kind === "purchase_order" ? "PO-"
    : "PMT-";
  return `${prefix}${String(Number(row.n)).padStart(4, "0")}`;
}

export async function nextNumber(kind: NumberKind): Promise<string> {
  const o = await getOrg();
  return claimNumber(kind, db, o.id);
}

async function nextNumberInTx(kind: NumberKind, tx: any): Promise<string> {
  return claimNumber(kind, tx, currentOrgId());
}

/* ---------------- Contacts & CRM ---------------- */

async function _saveContact(data: {
  id?: number;
  kind: string;
  displayName: string;
  companyName?: string;
  email?: string;
  phone?: string;
  kraPin?: string;
  address?: string;
  city?: string;
  notes?: string;
  isWithholdingAgent?: boolean;
  payoutDestinationType?: "phone" | "till" | "paybill" | null;
  payoutDestination?: string | null;
  payoutAccountNumber?: string | null;
  /** One or more customer groups. Required (>=1) for customers; ignored for vendors. */
  groupIds?: number[];
  source?: string | null;
  sourceDetail?: string | null;
  marketingCampaignId?: number | null;
  marketingConsent?: string | null;
  nextFollowUpAt?: string | null;
  assignedMemberId?: number | null;
}) {
  const orgId = currentOrgId();
  const o = await getOrg();
  if (data.marketingCampaignId) {
    const [mc] = await db.select({ id: marketingCampaigns.id }).from(marketingCampaigns)
      .where(and(eq(marketingCampaigns.orgId, orgId), eq(marketingCampaigns.id, data.marketingCampaignId))).limit(1);
    if (!mc) throw new Error("That marketing campaign no longer exists");
  }
  const consent = isConsent(data.marketingConsent) ? data.marketingConsent : undefined;
  // Stamp the consent date only when the consent actually changes.
  let consentChanged = !!consent && consent !== "unknown";
  if (consent && data.id) {
    const [prev] = await db.select({ c: contacts.marketingConsent }).from(contacts)
      .where(and(eq(contacts.orgId, orgId), eq(contacts.id, data.id))).limit(1);
    consentChanged = !!prev && prev.c !== consent;
  }
  const isCustomer = data.kind === "customer" || data.kind === "both";
  const isVendor = data.kind === "vendor" || data.kind === "both";

  // New vendors must capture payout details at creation — otherwise a bill
  // against them has no destination, and the admin approval link's "Pay" tap
  // silently fails and sends everyone back to the dashboard to enter payment
  // details manually. Only enforced on create so editing an unrelated field
  // on an existing vendor that predates this rule doesn't get blocked.
  if (isVendor && !data.id) {
    if (!data.payoutDestinationType) throw new Error("Select how this vendor gets paid (mobile number, till, or paybill)");
    if (!data.payoutDestination?.trim()) throw new Error("Enter the vendor's payout destination");
    if (data.payoutDestinationType === "paybill" && !data.payoutAccountNumber?.trim()) throw new Error("Enter the paybill account number");
  }

  // Groups apply to customers only; a vendor-only contact never carries any.
  let groupIds = isCustomer ? [...new Set((data.groupIds ?? []).filter(Boolean))] : [];
  if (isCustomer) {
    if (o.customerGroupsEnabled && groupIds.length === 0) throw new Error("Pick at least one customer group");
    if (groupIds.length > 0) {
      const valid = await db
        .select({ id: customerGroups.id })
        .from(customerGroups)
        .where(and(eq(customerGroups.orgId, orgId), inArray(customerGroups.id, groupIds)));
      if (valid.length !== groupIds.length) throw new Error("One of the chosen groups no longer exists");
    }
  }

  const values = {
    kind: data.kind,
    displayName: data.displayName,
    companyName: data.companyName,
    email: data.email,
    phone: data.phone,
    kraPin: data.kraPin,
    address: data.address,
    city: data.city,
    notes: data.notes,
    isWithholdingAgent: data.isWithholdingAgent,
    payoutDestinationType: data.payoutDestinationType || null,
    payoutDestination: data.payoutDestination || null,
    payoutAccountNumber: data.payoutAccountNumber || null,
    // Keep the legacy single-group column pointed at the first group for any
    // old read path; the membership table below is the source of truth.
    groupId: groupIds[0] ?? null,
    source: normalizeSource(data.source),
    sourceDetail: data.sourceDetail?.trim() || null,
    ...(data.marketingCampaignId !== undefined ? { marketingCampaignId: data.marketingCampaignId } : {}),
    ...(consent ? { marketingConsent: consent } : {}),
    ...(consentChanged ? { marketingConsentAt: nowISO() } : {}),
    nextFollowUpAt: data.nextFollowUpAt || null,
    assignedMemberId: data.assignedMemberId ?? null,
  };

  let contactId = data.id;
  if (data.id) {
    await db.update(contacts).set(values).where(and(eq(contacts.orgId, orgId), eq(contacts.id, data.id)));
  } else {
    const [created] = await db.insert(contacts).values({ orgId, ...values, createdAt: nowISO() }).returning();
    contactId = created.id;
  }

  // Replace memberships wholesale — simplest correct way to reconcile add/remove.
  await db.delete(contactGroupMemberships).where(and(eq(contactGroupMemberships.orgId, orgId), eq(contactGroupMemberships.contactId, contactId!)));
  if (groupIds.length > 0) {
    await db.insert(contactGroupMemberships).values(groupIds.map((gid) => ({ orgId, contactId: contactId!, groupId: gid })));
  }

  revalidatePath("/contacts");
  if (data.id) revalidatePath(`/contacts/${data.id}`);
}

async function _addActivity(contactId: number, kind: string, content: string) {
  await db
    .insert(activities)
    .values({ orgId: currentOrgId(), contactId, kind, content, date: todayISO(), createdAt: nowISO() });
  revalidatePath(`/contacts/${contactId}`);
}

async function _saveDeal(data: {
  id?: number;
  contactId: number;
  title: string;
  amountCents: number;
  stage: string;
  expectedClose?: string;
  notes?: string;
}) {
  if (data.id) {
    await db
      .update(deals)
      .set({ ...data, id: undefined, updatedAt: nowISO() })
      .where(and(eq(deals.orgId, currentOrgId()), eq(deals.id, data.id)));
  } else {
    await db.insert(deals).values({ orgId: currentOrgId(), ...data, createdAt: nowISO(), updatedAt: nowISO() });
  }
  revalidatePath("/pipeline");
}

async function validateItemGroup(orgId: number, itemGroupId: number | null | undefined, kind?: string) {
  const o = await getOrg();
  const groupId = itemGroupId ?? null;

  // A group is only required when the org has groups enabled AND this
  // item's type says group is mandatory. An unrecognized/missing type
  // (shouldn't normally happen — the form only offers real types) falls
  // back to "mandatory", the org-level default, rather than silently
  // waiving the requirement.
  let groupMandatory = true;
  if (kind) {
    const [t] = await db
      .select({ isGroupMandatory: itemTypes.isGroupMandatory })
      .from(itemTypes)
      .where(and(eq(itemTypes.orgId, orgId), eq(itemTypes.name, kind)))
      .limit(1);
    if (t) groupMandatory = t.isGroupMandatory;
  }

  if (o.itemGroupsEnabled && groupMandatory && !groupId) {
    throw new Error("Pick an item group");
  }
  if (groupId) {
    const [group] = await db
      .select({ id: itemGroups.id, appliesTo: itemGroups.appliesTo, name: itemGroups.name })
      .from(itemGroups)
      .where(and(eq(itemGroups.orgId, orgId), eq(itemGroups.id, groupId)))
      .limit(1);
    if (!group) throw new Error("The chosen item group no longer exists");
    if (kind && group.appliesTo !== "both" && group.appliesTo !== kind) {
      throw new Error(`"${group.name}" is a ${group.appliesTo}-only group and can't be used for a ${kind} item`);
    }
  }
  return groupId;
}

async function _moveDealStage(dealId: number, stage: string) {
  await db.update(deals).set({ stage, updatedAt: nowISO() }).where(and(eq(deals.orgId, currentOrgId()), eq(deals.id, dealId)));
  revalidatePath("/pipeline");
}

/* ---------------- Invoice & Billable Expenses Combination ---------------- */

export async function getInvoiceWithBillableExpenses(docId: number, orgId: number) {
  const [doc] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.orgId, orgId), eq(documents.id, docId)))
    .limit(1);

  if (!doc) return null;

  const lineRows = await db
    .select({ line: documentLines, itemName: items.name })
    .from(documentLines)
    .leftJoin(items, eq(documentLines.itemId, items.id))
    .where(and(eq(documentLines.orgId, orgId), eq(documentLines.documentId, docId)))
    .orderBy(documentLines.position);

  const baseLines = lineRows.map((r) => ({ ...r.line, itemName: r.itemName }));

  if (doc.type !== "invoice") {
    return { doc, lines: baseLines };
  }

  // Find linked expenses/bills for this invoice
  const linkedExpenses = await db
    .select()
    .from(documents)
    .where(
      and(
        eq(documents.orgId, orgId),
        eq(documents.relatedInvoiceId, docId),
        eq(documents.isBillable, true)
      )
    );

  if (linkedExpenses.length === 0) {
    return { doc, lines: baseLines };
  }

  // Get line descriptions for linked expenses
  const expenseIds = linkedExpenses.map((e) => e.id);
  const expenseLines = await db
    .select({ line: documentLines })
    .from(documentLines)
    .where(and(eq(documentLines.orgId, orgId), inArray(documentLines.documentId, expenseIds)));

  const expLinesMap = new Map<number, string[]>();
  for (const el of expenseLines) {
    const arr = expLinesMap.get(el.line.documentId) || [];
    if (el.line.description) arr.push(el.line.description);
    expLinesMap.set(el.line.documentId, arr);
  }

  let additionalSubtotalCents = 0;
  const billableLines = linkedExpenses.map((exp) => {
    const lineDescs = expLinesMap.get(exp.id) || [];
    const expDetail = lineDescs.join("; ") || exp.notes || "Out-of-pocket expense";
    const fullDesc = `Billable Expense (${exp.number}): ${expDetail}`;
    additionalSubtotalCents += exp.totalCents;

    return {
      id: -exp.id,
      orgId,
      documentId: docId,
      itemId: null,
      itemName: "Billable Expense",
      description: fullDesc,
      qty: 1,
      unitPriceCents: exp.totalCents,
      discountPct: 0,
      taxClass: "D_NONVAT",
      taxRateBp: 0,
      netCents: exp.totalCents,
      taxCents: 0,
      grossCents: exp.totalCents,
      customColumnValue: null,
      billedQty: 0,
      isHeading: false,
    };
  });

  const combinedDoc = {
    ...doc,
    subtotalCents: doc.subtotalCents + additionalSubtotalCents,
    totalCents: doc.totalCents + additionalSubtotalCents,
  };

  return {
    doc: combinedDoc,
    lines: [...baseLines, ...billableLines],
  };
}

/* ---------------- Items ---------------- */

async function _saveItem(data: {
  id?: number;
  kind: string;
  itemGroupId?: number | null;
  name: string;
  sku?: string;
  unit: string;
  description?: string;
  salePriceCents: number;
  purchaseCostCents: number;
  taxClass: string;
  trackInventory: boolean;
  reorderLevel: number;
  openingQty?: number;
  openingUnitCostCents?: number;
  measurementType?: "length" | "area" | null;
  /** Default expense/COGS category for this item's bill/expense/PO lines —
   *  auto-fills the line's category when the item is picked, so staff
   *  aren't left staring at "pick a category" for something the item
   *  itself already knows the answer to every single time it's bought. */
  purchaseAccountId?: number | null;
}) {
  const orgId = currentOrgId();
  const itemGroupId = await validateItemGroup(orgId, data.itemGroupId, data.kind);

  // Defense-in-depth: the UI constrains these, but the action itself shouldn't
  // trust client input — a negative price/cost would post reversed debit/credit
  // amounts to the ledger, and an invalid tax class would silently fall through
  // TAX_CLASSES lookups elsewhere.
  data.salePriceCents = Math.max(0, Math.round(data.salePriceCents));
  data.purchaseCostCents = Math.max(0, Math.round(data.purchaseCostCents));
  data.reorderLevel = Math.max(0, data.reorderLevel);
  if (!(data.taxClass in TAX_CLASSES)) data.taxClass = "B16";

  // SKU uniqueness (per org) — a duplicate SKU corrupts SKU-based lookups/reports.
  const sku = data.sku?.trim() || null;
  data.sku = sku ?? undefined;
  if (sku) {
    const dupeConds = [eq(items.orgId, orgId), eq(items.sku, sku)];
    if (data.id) dupeConds.push(ne(items.id, data.id));
    const [dupe] = await db.select({ id: items.id }).from(items).where(and(...dupeConds)).limit(1);
    if (dupe) throw new Error(`SKU "${sku}" is already used by another item`);
  }

  if (data.id) {
    const [existing] = await db.select().from(items).where(and(eq(items.orgId, orgId), eq(items.id, data.id))).limit(1);
    if (existing && existing.trackInventory !== data.trackInventory) {
      // Turning tracking OFF while units are on hand would silently drop
      // that stock from every valuation/aging report, so that's still
      // blocked. Turning tracking ON is safe to allow outright: an item
      // that's never been tracked has no FIFO lots, so onHand is always 0 —
      // there's nothing to lose. The item just starts showing a "Stock
      // Adjust" control (ItemsTable.tsx) to record what's actually on hand.
      if (existing.trackInventory && !data.trackInventory) {
        const onHand = await stockOnHand(data.id);
        if (onHand !== 0) {
          throw new Error(`Can't stop tracking inventory while ${onHand} units are still on hand — adjust stock to zero first`);
        }
      }
    }
  }

  const [salesAcc] = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.orgId, currentOrgId()), eq(accounts.code, SYS.SALES)))
    .limit(1);
  let itemId = data.id;
  if (data.id) {
    await db
      .update(items)
      .set({
        kind: data.kind,
        itemGroupId,
        name: data.name,
        sku: data.sku,
        unit: data.unit,
        description: data.description,
        salePriceCents: data.salePriceCents,
        purchaseCostCents: data.purchaseCostCents,
        taxClass: data.taxClass,
        trackInventory: data.trackInventory,
        reorderLevel: data.reorderLevel,
        measurementType: data.measurementType || null,
        purchaseAccountId: data.purchaseAccountId || null,
      })
      .where(and(eq(items.orgId, currentOrgId()), eq(items.id, data.id)));
  } else {
    const [created] = await db
      .insert(items)
      .values({ orgId: currentOrgId(),
        kind: data.kind,
        itemGroupId,
        name: data.name,
        sku: data.sku,
        unit: data.unit,
        description: data.description,
        salePriceCents: data.salePriceCents,
        purchaseCostCents: data.purchaseCostCents,
        taxClass: data.taxClass,
        trackInventory: data.trackInventory,
        reorderLevel: data.reorderLevel,
        measurementType: data.measurementType || null,
        purchaseAccountId: data.purchaseAccountId || null,
        salesAccountId: salesAcc?.id,
      })
      .returning();
    itemId = created.id;
    // Opening stock: FIFO lot + journal (DR Inventory, CR Opening Balance)
    if (data.trackInventory && (data.openingQty ?? 0) > 0) {
      const qty = data.openingQty!;
      const cost = data.openingUnitCostCents ?? data.purchaseCostCents;
      await addLot({ itemId: created.id, date: todayISO(), qty, unitCostCents: cost, sourceType: "opening" });
      const value = Math.round(qty * cost);
      if (value > 0) {
        await postEntry({
          date: todayISO(),
          memo: `Opening stock — ${data.name}`,
          sourceType: "opening_stock",
          sourceId: created.id,
          lines: [
            { accountId: await acct(SYS.INVENTORY), debitCents: value },
            { accountId: await acct(SYS.OPENING_BALANCE), creditCents: value },
          ],
        });
      }
    }
  }
  revalidatePath("/items");
  return itemId!;
}

async function _adjustStock(itemId: number, qtyDelta: number, unitCostCents: number, reason: string, reasonType?: "shrinkage" | "used_in_production") {
  const value = Math.round(Math.abs(qtyDelta) * unitCostCents);
  if (qtyDelta > 0) {
    await addLot({ itemId, date: todayISO(), qty: qtyDelta, unitCostCents, sourceType: "adjustment" });
    // Only post a journal when there's a value to move — a qty-only adjustment
    // (no cost) still tracks stock but has zero ledger effect.
    if (value > 0) {
      await postEntry({
        date: todayISO(),
        memo: `Stock adjustment (+): ${reason}`,
        sourceType: "inventory_adjustment",
        sourceId: itemId,
        lines: [
          { accountId: await acct(SYS.INVENTORY), debitCents: value },
          { accountId: await acct(SYS.INVENTORY_ADJ), creditCents: value },
        ],
      });
    }
  } else if (qtyDelta < 0) {
    const cogs = await consumeFifo(itemId, -qtyDelta);
    if (cogs > 0) {
      // "used_in_production" — material consumed to fulfill a custom job whose
      // sale was invoiced as a generic labor/service line with no item link,
      // so FIFO never auto-consumed it at invoice time. That's a real cost of
      // the sale and belongs in COGS, not Inventory Adjustments (which is
      // meant for shrinkage/damage/count corrections — mixing the two would
      // misstate both). Defaults to shrinkage for backward compatibility with
      // existing callers.
      const debitAccount = reasonType === "used_in_production" ? SYS.COGS : SYS.INVENTORY_ADJ;
      await postEntry({
        date: todayISO(),
        memo: `Stock adjustment (−): ${reason}`,
        sourceType: "inventory_adjustment",
        sourceId: itemId,
        lines: [
          { accountId: await acct(debitAccount), debitCents: cogs },
          { accountId: await acct(SYS.INVENTORY), creditCents: cogs },
        ],
      });
    }
  }
  revalidatePath("/items");
}

/* ---------------- Documents ---------------- */

export interface DocLineInput {
  itemId?: number | null;
  description: string;
  qty: number;
  unitPriceCents: number;
  discountPct: number;
  taxClass: TaxClass;
  accountId?: number | null;
  customColumnValue?: string | null;
  costCenterId?: number | null;
  warehouseId?: number | null;
  /** Section heading row — see documentLines.isHeading in schema.ts. */
  isHeading?: boolean;
}

/** Validates a document's marketing tags against this org and returns the
 *  columns to write. Promo codes apply to invoices only; a code that belongs
 *  to a campaign credits that campaign when none was picked. Fields left
 *  undefined by the caller are left untouched. */
async function resolveMarketingTags(
  type: string,
  campaignId: number | null | undefined,
  promoId: number | null | undefined,
): Promise<{ marketingCampaignId?: number | null; promoCodeId?: number | null }> {
  const out: { marketingCampaignId?: number | null; promoCodeId?: number | null } = {};
  const taggable = type === "invoice" || type === "bill" || type === "expense";
  if (!taggable) return out;
  const orgId = currentOrgId();
  if (promoId !== undefined) {
    if (type !== "invoice" || !promoId) out.promoCodeId = null;
    else {
      const [pc] = await db.select({ id: promoCodes.id, campaignId: promoCodes.marketingCampaignId }).from(promoCodes)
        .where(and(eq(promoCodes.orgId, orgId), eq(promoCodes.id, promoId))).limit(1);
      if (!pc) throw new Error("That promo code no longer exists");
      out.promoCodeId = pc.id;
      if (!campaignId && pc.campaignId) campaignId = pc.campaignId;
    }
  }
  if (campaignId !== undefined) {
    if (!campaignId) out.marketingCampaignId = null;
    else {
      const [mc] = await db.select({ id: marketingCampaigns.id }).from(marketingCampaigns)
        .where(and(eq(marketingCampaigns.orgId, orgId), eq(marketingCampaigns.id, campaignId))).limit(1);
      if (!mc) throw new Error("That marketing campaign no longer exists");
      out.marketingCampaignId = mc.id;
    }
  }
  return out;
}

/** Re-tag an invoice, bill or expense with a campaign / promo code at any
 *  status. These are reporting tags only: nothing is reposted. */
export async function setDocumentMarketingAction(
  docId: number,
  tags: { marketingCampaignId: number | null; promoCodeId?: number | null },
): Promise<{ success?: true; error?: string }> {
  try {
    return await withOrg(async () => {
      const [doc] = await db.select({ id: documents.id, type: documents.type, number: documents.number }).from(documents)
        .where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, docId))).limit(1);
      if (!doc) throw new Error("Document not found");
      const perm = doc.type === "invoice" ? "invoices" : doc.type === "bill" ? "bills" : doc.type === "expense" ? "expenses" : null;
      if (!perm) throw new Error("Only invoices, bills and expenses can be tagged");
      const access = await getAccess();
      if (!access?.perms.has(perm)) throw new Error("You don't have access to change this document");
      await assertNotDemoGuest("change marketing tags");
      const fields = await resolveMarketingTags(doc.type, tags.marketingCampaignId, doc.type === "invoice" ? tags.promoCodeId ?? null : undefined);
      await db.update(documents).set(fields).where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, docId)));
      await logAudit({ action: "update", module: DOC_MODULE[doc.type as keyof typeof DOC_MODULE], recordId: docId, recordLabel: doc.number, detail: "Marketing tags changed" });
      revalidatePath("/marketing");
      return { success: true as const };
    }, { requireWrite: true });
  } catch (e: any) {
    return { error: e?.message || "Could not save the marketing tags" };
  }
}

async function _saveDocument(data: {
  id?: number;
  type: "quote" | "invoice" | "credit_note" | "bill" | "purchase_order" | "expense";
  contactId?: number | null;
  date: string;
  dueDate?: string | null;
  taxInclusive: boolean;
  notes?: string;
  billNumber?: string; // vendor's own number for bills
  paidFromBankAccountId?: number | null;
  /** Bills only — where the vendor gets paid, captured up front so a remote
   *  (no-login SMS link) approval can also pay it immediately. */
  payoutDestination?: string | null;
  payoutDestinationType?: "phone" | "till" | "paybill" | null;
  payoutAccountNumber?: string | null;
  /** Expense/bill cost attribution — the customer the cost was incurred for. */
  customerContactId?: number | null;
  /** Invoice this cost was rebilled on. Must belong to customerContactId. */
  relatedInvoiceId?: number | null;
  isBillable?: boolean;
  assignedMemberIds?: number[];
  isTemplate?: boolean;
  saveAsTemplate?: boolean;
  createdByName?: string;
  createdByRole?: string;
  createdByMemberId?: number | null;
  /** Credit notes only — the invoice this credit note is against, tagged
   *  for lineage (same field _createCreditNoteFromInvoice sets when it
   *  copies an invoice's lines wholesale) even when the credit note is
   *  built freehand for a partial amount instead. Only applied on create. */
  sourceInvoiceId?: number;
  /** Discount on the whole document (percent or fixed), on top of line discounts. */
  discount?: DocumentDiscount | null;
  /** Display currency (sales documents). For a foreign one, line prices and
   *  a fixed discount arrive in that currency and are converted at fxRate. */
  currency?: string;
  fxRate?: number;
  /** Marketing attribution (invoices, bills, expenses): campaign and promo code. */
  marketingCampaignId?: number | null;
  promoCodeId?: number | null;
  lines: DocLineInput[];
}): Promise<number> {
  const marketingFields = await resolveMarketingTags(data.type, data.marketingCampaignId, data.promoCodeId);
  // Foreign currency: keep the typed prices for display, convert everything
  // to KES for the books before anything else sees the lines.
  const isSaleDoc = data.type === "invoice" || data.type === "quote" || data.type === "credit_note";
  const currency = isSaleDoc && data.currency && isForeign(data.currency) ? data.currency : "KES";
  const fxRate = currency === "KES" ? 1 : Number(data.fxRate);
  if (currency !== "KES" && !(fxRate > 0)) throw new Error(`Enter the exchange rate (KSh per 1 ${currency})`);
  const fxPrices = data.lines.map((l) => (currency === "KES" ? null : l.unitPriceCents));
  if (currency !== "KES") {
    data = {
      ...data,
      lines: data.lines.map((l) => ({ ...l, unitPriceCents: toKesCents(l.unitPriceCents, fxRate) })),
      discount: data.discount?.type === "fixed" ? { type: "fixed", value: toKesCents(data.discount.value, fxRate) } : data.discount,
    };
  }
  // Cost attribution only applies to money going out. Silently drop it on sales
  // documents so a stale client payload can't write a nonsensical link.
  if (data.type !== "expense" && data.type !== "bill") {
    data.customerContactId = null;
    data.relatedInvoiceId = null;
    data.isBillable = false;
  }
  if (data.relatedInvoiceId && !data.customerContactId) {
    throw new Error("Pick the customer before linking an invoice");
  }
  if (data.relatedInvoiceId) {
    // Never trust the client's pairing — verify the invoice is ours, is an
    // invoice, and actually belongs to the customer being tagged.
    const [inv] = await db
      .select({ id: documents.id, contactId: documents.contactId, type: documents.type })
      .from(documents)
      .where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, data.relatedInvoiceId)))
      .limit(1);
    if (!inv || inv.type !== "invoice") throw new Error("Linked invoice not found");
    if (inv.contactId !== data.customerContactId) {
      throw new Error("That invoice belongs to a different customer");
    }
  }

  if (data.discount) {
    const { type, value } = data.discount;
    if (type !== "percent" && type !== "fixed") throw new Error("Pick a percentage or a fixed amount for the discount");
    if (!Number.isFinite(value) || value < 0) throw new Error("The discount can't be negative");
    if (type === "percent" && value > 100) throw new Error("A percentage discount can't be more than 100%");
  }
  const totals = computeDocument(
    data.lines.map((l) => ({
      qty: l.qty,
      unitPriceCents: l.unitPriceCents,
      discountPct: l.discountPct,
      taxClass: l.taxClass,
    })),
    data.taxInclusive,
    data.discount
  );
  const currencyFields = { currency, fxRate };
  const discountFields = {
    discountType: totals.documentDiscountCents > 0 ? data.discount!.type : null,
    discountValue: totals.documentDiscountCents > 0 ? data.discount!.value : 0,
    discountCents: totals.documentDiscountCents,
  };

  // Editing an issued (non-draft) invoice: previously hard-blocked outright.
  // Now permitted — gated by org.restrictIssuedInvoiceEdit/issuedInvoiceEditRoles
  // — but only while it's still "open" and has zero payments applied; anything
  // with money against it or a reconciled bank entry stays void-and-reissue
  // only, same as before. Reverses the existing posting and FIFO consumption
  // up front (before lines are overwritten below), then re-posts fresh after
  // the transaction commits.
  let repostInvoiceId: number | null = null;
  if (data.id) {
    const [existingPre] = await db.select().from(documents).where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, data.id))).limit(1);
    if (existingPre && existingPre.type === "invoice" && existingPre.status !== "draft") {
      if (existingPre.status !== "open" || existingPre.paidCents > 0) {
        throw new Error("Only an open, unpaid issued invoice can be edited — void and reissue for anything else");
      }
      if (ETIMS_ENABLED) {
        throw new Error("Issued invoices can't be edited once fiscally signed — void and reissue instead");
      }
      const editAccess = await getAccess();
      const editOrg = await getOrg();
      if (!canEditIssuedInvoice(editAccess, editOrg)) {
        throw new Error("You don't have permission to edit issued invoices");
      }
      if (existingPre.journalEntryId) {
        const [mirrored] = await db
          .select({ reconciliationId: bankTransactions.reconciliationId })
          .from(bankTransactions)
          .where(and(eq(bankTransactions.orgId, currentOrgId()), eq(bankTransactions.journalEntryId, existingPre.journalEntryId)))
          .limit(1);
        if (mirrored?.reconciliationId) {
          throw new Error("This invoice's bank entry has already been reconciled — void and reissue instead");
        }
        // Dated at the original invoice's own date, not today — the repost
        // a few lines down already uses the invoice's date (data.date), so
        // reversing at that same date makes the two net to zero within the
        // period the revenue was actually recognized, leaving only the net
        // effect of the edit. Reversing "today" instead (the edit date, as
        // this did before) left a naked debit sitting in whatever period the
        // edit happened to occur in, with no offsetting credit there —
        // making that period's income deeply negative while double-counting
        // the original revenue in the invoice's own period.
        await reverseEntry(existingPre.journalEntryId, existingPre.date, `Reversed for edit: ${existingPre.number}`);
      }
      const oldLines = await db.select().from(documentLines).where(eq(documentLines.documentId, data.id));
      for (const l of oldLines) {
        if (l.itemId && l.cogsCents && l.qty > 0) {
          await addLot({
            itemId: l.itemId,
            date: todayISO(),
            qty: l.qty,
            unitCostCents: Math.round(l.cogsCents / l.qty),
            sourceType: "adjustment",
            sourceId: data.id,
            warehouseId: l.warehouseId ?? undefined,
          });
        }
      }
      await db.update(documents).set({ status: "draft" }).where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, data.id)));
      repostInvoiceId = data.id;
    }
  }

  // Editing a recorded (posted) bill before it's paid — e.g. the vendor
  // delivers more goods later in the day. Same shape as the issued-invoice
  // edit above: reverse the posting and this bill's stock receipt up front,
  // save the new lines as a draft, then re-post (or send back for approval)
  // once the transaction commits. Anything with money against it, or queued
  // in a payment run, stays void-and-recreate only.
  let repostBillId: number | null = null;
  if (data.id) {
    const [existingBill] = await db.select().from(documents).where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, data.id))).limit(1);
    if (existingBill && existingBill.type === "bill" && existingBill.status !== "draft" && existingBill.status !== "pending_approval") {
      if (existingBill.status !== "open" || existingBill.paidCents > 0 || existingBill.creditedCents > 0) {
        throw new Error("Only a bill that hasn't been paid yet can be edited — this one already has a payment against it");
      }
      const [queued] = await db
        .select({ id: paymentRunItems.id })
        .from(paymentRunItems)
        .innerJoin(paymentRuns, eq(paymentRuns.id, paymentRunItems.runId))
        .where(and(eq(paymentRunItems.orgId, currentOrgId()), eq(paymentRunItems.billId, data.id), ne(paymentRuns.status, "posted")))
        .limit(1);
      if (queued) throw new Error("This bill is in a payment run — remove it from the run before editing");
      if (existingBill.journalEntryId) {
        // Reversed at the bill's own date so the original and the repost net
        // out inside the same period (see the invoice edit above).
        await reverseEntry(existingBill.journalEntryId, existingBill.date, `Reversed for edit: ${existingBill.number}`);
      }
      // Undo this bill's stock receipt. If none of it has been sold yet
      // (the usual same-day case) remove its own lots exactly; otherwise
      // take the quantities back out FIFO, the same way voiding a bill does.
      const lots = await db
        .select()
        .from(stockLots)
        .where(and(eq(stockLots.orgId, currentOrgId()), eq(stockLots.sourceType, "bill"), eq(stockLots.sourceId, data.id)));
      if (lots.every((l) => l.remainingQty === l.qty)) {
        if (lots.length) await db.delete(stockLots).where(and(eq(stockLots.orgId, currentOrgId()), inArray(stockLots.id, lots.map((l) => l.id))));
      } else {
        const oldLines = await db.select().from(documentLines).where(eq(documentLines.documentId, data.id));
        const trackedIds = new Set(lots.map((l) => l.itemId));
        for (const l of oldLines) {
          if (l.itemId && trackedIds.has(l.itemId) && l.qty > 0) await consumeFifo(l.itemId, l.qty, l.warehouseId ?? undefined);
        }
      }
      await db
        .update(documents)
        .set({ status: "draft", journalEntryId: null })
        .where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, data.id)));
      repostBillId = data.id;
    }
  }

  const saveTx = () => db.transaction(async (tx) => {
    let savedDocId: number;
    if (data.id) {
      const [existing] = await tx.select().from(documents).where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, data.id))).limit(1);
      if (!existing) throw new Error("Document not found");
      const newStatus = existing.status;
      if (existing.type === "quote") {
        if (existing.status !== "draft" && existing.status !== "open") throw new Error("Only draft or open quotes can be edited");
      } else if (existing.type === "invoice") {
        if (existing.status !== "draft") throw new Error("Issued invoices can't be edited — void and reissue instead");
      } else if (existing.type === "bill") {
        // Recorded-but-unpaid bills were already moved back to draft above.
        if (existing.status !== "draft" && existing.status !== "pending_approval") throw new Error("Only a bill that hasn't been paid yet can be edited");
      } else if (existing.type === "purchase_order") {
        if (existing.status !== "draft" && existing.status !== "open") throw new Error("Only a purchase order that hasn't been billed yet can be edited");
        if (existing.status === "open") {
          // Lines are replaced wholesale below, which would wipe billedQty —
          // so a PO can only change while nothing on it has been billed.
          const [billed] = await tx
            .select({ id: documentLines.id })
            .from(documentLines)
            .where(and(eq(documentLines.documentId, existing.id), sql`${documentLines.billedQty} > 0`))
            .limit(1);
          if (billed) throw new Error("Part of this purchase order is already billed — raise a new PO for the extra items");
        }
      } else {
        if (existing.status !== "draft") throw new Error("Only drafts can be edited");
      }
      await tx
        .update(documents)
        .set({
          status: newStatus,
          contactId: data.contactId,
          date: data.date,
          dueDate: data.dueDate,
          taxInclusive: data.taxInclusive,
          notes: data.notes,
          subtotalCents: totals.subtotalCents,
          taxCents: totals.taxCents,
          totalCents: totals.totalCents,
          ...discountFields,
          ...currencyFields,
          isTemplate: data.isTemplate || false,
          paidFromBankAccountId: data.paidFromBankAccountId,
          customerContactId: data.customerContactId ?? null,
          relatedInvoiceId: data.relatedInvoiceId ?? null,
          isBillable: data.isBillable ?? false,
          payoutDestination: data.payoutDestination ?? null,
          payoutDestinationType: data.payoutDestinationType ?? null,
          payoutAccountNumber: data.payoutAccountNumber ?? null,
          ...marketingFields,
          // The vendor's own bill number can be corrected while editing.
          ...((existing.type === "bill" || existing.type === "expense") && data.billNumber?.trim() ? { number: data.billNumber.trim() } : {}),
        })
        .where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, data.id)));
      await tx.delete(documentLines).where(eq(documentLines.documentId, data.id));
      savedDocId = data.id;
    } else {
      const number =
        data.type === "bill" || data.type === "expense"
          ? data.billNumber || `${data.type === "bill" ? "BILL" : "EXP"}-${Date.now().toString(36).toUpperCase()}`
          : await nextNumberInTx(data.type as NumberKind, tx);
      const [created] = await tx
        .insert(documents)
        .values({ orgId: currentOrgId(),
          type: data.type,
          number,
          contactId: data.contactId,
          date: data.date,
          dueDate: data.dueDate,
          taxInclusive: data.taxInclusive,
          isTemplate: data.isTemplate || false,
          notes: data.notes,
          subtotalCents: totals.subtotalCents,
          taxCents: totals.taxCents,
          totalCents: totals.totalCents,
          ...discountFields,
          ...currencyFields,
          paidFromBankAccountId: data.paidFromBankAccountId,
          customerContactId: data.customerContactId ?? null,
          relatedInvoiceId: data.relatedInvoiceId ?? null,
          isBillable: data.isBillable ?? false,
          payoutDestination: data.payoutDestination ?? null,
          payoutDestinationType: data.payoutDestinationType ?? null,
          payoutAccountNumber: data.payoutAccountNumber ?? null,
          ...marketingFields,
          createdByName: data.createdByName,
          createdByRole: data.createdByRole,
          createdByMemberId: data.createdByMemberId ?? null,
          createdAt: nowISO(),
        })
        .returning();
      savedDocId = created.id;
    }

    await tx.insert(documentLines).values(
      data.lines.map((l, i) => {
        const t = totals.lines[i];
        return {
          orgId: currentOrgId(),
          documentId: savedDocId,
          itemId: l.itemId,
          description: l.description,
          qty: l.qty,
          unitPriceCents: l.unitPriceCents,
          discountPct: l.discountPct,
          taxClass: l.taxClass,
          taxRateBp: t.taxRateBp,
          netCents: t.netCents,
          taxCents: t.taxCents,
          grossCents: t.grossCents,
          accountId: l.accountId,
          position: i,
          customColumnValue: l.customColumnValue || null,
          costCenterId: l.costCenterId || null,
          warehouseId: l.warehouseId || null,
          isHeading: l.isHeading ?? false,
          fxUnitPriceCents: fxPrices[i],
        };
      })
    );

    if (data.assignedMemberIds) {
      const orgId = currentOrgId();
      await tx.delete(documentAssignments).where(and(eq(documentAssignments.orgId, orgId), eq(documentAssignments.documentId, savedDocId)));
      if (data.assignedMemberIds.length > 0) {
        await tx.insert(documentAssignments).values(
          data.assignedMemberIds.map((memberId) => ({
            orgId,
            documentId: savedDocId,
            memberId,
            createdAt: nowISO(),
          }))
        );

        const assignmentPath: Record<string, string> = {
          quote: "sales/quotes",
          invoice: "sales/invoices",
          credit_note: "sales/credit-notes",
          bill: "purchases/bills",
          expense: "purchases/expenses",
          purchase_order: "purchases/orders",
        };
        await tx.insert(notifications).values(
          data.assignedMemberIds.map((memberId) => ({
            orgId,
            memberId,
            title: "New Assignment",
            body: `You have been assigned to ${data.type} #${savedDocId}`,
            link: `/${assignmentPath[data.type] || "sales/invoices"}/${savedDocId}`,
            createdAt: nowISO(),
          }))
        );
      }
    }

    if (!data.id && data.type === "credit_note" && data.sourceInvoiceId) {
      await tx
        .update(documents)
        .set({ sourceDocId: data.sourceInvoiceId })
        .where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, savedDocId)));
    }

    return savedDocId;
  });
  let docId: number;
  try {
    docId = await saveTx();
  } catch (e) {
    // The bill's posting was already reversed above; put it back exactly as
    // it was (the transaction rolled back, so its old lines are untouched).
    if (repostBillId) await postBill(repostBillId);
    throw e;
  }

  if (repostInvoiceId) {
    // postInvoice sets status back to "open" itself once the fresh entry posts.
    await postInvoice(repostInvoiceId);
  }
  if (repostBillId) {
    // With approvals on, a changed amount needs approving again unless the
    // person editing could approve it themselves.
    const o = await getOrg();
    const editor = await getAccess();
    const [{ totalCents }] = await db.select({ totalCents: documents.totalCents }).from(documents).where(eq(documents.id, repostBillId)).limit(1);
    const selfApproves =
      !!editor?.perms.has("accountant") && canApproveSpend({ access: editor, totalCents, accountantApprovalLimitCents: o.accountantApprovalLimitCents });
    if (o.requireBillApproval && !selfApproves) {
      const [b] = await db
        .update(documents)
        .set({ status: "pending_approval", approvalNote: null })
        .where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, repostBillId)))
        .returning({ number: documents.number });
      await notifyOrg(currentOrgId(), ["admin", "accountant"], "Edited bill awaiting approval", `${b.number} (${fmtKES(totalCents)}) was changed and needs approval again before it posts.`, `/purchases/bills/${repostBillId}`);
      await sendSpendApprovalSms(repostBillId).catch(() => null);
    } else {
      await postBill(repostBillId); // sets status back to "open"
    }
  }

  revalidatePath("/sales");
  revalidatePath("/purchases");

  if (data.saveAsTemplate) {
    await _saveDocument({
      ...data,
      id: undefined, // Create a new record
      isTemplate: true,
      saveAsTemplate: false, // Prevent infinite loop
    });
  }

  return docId;
}

/** Issue (post) a draft document. For invoices this also signs via the tax device. */
async function _issueDocument(docId: number) {
  const orgId = currentOrgId();
  // Atomic claim: flips status off "draft" only for the request that gets there
  // first, so two concurrent "Issue" clicks can't both pass the check and both
  // post a journal entry (and, for stocked items, both draw down FIFO stock).
  const [claimed] = await db
    .update(documents)
    .set({ status: "issuing" })
    .where(and(eq(documents.orgId, orgId), eq(documents.id, docId), eq(documents.status, "draft")))
    .returning();
  if (!claimed) throw new Error("Already issued");
  const doc = claimed;

  try {
    await _issueClaimedDocument(doc);
  } catch (e) {
    // Release the claim so the document isn't stuck mid-issue after a failed post.
    await db.update(documents).set({ status: "draft" }).where(and(eq(documents.orgId, orgId), eq(documents.id, docId), eq(documents.status, "issuing")));
    throw e;
  }
}

async function _issueClaimedDocument(doc: typeof documents.$inferSelect) {
  const docId = doc.id;
  switch (doc.type) {
    case "invoice": {
      // KRA eTIMS signing — gated behind ETIMS_ENABLED (off until a real
      // OSCU/reseller integration is in place). When off, no CU number/QR is
      // generated and the eTIMS blocks on views/PDFs stay hidden. See
      // src/lib/features.ts and src/lib/etims.ts — nothing is removed.
      // Never sign with KRA for the public demo company.
      if (ETIMS_ENABLED && !isDemoOrg(currentOrgId())) {
        const o = await getOrg();
        const buyer = doc.contactId
          ? (await db.select().from(contacts).where(and(eq(contacts.orgId, currentOrgId()), eq(contacts.id, doc.contactId))).limit(1))[0]
          : null;
        const device = getTaxDevice(o.cuSerial);
        const signed = device.sign({
          sellerPin: o.kraPin ?? "P000000000X",
          buyerPin: buyer?.kraPin,
          invoiceNumber: doc.number,
          totalCents: doc.totalCents,
          taxCents: doc.taxCents,
          dateISO: doc.date,
        });
        await db
          .update(documents)
          .set({ cuInvoiceNumber: signed.cuInvoiceNumber, cuSerial: signed.cuSerial, qrUrl: signed.qrUrl })
          .where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, docId)));
      }
      await postInvoice(docId);
      break;
    }
    case "credit_note":
      await postCreditNote(docId);
      break;
    case "bill": {
      const o = await getOrg();
      if (o.requireBillApproval) {
        await db.update(documents).set({ status: "pending_approval", approvalNote: null }).where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, docId)));
        await notifyOrg(currentOrgId(), ["admin", "accountant"], "Bill awaiting approval", `${doc.number} (${fmtKES(doc.totalCents)}) needs approval before it posts.`, `/purchases/bills/${docId}`);
        await sendSpendApprovalSms(docId).catch(() => null);
        break;
      }
      await postBill(docId);
      break;
    }
    case "expense":
      if ((await getOrg()).requireBillApproval) {
        await db.update(documents).set({ status: "pending_approval", approvalNote: null }).where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, docId)));
        await notifyOrg(currentOrgId(), ["admin", "accountant"], "Expense awaiting approval", `${doc.number} (${fmtKES(doc.totalCents)}) needs approval before it posts.`, `/purchases/expenses/${docId}`);
        await sendSpendApprovalSms(docId).catch(() => null);
        break;
      }
      await postExpense(docId);
      break;
    case "quote":
      await db.update(documents).set({ status: "open" }).where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, docId)));
      break;
    case "purchase_order":
      await db.update(documents).set({ status: "open" }).where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, docId)));
      break;
  }
  revalidatePath("/sales");
  revalidatePath("/purchases");
}

async function _voidDoc(docId: number) {
  await voidDocument(docId, todayISO());
  revalidatePath("/sales");
  revalidatePath("/purchases");
}

async function _markQuote(docId: number, status: "accepted" | "declined") {
  await db.update(documents).set({ status, decidedAt: nowISO() }).where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, docId)));
  if (status === "accepted") {
  }
  revalidatePath("/sales");
}

/** Convert an open or accepted quote into a draft invoice. */
async function _convertQuoteToInvoice(quoteId: number): Promise<number> {
  const orgId = currentOrgId();
  // Atomic claim: a double-click (or a second explicit call) on an
  // already-converted quote must not create a second, independent invoice.
  // Both "open" and "accepted" are convertible — this previously excluded
  // "accepted" instead of requiring it, so an accepted quote (the normal,
  // expected case) could never actually be converted; it always failed with
  // "already converted" even on the very first attempt.
  // Captured BEFORE the claim below — .returning() on that UPDATE reflects
  // the row AFTER it's applied (status already "converting"), so reading
  // the restore value from there was a no-op that permanently stranded a
  // quote in "converting" forever the moment anything downstream threw
  // (confirmed live: the same bug in _convertPoToBill left a real PO stuck
  // exactly this way, unrenderable and unbillable, with no way back).
  const [before] = await db.select({ status: documents.status }).from(documents).where(and(eq(documents.orgId, orgId), eq(documents.id, quoteId))).limit(1);
  const originalStatus = before?.status ?? "open";

  const [quote] = await db
    .update(documents)
    .set({ status: "converting" })
    .where(and(eq(documents.orgId, orgId), eq(documents.id, quoteId), eq(documents.type, "quote"), inArray(documents.status, ["open", "accepted"])))
    .returning();
  if (!quote) throw new Error("This quote was already converted to an invoice");
  const lines = await db.select().from(documentLines).where(eq(documentLines.documentId, quoteId)).orderBy(documentLines.position);
  let invoiceId: number;
  try {
    invoiceId = await _convertQuoteToInvoiceInner(quote, lines);
  } catch (e) {
    // Restore whatever status it actually held (open or accepted) rather than
    // hardcoding "open", which would silently discard an acceptance on failure.
    await db.update(documents).set({ status: originalStatus }).where(and(eq(documents.orgId, orgId), eq(documents.id, quoteId), eq(documents.status, "converting")));
    throw e;
  }
  return invoiceId;
}

async function _convertQuoteToInvoiceInner(quote: typeof documents.$inferSelect, lines: (typeof documentLines.$inferSelect)[]): Promise<number> {
  // Carry the quote's staff assignment forward — a quote an accountant
  // built on behalf of a sales agent (assigning them so it shows up in
  // their own document list under Data Segregation) should still be theirs
  // once it becomes the real sale, not silently drop back to unassigned.
  const quoteAssignments = await db
    .select({ memberId: documentAssignments.memberId })
    .from(documentAssignments)
    .where(and(eq(documentAssignments.orgId, currentOrgId()), eq(documentAssignments.documentId, quote.id)));

  const invoiceId = await saveDocument({
    type: "invoice",
    contactId: quote.contactId,
    date: todayISO(),
    dueDate: null,
    taxInclusive: quote.taxInclusive,
    notes: quote.notes ?? undefined,
    discount: sourceDiscount(quote), currency: quote.currency, fxRate: quote.fxRate,
    lines: lines.map((l) => ({
      itemId: l.itemId,
      description: l.description,
      qty: l.qty,
      unitPriceCents: sourcePrice(quote, l),
      discountPct: l.discountPct,
      taxClass: l.taxClass as TaxClass,
      accountId: l.accountId,
      customColumnValue: l.customColumnValue,
      costCenterId: l.costCenterId,
      warehouseId: l.warehouseId,
      // Was missing entirely — a quote's category headings (isHeading rows,
      // always qty 0/price 0/no item) converted into ordinary zero-value
      // line items on the invoice instead of staying section headers.
      isHeading: l.isHeading,
    })),
    assignedMemberIds: quoteAssignments.length > 0 ? quoteAssignments.map((a) => a.memberId) : undefined,
  });
  await db
    .update(documents)
    .set({ sourceDocId: quote.id, status: "draft" })
    .where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, invoiceId)));
  // Terminal state — NOT "accepted". Resting a converted quote back at
  // "accepted" put it back in the set the atomic claim above treats as
  // convertible, so a second click (or a retried request) could claim it
  // again and generate a second, independent invoice from the same quote.
  await db.update(documents).set({ status: "converted", decidedAt: nowISO() }).where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, quote.id)));
  return invoiceId;
}

/* ---------------- Payments ---------------- */

async function _recordPayment(data: {
  direction: "in" | "out";
  documentId: number;
  date: string;
  amountCents: number;
  whtCents?: number;
  method: string;
  bankAccountId?: number | null;
  reference?: string;
}) {
  const [doc] = await db.select().from(documents).where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, data.documentId))).limit(1);
  if (!doc) throw new Error("Document not found");
  // amountCents is the gross cleared off the document; WHT is the part the
  // customer kept back, so the bank gets amount − WHT. It can't exceed the
  // gross (negative bank receipt) and only applies to customer receipts.
  const whtCents = data.whtCents ?? 0;
  if (!Number.isInteger(whtCents) || whtCents < 0 || whtCents > data.amountCents) throw new Error("Enter a valid WHT amount");
  if (whtCents > 0 && data.direction !== "in") throw new Error("WHT only applies to customer payments");
  const [p] = await db
    .insert(payments)
    .values({ orgId: currentOrgId(),
      number: await nextNumber("payment"),
      direction: data.direction,
      contactId: doc.contactId,
      documentId: data.documentId,
      date: data.date,
      amountCents: data.amountCents,
      whtCents,
      method: data.method,
      bankAccountId: data.bankAccountId,
      reference: data.reference,
      createdAt: nowISO(),
    })
    .returning();
  await postPayment(p.id);
  revalidatePath("/sales");
  revalidatePath("/purchases");
  revalidatePath("/");
  return p.id;
}

/* ---------------- Notifications ---------------- */

export async function getNotifications(memberId: number | null) {
  return withOrg(async () => {
    return db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.orgId, currentOrgId()),
          memberId ? eq(notifications.memberId, memberId) : isNull(notifications.memberId)
        )
      )
      .orderBy(desc(notifications.id))
      .limit(20);
  });
}

export async function markNotificationRead(id: number) {
  return withOrg(async () => {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.orgId, currentOrgId()), eq(notifications.id, id)));
    revalidatePath("/", "layout");
  });
}

export async function markAllNotificationsRead(memberId: number | null) {
  return withOrg(async () => {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.orgId, currentOrgId()),
          memberId ? eq(notifications.memberId, memberId) : isNull(notifications.memberId),
          eq(notifications.isRead, false)
        )
      );
    revalidatePath("/", "layout");
  });
}

/* ---------------- Banking ---------------- */

async function ensureMoneyAccountOpeningBalanceAccess() {
  const access = await getAccess();
  if (!access || (!access.isOwner && !["admin", "accountant"].includes(access.role))) {
    throw new Error("Only admins and accountants can update money account opening balances");
  }
  if (!access.isOwner && !access.perms.has("banking") && !access.perms.has("accountant")) {
    throw new Error("You do not have access to manage money account opening balances");
  }
}

async function _addBankTransaction(data: {
  bankAccountId: number;
  date: string;
  description: string;
  amountCents: number;
}) {
  await db.insert(bankTransactions).values({ orgId: currentOrgId(), ...data, createdAt: nowISO() });
  revalidatePath("/banking");
}

/** Categorize an uncategorized bank line: creates the journal. */
async function _categorizeTransaction(txnId: number, categoryAccountId: number) {
  const orgId = currentOrgId();
  // Atomic claim: only the first request to hit this sees status flip from
  // "uncategorized" — a concurrent double-click or bulk-select overlap on the
  // same row is rejected instead of posting the same bank movement twice.
  const [claimed] = await db
    .update(bankTransactions)
    .set({ status: "categorizing" })
    .where(and(eq(bankTransactions.orgId, orgId), eq(bankTransactions.id, txnId), eq(bankTransactions.status, "uncategorized")))
    .returning();
  if (!claimed) throw new Error("This transaction was already categorized");
  const txn = claimed;
  try {
    const [bank] = await db
      .select()
      .from(bankAccounts)
      .where(and(eq(bankAccounts.orgId, currentOrgId()), eq(bankAccounts.id, txn.bankAccountId)))
      .limit(1);
    if (!bank) throw new Error("Bank account not found");
    const amount = Math.abs(txn.amountCents);
    const entryId = await postEntry({
      date: txn.date,
      memo: txn.description,
      sourceType: "bank_txn",
      sourceId: txn.id,
      lines:
        txn.amountCents >= 0
          ? [
              { accountId: bank.accountId, debitCents: amount },
              { accountId: categoryAccountId, creditCents: amount },
            ]
          : [
              { accountId: categoryAccountId, debitCents: amount },
              { accountId: bank.accountId, creditCents: amount },
            ],
    });
    await db
      .update(bankTransactions)
      .set({ status: "categorized", categoryAccountId, journalEntryId: entryId })
      .where(eq(bankTransactions.id, txnId));
    // Learn: remember this description→account choice for future imports
    const { learnRule } = await import("./categorization");
    await learnRule(txn.description, txn.amountCents >= 0 ? "in" : "out", categoryAccountId);
    revalidatePath("/banking");
  } catch (e) {
    // Release the claim so the transaction isn't stuck "categorizing" forever after a failed post.
    await db.update(bankTransactions).set({ status: "uncategorized" }).where(and(eq(bankTransactions.id, txnId), eq(bankTransactions.status, "categorizing")));
    throw e;
  }
}

async function _bulkCategorizeTransactions(updates: { txnId: number; categoryAccountId: number }[]) {
  for (const { txnId, categoryAccountId } of updates) {
    await _categorizeTransaction(txnId, categoryAccountId);
  }
  revalidatePath("/banking");
}

async function _setMoneyAccountOpeningBalance(data: {
  bankAccountId: number;
  openingBalanceCents: number;
  openingBalanceDate: string;
  memo?: string;
}) {
  await ensureMoneyAccountOpeningBalanceAccess();
  const orgId = currentOrgId();
  const [bank] = await db
    .select()
    .from(bankAccounts)
    .where(and(eq(bankAccounts.orgId, orgId), eq(bankAccounts.id, data.bankAccountId)))
    .limit(1);
  if (!bank) throw new Error("Money account not found");
  if (!["bank", "mpesa"].includes(bank.kind)) throw new Error("Opening balances can only be edited for bank and M-Pesa accounts");
  if (!data.openingBalanceDate) throw new Error("Opening balance date is required");

  const openingBalanceAccountId = await acct(SYS.OPENING_BALANCE);
  if (bank.openingBalanceEntryId) {
    await reverseEntry(
      bank.openingBalanceEntryId,
      bank.openingBalanceDate || data.openingBalanceDate,
      `Reverse opening balance for ${bank.name}`
    );
  }

  let openingEntryId: number | null = null;
  if (data.openingBalanceCents !== 0) {
    openingEntryId = await postEntry({
      date: data.openingBalanceDate,
      memo: (data.memo || `Opening balance for ${bank.name}`).trim(),
      sourceType: "bank_opening_balance",
      sourceId: bank.id,
      lines: buildBalanceAdjustmentLines({
        accountId: bank.accountId,
        accountType: "asset",
        offsetAccountId: openingBalanceAccountId,
        deltaCents: data.openingBalanceCents,
      }).map((line) => ({ ...line, memo: bank.name })),
    });
  }

  const externalRef = `opening_balance:${bank.id}`;
  const [existingTxn] = await db
    .select({ id: bankTransactions.id })
    .from(bankTransactions)
    .where(and(eq(bankTransactions.orgId, orgId), eq(bankTransactions.externalRef, externalRef)))
    .limit(1);

  if (openingEntryId) {
    if (existingTxn) {
      await db
        .update(bankTransactions)
        .set({
          date: data.openingBalanceDate,
          description: `Opening balance · ${bank.name}`,
          amountCents: data.openingBalanceCents,
          status: "categorized",
          categoryAccountId: openingBalanceAccountId,
          journalEntryId: openingEntryId,
        })
        .where(eq(bankTransactions.id, existingTxn.id));
    } else {
      await db.insert(bankTransactions).values({
        orgId,
        bankAccountId: bank.id,
        date: data.openingBalanceDate,
        description: `Opening balance · ${bank.name}`,
        amountCents: data.openingBalanceCents,
        status: "categorized",
        categoryAccountId: openingBalanceAccountId,
        journalEntryId: openingEntryId,
        externalRef,
        createdAt: nowISO(),
      });
    }
  } else if (existingTxn) {
    await db.delete(bankTransactions).where(eq(bankTransactions.id, existingTxn.id));
  }

  await db
    .update(bankAccounts)
    .set({
      openingBalanceCents: data.openingBalanceCents,
      openingBalanceDate: data.openingBalanceCents !== 0 ? data.openingBalanceDate : null,
      openingBalanceEntryId: openingEntryId,
    })
    .where(and(eq(bankAccounts.orgId, orgId), eq(bankAccounts.id, bank.id)));

  revalidatePath("/banking");
  await logAudit({
    action: "update",
    module: "banking",
    recordId: bank.id,
    recordLabel: bank.name,
    detail:
      data.openingBalanceCents === 0
        ? "Cleared opening balance"
        : `Set opening balance to ${fmtKES(data.openingBalanceCents)} on ${data.openingBalanceDate}`,
  });
}

async function ensureContactOpeningBalanceAccess() {
  const access = await getAccess();
  if (!access || (!access.isOwner && !["admin", "accountant"].includes(access.role))) {
    throw new Error("Only admins and accountants can set a customer/vendor's brought-forward balance");
  }
}

/** Balance brought forward from a previous system (e.g. an old CRM), as of a
 *  chosen date. Posts DR/CR Accounts Receivable or Payable against "Opening
 *  Balance Adjustments" — never against Sales/COGS — so it never inflates
 *  current-period revenue, and mirrors _setMoneyAccountOpeningBalance's
 *  reversible, re-editable pattern (edit again = reverse old entry, post new
 *  one). Tags the AR/AP line with contactId so it's traceable per-contact
 *  and shows up correctly in that contact's statement/ledger drill-down. */
async function _setContactOpeningBalance(data: {
  contactId: number;
  openingBalanceCents: number;
  openingBalanceDate: string;
  memo?: string;
}) {
  await ensureContactOpeningBalanceAccess();
  const orgId = currentOrgId();
  const [contact] = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.orgId, orgId), eq(contacts.id, data.contactId)))
    .limit(1);
  if (!contact) throw new Error("Contact not found");
  if (!data.openingBalanceDate) throw new Error("Opening balance date is required");

  const isPayable = contact.kind === "vendor";
  const subledgerAccountId = await acct(isPayable ? SYS.AP : SYS.AR);
  const openingBalanceAccountId = await acct(SYS.OPENING_BALANCE);

  if (contact.openingBalanceEntryId) {
    await reverseEntry(
      contact.openingBalanceEntryId,
      contact.openingBalanceDate || data.openingBalanceDate,
      `Reverse opening balance for ${contact.displayName}`
    );
  }

  let openingEntryId: number | null = null;
  if (data.openingBalanceCents !== 0) {
    openingEntryId = await postEntry({
      date: data.openingBalanceDate,
      memo: (data.memo || `Balance brought forward for ${contact.displayName}`).trim(),
      sourceType: "contact_opening_balance",
      sourceId: contact.id,
      lines: buildBalanceAdjustmentLines({
        accountId: subledgerAccountId,
        accountType: isPayable ? "liability" : "asset",
        offsetAccountId: openingBalanceAccountId,
        deltaCents: data.openingBalanceCents,
      }).map((line) => (line.accountId === subledgerAccountId ? { ...line, contactId: contact.id, memo: contact.displayName } : line)),
    });
  }

  await db
    .update(contacts)
    .set({
      openingBalanceCents: data.openingBalanceCents,
      openingBalanceDate: data.openingBalanceCents !== 0 ? data.openingBalanceDate : null,
      openingBalanceEntryId: openingEntryId,
    })
    .where(and(eq(contacts.orgId, orgId), eq(contacts.id, contact.id)));

  revalidatePath(`/contacts/${contact.id}`);
  await logAudit({
    action: "update",
    module: "contacts",
    recordId: contact.id,
    recordLabel: contact.displayName,
    detail:
      data.openingBalanceCents === 0
        ? "Cleared brought-forward balance"
        : `Set brought-forward balance to ${fmtKES(data.openingBalanceCents)} on ${data.openingBalanceDate}`,
  });
}

export async function setContactOpeningBalanceAction(
  data: Parameters<typeof _setContactOpeningBalance>[0]
) {
  return withOrg(async () => {
    await _setContactOpeningBalance(data);
  });
}

/**
 * Records a payment against a contact's balance brought forward (partial or
 * full) — the lump sum itself isn't a document, so it can never be paid off
 * through the normal invoice/bill payment flow. Posts DR bank/CR AR (a
 * customer paying down what they owed) or DR AP/CR bank (paying a vendor
 * down), reduces the tracked openingBalanceCents by exactly what was paid,
 * and records an ordinary `payments` row so it shows up in Payments
 * Received/Made like any other payment — same ledger shape postPayment()
 * already uses for a real invoice/bill, just without a documentId.
 */
async function _payContactOpeningBalance(data: {
  contactId: number;
  amountCents: number;
  date: string;
  method: string;
  bankAccountId?: number | null;
  reference?: string;
}): Promise<number> {
  const access = await getAccess();
  if (!access || (!access.isOwner && !["admin", "accountant"].includes(access.role))) {
    throw new Error("Only admins and accountants can record a payment against a brought-forward balance");
  }
  const orgId = currentOrgId();
  const [contact] = await db.select().from(contacts).where(and(eq(contacts.orgId, orgId), eq(contacts.id, data.contactId))).limit(1);
  if (!contact) throw new Error("Contact not found");
  if (!Number.isInteger(data.amountCents) || data.amountCents <= 0) throw new Error("Enter an amount greater than zero");
  if (data.amountCents > contact.openingBalanceCents) {
    throw new Error(`Amount exceeds the remaining brought-forward balance (${fmtKES(contact.openingBalanceCents)})`);
  }

  const isPayable = contact.kind === "vendor";
  const bank = data.bankAccountId
    ? (await db.select().from(bankAccounts).where(and(eq(bankAccounts.orgId, orgId), eq(bankAccounts.id, data.bankAccountId))).limit(1))[0]
    : null;
  const bankCoaId = bank ? bank.accountId : await acct(SYS.UNDEPOSITED);
  const subledgerAccountId = await acct(isPayable ? SYS.AP : SYS.AR);

  const entryId = await postEntry({
    date: data.date,
    memo: `Balance brought forward ${isPayable ? "paid" : "received"} · ${contact.displayName}`,
    sourceType: "contact_opening_balance_payment",
    sourceId: contact.id,
    lines: isPayable
      ? [
          { accountId: subledgerAccountId, debitCents: data.amountCents, contactId: contact.id },
          { accountId: bankCoaId, creditCents: data.amountCents },
        ]
      : [
          { accountId: bankCoaId, debitCents: data.amountCents },
          { accountId: subledgerAccountId, creditCents: data.amountCents, contactId: contact.id },
        ],
  });

  if (bank) {
    await mirrorBankTxn({
      bankAccountId: bank.id,
      date: data.date,
      description: `Balance b/f ${isPayable ? "paid" : "received"} · ${contact.displayName}${data.reference ? ` · ${data.reference}` : ""}`,
      amountCents: isPayable ? -data.amountCents : data.amountCents,
      journalEntryId: entryId,
      externalRef: `ob_pmt:${entryId}`,
    });
    if (isPayable && (await isKopoKopoRouted(data.method, bank))) {
      await postKopoKopoFee({
        bankId: bank.id,
        bankAccountId: bank.accountId,
        date: data.date,
        sourceType: "contact_opening_balance_payment",
        sourceId: entryId,
        memo: `Balance b/f paid · ${contact.displayName}`,
      });
    }
  }

  const newOpeningBalanceCents = contact.openingBalanceCents - data.amountCents;
  await db
    .update(contacts)
    .set({
      openingBalanceCents: newOpeningBalanceCents,
      ...(newOpeningBalanceCents === 0 ? { openingBalanceDate: null } : {}),
    })
    .where(and(eq(contacts.orgId, orgId), eq(contacts.id, contact.id)));

  await db.insert(payments).values({
    orgId,
    number: await nextNumber("payment"),
    direction: isPayable ? "out" : "in",
    contactId: contact.id,
    documentId: null,
    date: data.date,
    amountCents: data.amountCents,
    method: data.method,
    bankAccountId: data.bankAccountId ?? null,
    reference: data.reference,
    journalEntryId: entryId,
    createdAt: nowISO(),
  });

  await logAudit({
    action: "update",
    module: "contacts",
    recordId: contact.id,
    recordLabel: contact.displayName,
    detail: `${isPayable ? "Paid" : "Received"} ${fmtKES(data.amountCents)} against brought-forward balance — ${fmtKES(newOpeningBalanceCents)} remaining`,
  });
  revalidatePath(`/contacts/${contact.id}`);
  revalidatePath("/sales/payments");
  revalidatePath("/");
  return entryId;
}

export async function payContactOpeningBalanceAction(
  data: Parameters<typeof _payContactOpeningBalance>[0]
) {
  return withOrg(() => _payContactOpeningBalance(data));
}

/* ---------------- Manual journals ---------------- */

async function _createManualJournal(data: {
  date: string;
  memo: string;
  lines: { accountId: number; debitCents: number; creditCents: number }[];
}) {
  await postEntry({ date: data.date, memo: data.memo, sourceType: "manual", lines: data.lines });
  revalidatePath("/accountant");
}

/* ---------------- Settings ---------------- */

export async function saveOrg(data: {
  name: string;
  kraPin?: string;
  vatRegistered: boolean;
  address?: string;
  phone?: string;
  email?: string;
  invoicePrefix: string;
  logoUrl?: string;
  brandColor?: string;
}) {
  await assertNotDemoGuest("changing company settings");
  const user = await getUser();
  if (!user) throw new Error("Not authenticated");
  await db.update(org).set(data).where(eq(org.userId, user.id));
  revalidatePath("/settings");
}

/** Save org profile from onboarding or settings (includes logo URL). */
export async function saveOrgProfile(data: {
  name: string;
  kraPin?: string;
  vatRegistered: boolean;
  address?: string;
  phone?: string;
  email?: string;
  website?: string;
  invoicePrefix: string;
  invoiceTemplate?: string;
  quoteTemplate?: string;
  logoUrl?: string;
  brandColor?: string;
  customDocumentColumnName?: string;
  documentFooterText?: string;
  paymentInfoText?: string;
  termsText?: string;
  dataSegregation?: boolean;
  requireBillApproval?: boolean;
  accountantApprovalLimitCents?: number | null;
  approvalRequestPhone?: string;
  accountantNotifyPhone?: string;
  restrictIssuedInvoiceEdit?: boolean;
  issuedInvoiceEditRoles?: string;
  expenseClaimPayoutLimitCents?: number | null;
  expenseClaimPayoutGatewayId?: string | null;
  billPayoutGatewayId?: string | null;
  timeTrackingEnabled?: boolean;
  itemGroupsEnabled?: boolean;
  customerGroupsEnabled?: boolean;
  bomEnabled?: boolean;
  blockInsufficientStock?: boolean;
  nextInvoiceNo?: number;
  nextQuoteNo?: number;
}) {
  await assertNotDemoGuest("changing company settings");
  const user = await getUser();
  if (!user) throw new Error("Not authenticated");
  
  const access = await getAccess();
  
  if (access) {
    if (!access.isOwner && access.role !== "admin") {
      throw new Error("Not authorized to update org settings");
    }
    await db
      .update(org)
      .set({
        name: data.name,
        kraPin: data.kraPin,
        vatRegistered: data.vatRegistered,
        address: data.address,
        phone: data.phone,
        email: data.email,
        invoicePrefix: data.invoicePrefix || "INV-",
        ...(data.invoiceTemplate !== undefined ? { invoiceTemplate: data.invoiceTemplate } : {}),
        ...(data.quoteTemplate !== undefined ? { quoteTemplate: data.quoteTemplate } : {}),
        ...(data.website !== undefined ? { website: data.website || null } : {}),
        ...(data.logoUrl !== undefined ? { logoUrl: data.logoUrl } : {}),
        ...(data.brandColor !== undefined ? { brandColor: data.brandColor } : {}),
        ...(data.customDocumentColumnName !== undefined ? { customDocumentColumnName: data.customDocumentColumnName } : {}),
        ...(data.documentFooterText !== undefined ? { documentFooterText: data.documentFooterText } : {}),
        ...(data.paymentInfoText !== undefined ? { paymentInfoText: data.paymentInfoText } : {}),
        ...(data.termsText !== undefined ? { termsText: data.termsText } : {}),
        ...(data.dataSegregation !== undefined ? { dataSegregation: data.dataSegregation } : {}),
        ...(data.requireBillApproval !== undefined ? { requireBillApproval: data.requireBillApproval } : {}),
        ...(data.accountantApprovalLimitCents !== undefined ? { accountantApprovalLimitCents: data.accountantApprovalLimitCents } : {}),
        ...(data.approvalRequestPhone !== undefined ? { approvalRequestPhone: data.approvalRequestPhone || null } : {}),
        ...(data.accountantNotifyPhone !== undefined ? { accountantNotifyPhone: data.accountantNotifyPhone || null } : {}),
        ...(data.restrictIssuedInvoiceEdit !== undefined ? { restrictIssuedInvoiceEdit: data.restrictIssuedInvoiceEdit } : {}),
        ...(data.issuedInvoiceEditRoles !== undefined ? { issuedInvoiceEditRoles: data.issuedInvoiceEditRoles } : {}),
        ...(data.expenseClaimPayoutLimitCents !== undefined ? { expenseClaimPayoutLimitCents: data.expenseClaimPayoutLimitCents } : {}),
        ...(data.expenseClaimPayoutGatewayId !== undefined ? { expenseClaimPayoutGatewayId: data.expenseClaimPayoutGatewayId || null } : {}),
        ...(data.billPayoutGatewayId !== undefined ? { billPayoutGatewayId: data.billPayoutGatewayId || null } : {}),
        ...(data.timeTrackingEnabled !== undefined ? { timeTrackingEnabled: data.timeTrackingEnabled } : {}),
        ...(data.itemGroupsEnabled !== undefined ? { itemGroupsEnabled: data.itemGroupsEnabled } : {}),
        ...(data.customerGroupsEnabled !== undefined ? { customerGroupsEnabled: data.customerGroupsEnabled } : {}),
        ...(data.bomEnabled !== undefined ? { bomEnabled: data.bomEnabled } : {}),
        ...(data.blockInsufficientStock !== undefined ? { blockInsufficientStock: data.blockInsufficientStock } : {}),
        ...(data.nextInvoiceNo !== undefined ? { nextInvoiceNo: data.nextInvoiceNo } : {}),
        ...(data.nextQuoteNo !== undefined ? { nextQuoteNo: data.nextQuoteNo } : {}),
      })
      .where(eq(org.id, access.orgId));
  } else {
    const [saved] = await db
      .insert(org)
      .values({
        userId: user.id,
        name: data.name,
        kraPin: data.kraPin,
        vatRegistered: data.vatRegistered,
        address: data.address,
        phone: data.phone,
        email: data.email,
        invoicePrefix: data.invoicePrefix || "INV-",
        ...(data.invoiceTemplate !== undefined ? { invoiceTemplate: data.invoiceTemplate } : {}),
        ...(data.quoteTemplate !== undefined ? { quoteTemplate: data.quoteTemplate } : {}),
        ...(data.website !== undefined ? { website: data.website || null } : {}),
        ...(data.logoUrl !== undefined ? { logoUrl: data.logoUrl } : {}),
        ...(data.brandColor !== undefined ? { brandColor: data.brandColor } : {}),
        ...(data.customDocumentColumnName !== undefined ? { customDocumentColumnName: data.customDocumentColumnName } : {}),
        ...(data.documentFooterText !== undefined ? { documentFooterText: data.documentFooterText } : {}),
        ...(data.paymentInfoText !== undefined ? { paymentInfoText: data.paymentInfoText } : {}),
        ...(data.termsText !== undefined ? { termsText: data.termsText } : {}),
        ...(data.dataSegregation !== undefined ? { dataSegregation: data.dataSegregation } : {}),
        ...(data.requireBillApproval !== undefined ? { requireBillApproval: data.requireBillApproval } : {}),
        ...(data.accountantApprovalLimitCents !== undefined ? { accountantApprovalLimitCents: data.accountantApprovalLimitCents } : {}),
        ...(data.approvalRequestPhone !== undefined ? { approvalRequestPhone: data.approvalRequestPhone || null } : {}),
        ...(data.accountantNotifyPhone !== undefined ? { accountantNotifyPhone: data.accountantNotifyPhone || null } : {}),
        ...(data.restrictIssuedInvoiceEdit !== undefined ? { restrictIssuedInvoiceEdit: data.restrictIssuedInvoiceEdit } : {}),
        ...(data.issuedInvoiceEditRoles !== undefined ? { issuedInvoiceEditRoles: data.issuedInvoiceEditRoles } : {}),
        ...(data.expenseClaimPayoutLimitCents !== undefined ? { expenseClaimPayoutLimitCents: data.expenseClaimPayoutLimitCents } : {}),
        ...(data.nextInvoiceNo !== undefined ? { nextInvoiceNo: data.nextInvoiceNo } : {}),
        ...(data.nextQuoteNo !== undefined ? { nextQuoteNo: data.nextQuoteNo } : {}),
        ...(data.timeTrackingEnabled !== undefined ? { timeTrackingEnabled: data.timeTrackingEnabled } : {}),
        ...(data.itemGroupsEnabled !== undefined ? { itemGroupsEnabled: data.itemGroupsEnabled } : {}),
        ...(data.customerGroupsEnabled !== undefined ? { customerGroupsEnabled: data.customerGroupsEnabled } : {}),
        ...(data.bomEnabled !== undefined ? { bomEnabled: data.bomEnabled } : {}),
        ...(data.blockInsufficientStock !== undefined ? { blockInsufficientStock: data.blockInsufficientStock } : {}),
      })
      .returning();
    await seedOrgDefaults(saved.id);
  }

  await logAudit({ action: "update", module: "settings", recordLabel: "Organization profile" });
  revalidatePath("/settings");
  revalidatePath("/");
}

/** Admin-only, org-wide toggles for what staff see on the home dashboard —
 *  lives on the Staff & Roles page since it's about staff visibility, not
 *  general org profile settings. */
export async function setDashboardVisibilityAction(data: {
  showCollectedThisYearCard?: boolean;
  showInvoiceCollectionTotals?: boolean;
}) {
  const access = await getAccess();
  if (!access || (!access.isOwner && access.role !== "admin")) {
    throw new Error("Only admins can change staff dashboard visibility");
  }
  await db
    .update(org)
    .set({
      ...(data.showCollectedThisYearCard !== undefined ? { showCollectedThisYearCard: data.showCollectedThisYearCard } : {}),
      ...(data.showInvoiceCollectionTotals !== undefined ? { showInvoiceCollectionTotals: data.showInvoiceCollectionTotals } : {}),
    })
    .where(eq(org.id, access.orgId));
  await logAudit({ action: "update", module: "settings", recordLabel: "Staff dashboard visibility" });
  revalidatePath("/staff");
  revalidatePath("/");
}

export async function getTaxClasses() {
  return TAX_CLASSES;
}

/* ---- org-context wrappers: every action runs inside withOrg so currentOrgId() is set ---- */
export async function saveContact(data: Parameters<typeof _saveContact>[0]) {
  const result = await withOrg(() => _saveContact(data));
  await logAudit({
    action: data.id ? "update" : "create",
    module: "contacts",
    recordId: data.id ?? null,
    recordLabel: data.displayName,
  });
  return result;
}
export async function addActivity(contactId: number, kind: string, content: string) {
  return withOrg(() => _addActivity(contactId, kind, content));
}
export async function saveDeal(data: Parameters<typeof _saveDeal>[0]) {
  return withOrg(() => _saveDeal(data));
}
/** Stages a hand-made deal can be moved to (the Deals page's "Deals added by hand"). */
const DEAL_STAGES = ["lead", "qualified", "proposal", "negotiation", "won", "lost"];
export async function moveDealStage(dealId: number, stage: string) {
  const access = await getAccess();
  if (!access?.perms.has("pipeline")) throw new Error("You don't have access to Deals");
  if (!DEAL_STAGES.includes(stage)) throw new Error("Unknown deal stage");
  await assertNotDemoGuest("moving deals");
  return withOrg(() => _moveDealStage(dealId, stage));
}
export async function saveItem(data: Parameters<typeof _saveItem>[0]) {
  return withOrg(() => _saveItem(data));
}

/**
 * Creates a new item on the fly from a bill/PO line for a product not yet in
 * the Items list, then notifies admins/accountants it was added.
 */
export async function createItemFromLine(data: {
  name: string;
  purchaseCostCents: number;
  taxClass: string;
  itemGroupId?: number | null;
}) {
  return withOrg(async () => {
    const orgId = currentOrgId();
    const id = await _saveItem({
      kind: "goods",
      itemGroupId: data.itemGroupId,
      name: data.name,
      unit: "unit",
      salePriceCents: 0,
      purchaseCostCents: data.purchaseCostCents,
      taxClass: data.taxClass,
      trackInventory: true,
      reorderLevel: 0,
    });
    await notifyOrg(orgId, ["admin", "accountant"], "New item added", `"${data.name}" was added to Items from a purchase.`, "/items");
    return id;
  });
}
export async function adjustStock(itemId: number, qtyDelta: number, unitCostCents: number, reason: string, reasonType?: "shrinkage" | "used_in_production") {
  const result = await withOrg(() => _adjustStock(itemId, qtyDelta, unitCostCents, reason, reasonType));
  const [item] = await db.select({ name: items.name }).from(items).where(eq(items.id, itemId)).limit(1);
  await logAudit({
    action: "adjust",
    module: "items",
    recordId: itemId,
    recordLabel: item?.name,
    detail: `${qtyDelta > 0 ? "+" : ""}${qtyDelta} — ${reason}`,
  });
  return result;
}
export async function saveDocument(data: Parameters<typeof _saveDocument>[0]) {
  if (data.id) await assertDocNotLocked(data.id);
  // A credit note against the tour invoice would break the story for the next visitor.
  if (data.type === "credit_note" && data.sourceInvoiceId) await assertDocNotLocked(data.sourceInvoiceId);
  // Only enforced here, not inside _saveDocument itself — convertPoToBill
  // calls _saveDocument directly, and old POs created before purchase orders
  // collected this must still be able to convert without being blocked.
  if (data.type === "bill" || data.type === "purchase_order") {
    if (!data.payoutDestinationType) throw new Error("Select how this vendor gets paid (mobile number, till, or paybill)");
    if (!data.payoutDestination?.trim()) throw new Error("Enter the vendor's payout destination");
    if (data.payoutDestinationType === "paybill" && !data.payoutAccountNumber?.trim()) throw new Error("Enter the paybill account number");
  }
  if (data.type === "bill" || data.type === "expense" || data.type === "purchase_order") {
    // Mirror DocumentEditor's own client-side check: a category heading
    // never carries an account, and a tracked-inventory item's cost always
    // posts to Inventory Asset automatically (addLot() at posting time) —
    // the editor shows that as a fixed label instead of a picker, so
    // requiring l.accountId here for either case rejected saves the UI had
    // already told the user were fine.
    const itemIds = data.lines.map((l) => l.itemId).filter((id): id is number => !!id);
    const trackedItemIds = itemIds.length
      ? new Set(
          (await db.select({ id: items.id }).from(items).where(and(inArray(items.id, itemIds), eq(items.trackInventory, true)))).map((r) => r.id)
        )
      : new Set<number>();
    for (const l of data.lines) {
      if (l.isHeading) continue;
      if (l.itemId && trackedItemIds.has(l.itemId)) continue;
      if (!l.accountId) throw new Error(`Pick a category for "${l.description || "a line"}"`);
    }
    const orgIdForCostCenters = data.id
      ? (await db.select({ orgId: documents.orgId }).from(documents).where(eq(documents.id, data.id)).limit(1))[0]?.orgId
      : (await getAccess())?.orgId;
    if (orgIdForCostCenters) {
      const [{ count }] = await db.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(costCenters).where(eq(costCenters.orgId, orgIdForCostCenters));
      if (count > 0) {
        for (const l of data.lines) {
          if (!l.costCenterId) throw new Error(`Pick a cost center for "${l.description || "a line"}"`);
        }
      }
    }
  }
  const access = await getAccess();
  if (access && !access.isOwner && access.role !== "admin" && access.memberId) {
    data.assignedMemberIds = Array.from(new Set([...(data.assignedMemberIds || []), access.memberId]));
  }
  // Snapshot the creator on new documents only — editing a draft shouldn't reassign authorship.
  if (!data.id && access) {
    data.createdByName = access.memberName;
    data.createdByRole = access.isOwner ? "owner" : access.role;
    data.createdByMemberId = access.memberId;
  }
  const docId = await withOrg(() => _saveDocument(data), { requireWrite: true });
  const [saved] = await db.select({ number: documents.number }).from(documents).where(eq(documents.id, docId)).limit(1);
  await logAudit({
    action: data.id ? "update" : "create",
    module: DOC_MODULE[data.type],
    recordId: docId,
    recordLabel: saved?.number,
  });
  return docId;
}
export async function upsertDocumentAction(
  input: Parameters<typeof _saveDocument>[0] & { issue?: boolean }
): Promise<{ id?: number; error?: string }> {
  try {
    const { issue, ...data } = input;
    const docId = await saveDocument(data);
    if (issue) {
      const issueResult = await issueDocument(docId);
      if (issueResult?.error) return { error: issueResult.error };
    }
    return { id: docId };
  } catch (err: any) {
    return { error: err?.message || "Failed to save document" };
  }
}
export async function issueDocument(docId: number): Promise<{ success?: true; error?: string }> {
  try {
    await withOrg(() => _issueDocument(docId), { requireWrite: true });
    const [doc] = await db.select({ number: documents.number, type: documents.type }).from(documents).where(eq(documents.id, docId)).limit(1);
    await logAudit({ action: "issue", module: doc ? DOC_MODULE[doc.type] : "invoices", recordId: docId, recordLabel: doc?.number });
    return { success: true };
  } catch (err: any) {
    return { error: err?.message || "Failed to issue document" };
  }
}

function spendModule(type: "bill" | "expense"): "bills" | "expenses" {
  return type === "bill" ? "bills" : "expenses";
}

function spendLink(type: "bill" | "expense", docId: number) {
  return `/purchases/${type === "bill" ? "bills" : "expenses"}/${docId}`;
}

async function assertSpendApprovalAccess(doc: { type: "bill" | "expense"; totalCents: number }) {
  const access = await getAccess();
  if (!access?.perms.has("accountant")) throw new Error("Not authorized to approve this document");
  const o = await getOrg();
  if (!canApproveSpend({ access, totalCents: doc.totalCents, accountantApprovalLimitCents: o.accountantApprovalLimitCents })) {
    throw new Error(`Only an admin can approve or reject ${doc.type}s above ${fmtKES(o.accountantApprovalLimitCents ?? 0)}.`);
  }
  return access;
}

async function _approvePendingSpend(docId: number, options?: { bypassAccess?: boolean }) {
  const orgId = currentOrgId();
  const [pendingDoc] = await db
    .select({ id: documents.id, type: documents.type, number: documents.number, totalCents: documents.totalCents })
    .from(documents)
    .where(and(eq(documents.orgId, orgId), eq(documents.id, docId), inArray(documents.type, ["bill", "expense"]), eq(documents.status, "pending_approval")))
    .limit(1);
  if (!pendingDoc || !isSpendApprovalType(pendingDoc.type)) throw new Error("This document isn't awaiting approval");
  const approvableDoc = { ...pendingDoc, type: pendingDoc.type as "bill" | "expense" };
  if (!options?.bypassAccess) await assertSpendApprovalAccess(approvableDoc);

  const [claimed] = await db
    .update(documents)
    .set({ status: "approving" })
    .where(and(eq(documents.orgId, orgId), eq(documents.id, docId), inArray(documents.type, ["bill", "expense"]), eq(documents.status, "pending_approval")))
    .returning();
  if (!claimed || !isSpendApprovalType(claimed.type)) throw new Error("This document isn't awaiting approval");

  try {
    if (claimed.type === "bill") await postBill(docId);
    else await postExpense(docId);
  } catch (e) {
    await db.update(documents).set({ status: "pending_approval" }).where(and(eq(documents.orgId, orgId), eq(documents.id, docId), eq(documents.status, "approving")));
    throw e;
  }

  revalidatePath("/purchases");
  revalidatePath(spendLink(claimed.type, docId));
  return { id: claimed.id, type: claimed.type as "bill" | "expense", number: claimed.number };
}

async function _rejectPendingSpend(docId: number, note: string, options?: { bypassAccess?: boolean }) {
  const orgId = currentOrgId();
  const [pendingDoc] = await db
    .select({ id: documents.id, type: documents.type, totalCents: documents.totalCents })
    .from(documents)
    .where(and(eq(documents.orgId, orgId), eq(documents.id, docId), inArray(documents.type, ["bill", "expense"]), eq(documents.status, "pending_approval")))
    .limit(1);
  if (!pendingDoc || !isSpendApprovalType(pendingDoc.type)) throw new Error("This document isn't awaiting approval");
  const approvableDoc = { ...pendingDoc, type: pendingDoc.type as "bill" | "expense" };
  if (!options?.bypassAccess) await assertSpendApprovalAccess(approvableDoc);

  const [claimed] = await db
    .update(documents)
    .set({ status: "draft", approvalNote: note || "Rejected" })
    .where(and(eq(documents.orgId, orgId), eq(documents.id, docId), inArray(documents.type, ["bill", "expense"]), eq(documents.status, "pending_approval")))
    .returning();
  if (!claimed || !isSpendApprovalType(claimed.type)) throw new Error("This document isn't awaiting approval");

  revalidatePath("/purchases");
  revalidatePath(spendLink(claimed.type, docId));
  return { id: claimed.id, type: claimed.type as "bill" | "expense", number: claimed.number };
}

/** Approve a bill or expense pending approval and post it to the ledger. */
export async function approveSpendAction(docId: number) {
  await assertNotDemoGuest("approving spending");
  return withOrg(async () => {
    const claimed = await _approvePendingSpend(docId);
    await logAudit({ action: "approve", module: spendModule(claimed.type), recordId: docId, recordLabel: claimed.number });
    return { success: true };
  }, { requireWrite: true });
}

/** Reject a bill or expense pending approval, sending it back to draft with a note for the submitter. */
export async function rejectSpendAction(docId: number, note: string) {
  await assertNotDemoGuest("approving spending");
  return withOrg(async () => {
    const claimed = await _rejectPendingSpend(docId, note);
    await logAudit({ action: "reject", module: spendModule(claimed.type), recordId: docId, recordLabel: claimed.number, detail: note || undefined });
    return { success: true };
  });
}

export async function approveBillAction(docId: number) {
  await assertNotDemoGuest("approving bills");
  return approveSpendAction(docId);
}

export async function rejectBillAction(docId: number, note: string) {
  return rejectSpendAction(docId, note);
}

export async function respondToApprovalRequestAction(token: string, decision: "approved" | "rejected", note?: string) {
  await assertNotDemoGuest("approving spending");
  const row = await getApprovalRequestByToken(token);
  if (!row) return { error: "This approval link is no longer valid." };

  return orgContext.run(row.orgRow.id, async () => {
    try {
      if (decision === "approved") {
        const claimed = await _approvePendingSpend(row.doc.id, { bypassAccess: true });
        await markApprovalTokenUsed({ tokenId: row.req.id, orgId: row.orgRow.id, documentId: row.doc.id, decision });
        await notifyOrg(currentOrgId(), ["admin", "accountant"], `${claimed.type === "bill" ? "Bill" : "Expense"} approved remotely`, `${claimed.number} was approved from the SMS approval link.`, spendLink(claimed.type, claimed.id));

        // Bills capture a mandatory payout destination at creation — approving
        // from this link is Kevin's one tap, so pay it out immediately instead
        // of making him tap a second "Pay" button (which, on older bills with
        // no destination, just failed and sent him back to the dashboard to
        // enter payment details manually — the exact complaint this replaces).
        // Best-effort: a missing gateway/destination just leaves the bill
        // approved-but-unpaid for the accountant to pay manually, same as before.
        if (claimed.type === "bill") {
          await executeBillGatewayPayout(row.orgRow.id, claimed.id, row.orgRow.billPayoutGatewayId);
        }
      } else {
        const claimed = await _rejectPendingSpend(row.doc.id, note || "Rejected from approval link", { bypassAccess: true });
        await markApprovalTokenUsed({ tokenId: row.req.id, orgId: row.orgRow.id, documentId: row.doc.id, decision, note: note || "Rejected from approval link" });
        await notifyOrg(currentOrgId(), ["admin", "accountant"], `${claimed.type === "bill" ? "Bill" : "Expense"} rejected remotely`, `${claimed.number} was rejected from the SMS approval link.`, spendLink(claimed.type, claimed.id));
      }
      revalidatePath(`/approve/${token}`);
      return { success: true };
    } catch (err: any) {
      return { error: err?.message || "Failed to process approval request" };
    }
  });
}

/**
 * Pays an already-approved bill out via gateway straight from the same SMS
 * approval link — no login, no trip to the dashboard. Only works on a token
 * whose decision is "approved" (i.e. this exact link's approval already
 * posted the bill), and only for bills, which capture a mandatory payout
 * destination at creation for exactly this reason (expenses/POs don't).
 * Posts the cash leg immediately (see the same reasoning in
 * executeGatewayPayoutForClaim for expense claims) rather than waiting on
 * the async gateway webhook.
 */
/** Core gateway payout for an approved, unpaid bill — pays its full outstanding
 *  balance to the destination captured on the bill. Shared by the SMS
 *  approval link's "Pay" button and the auto-pay-on-approval path below, so
 *  they can never drift out of sync with each other. Must be called already
 *  inside the paying org's context (orgContext.run or withOrg). */
async function executeBillGatewayPayout(orgId: number, docId: number, billPayoutGatewayId: string | null): Promise<{ success?: true; error?: string }> {
  try {
    const [doc] = await db.select().from(documents).where(and(eq(documents.orgId, orgId), eq(documents.id, docId))).limit(1);
    if (!doc) return { error: "Bill not found." };
    const outstanding = doc.totalCents - doc.paidCents;
    if (outstanding <= 0) return { error: "This bill is already fully paid." };
    if (!doc.payoutDestinationType || !doc.payoutDestination) return { error: "No payout destination was set on this bill." };

    const [preferred] = billPayoutGatewayId
      ? await db.select().from(paymentGateways).where(and(eq(paymentGateways.orgId, orgId), eq(paymentGateways.enabled, true), eq(paymentGateways.gatewayId, billPayoutGatewayId))).limit(1)
      : [];
    const [fallback] = !preferred
      ? await db.select().from(paymentGateways).where(and(eq(paymentGateways.orgId, orgId), eq(paymentGateways.enabled, true))).limit(1)
      : [];
    const gwConfig = preferred || fallback;
    if (!gwConfig) return { error: "No payment gateway is connected for this org." };

    const gateway = getGateway(gwConfig);
    const [payee] = doc.contactId
      ? await db.select({ name: contacts.displayName }).from(contacts).where(and(eq(contacts.id, doc.contactId), eq(contacts.orgId, orgId))).limit(1)
      : [];

    // Placeholder inserted BEFORE the gateway call — if payOut() throws after
    // Kopo Kopo already moved the money (e.g. our request times out reading
    // the response), the old code left zero trace of the attempt. Now a
    // "pending" row survives so the accountant can reconcile it against the
    // confirmation SMS on their phone instead of the system showing nothing.
    const tempRef = `pending:${crypto.randomUUID()}`;
    const [placeholder] = await db.insert(paymentEvents).values({
      orgId,
      gatewayId: gwConfig.gatewayId,
      providerRef: tempRef,
      direction: "out",
      amountCents: outstanding,
      payerPhone: doc.payoutDestinationType === "phone" ? doc.payoutDestination : undefined,
      accountRef: doc.number,
      status: "pending",
      matchedDocumentId: doc.id,
      rawJson: JSON.stringify({ destination: doc.payoutDestination, destinationType: doc.payoutDestinationType, amountCents: outstanding }),
      createdAt: new Date().toISOString(),
    }).returning({ id: paymentEvents.id });

    let result: Awaited<ReturnType<typeof gateway.payOut>>;
    try {
      result = await gateway.payOut({
        destination: doc.payoutDestination,
        destinationType: doc.payoutDestinationType as "phone" | "till" | "paybill",
        accountNumber: doc.payoutAccountNumber || undefined,
        amountCents: outstanding,
        accountRef: doc.number,
        payeeName: payee?.name || undefined,
        reason: `Payout for bill ${doc.number}`,
      });
    } catch (e: any) {
      await db.update(paymentEvents).set({ status: "failed", rawJson: JSON.stringify({ destination: doc.payoutDestination, destinationType: doc.payoutDestinationType, amountCents: outstanding, error: e?.message }) }).where(eq(paymentEvents.id, placeholder.id));
      throw e;
    }

    await db.update(paymentEvents).set({
      providerRef: result.providerRef,
      status: "applied",
      rawJson: JSON.stringify({ payoutRef: result.providerRef, destination: doc.payoutDestination, destinationType: doc.payoutDestinationType, amountCents: outstanding }),
    }).where(eq(paymentEvents.id, placeholder.id));

    // Same reasoning as the M-Pesa till reconciliation engine: without an
    // explicit bankAccountId, postPayment() falls back to Undeposited
    // Funds instead of the real till.
    const [mpesaBank] = await db.select({ id: bankAccounts.id }).from(bankAccounts).where(and(eq(bankAccounts.orgId, orgId), eq(bankAccounts.kind, "mpesa"), eq(bankAccounts.archived, false))).limit(1);

    const paymentId = await _recordPayment({
      direction: "out",
      documentId: doc.id,
      date: todayISO(),
      amountCents: outstanding,
      method: gwConfig.gatewayId === "mpesa_daraja" ? "mpesa" : "kopokopo",
      reference: shortRef(result.providerRef),
      bankAccountId: mpesaBank?.id,
    });
    // Kept so a later "disbursement actually failed" webhook can find and
    // reverse this exact payment — see reverseFailedGatewayPayout in webhook.ts.
    await db.update(paymentEvents).set({ paymentId }).where(eq(paymentEvents.id, placeholder.id));

    await logAudit({ action: "pay_approved_bill_remote", module: "bills", recordId: doc.id, recordLabel: doc.number, detail: `${fmtKES(outstanding)} via ${gwConfig.gatewayId}` });
    await notifyAccountantOfPayout(orgId, {
      label: `bill ${doc.number}`,
      amountCents: outstanding,
      destination: doc.payoutDestination,
      providerRef: result.providerRef,
      gatewayId: gwConfig.gatewayId,
      confirmed: false,
    });
    return { success: true };
  } catch (err: any) {
    return { error: err?.message || "Failed to process payout" };
  }
}

export async function payApprovedBillGatewayAction(token: string): Promise<{ success?: true; error?: string }> {
  { const __demo = await demoBlockedResult("paying out money"); if (__demo) return __demo; }
  const row = await getApprovalRequestAnyState(token);
  if (!row) return { error: "This approval link is no longer valid." };
  if (row.req.decision !== "approved") return { error: "This bill hasn't been approved through this link yet." };
  if (row.doc.type !== "bill") return { error: "Only bills can be paid this way." };

  return orgContext.run(row.orgRow.id, async () => {
    const result = await executeBillGatewayPayout(row.orgRow.id, row.doc.id, row.orgRow.billPayoutGatewayId);
    if (result.success) nextRevalidatePath(`/approve/${token}`);
    return result;
  });
}

export async function voidDoc(docId: number) {
  await assertNotDemoGuest("voiding documents");
  const [doc] = await db.select({ number: documents.number, type: documents.type }).from(documents).where(eq(documents.id, docId)).limit(1);
  const result = await withOrg(() => _voidDoc(docId));
  await logAudit({ action: "void", module: doc ? DOC_MODULE[doc.type] : "invoices", recordId: docId, recordLabel: doc?.number });
  return result;
}

/** Void an issued, unpaid invoice back to draft (see voidInvoiceToDraft in
 *  posting.ts for the ledger-reversal detail) — the one exception to "invoices
 *  don't get a Void button", scoped to before any payment has touched it. */
export async function voidInvoiceToDraftAction(docId: number): Promise<{ success?: true; error?: string }> {
  { const __demo = await demoBlockedResult("voiding documents"); if (__demo) return __demo; }
  const [doc] = await db.select({ number: documents.number, type: documents.type }).from(documents).where(eq(documents.id, docId)).limit(1);
  try {
    await withOrg(() => voidInvoiceToDraft(docId, todayISO()), { requireWrite: true });
    await logAudit({ action: "void_to_draft", module: "invoices", recordId: docId, recordLabel: doc?.number });
    revalidatePath("/sales");
    return { success: true };
  } catch (err: any) {
    return { error: err?.message || "Failed to void invoice" };
  }
}

/** Discards a draft that was never issued — nothing has posted yet (no
 *  journal entry, no payment, no fiscal signature), so this is a real
 *  delete, not a Void. Void reverses a document that already had a real
 *  effect on the books; a draft never had one. Scoped strictly to
 *  status === "draft" so an issued document can never be deleted this way —
 *  once issued, the only reversal paths are Void (non-invoice types) or a
 *  Credit Note (invoices), both of which preserve the record. */
async function _deleteDraftDoc(docId: number) {
  const orgId = currentOrgId();
  const [doc] = await db.select().from(documents).where(and(eq(documents.orgId, orgId), eq(documents.id, docId))).limit(1);
  if (!doc) throw new Error("Document not found");
  if (doc.status !== "draft") throw new Error("Only a draft can be deleted — void or credit-note an issued document instead");
  if (doc.paidCents > 0 || doc.creditedCents > 0) throw new Error("This draft already has a payment or credit applied — that shouldn't be possible, contact support");

  await db.delete(documentAssignments).where(and(eq(documentAssignments.orgId, orgId), eq(documentAssignments.documentId, docId)));
  await db.delete(reminderLog).where(and(eq(reminderLog.orgId, orgId), eq(reminderLog.documentId, docId)));
  await db.delete(approvalRequestTokens).where(and(eq(approvalRequestTokens.orgId, orgId), eq(approvalRequestTokens.documentId, docId)));
  await db.delete(documentLines).where(and(eq(documentLines.orgId, orgId), eq(documentLines.documentId, docId)));
  await db.delete(documents).where(and(eq(documents.orgId, orgId), eq(documents.id, docId)));

  revalidatePath("/sales");
  revalidatePath("/purchases");
}

export async function deleteDraftDoc(docId: number) {
  await assertNotDemoGuest("deleting documents");
  const [doc] = await db.select({ number: documents.number, type: documents.type }).from(documents).where(eq(documents.id, docId)).limit(1);
  await withOrg(() => _deleteDraftDoc(docId));
  await logAudit({ action: "delete", module: doc ? DOC_MODULE[doc.type] : "invoices", recordId: docId, recordLabel: doc?.number });
  return { success: true };
}
/**
 * Merge several quotes for the same customer into one new draft quote —
 * each source's lines under a "From QT-…" heading — and mark the sources
 * "merged" (linked to the new quote) so they can't also be converted.
 */
async function _mergeQuotes(quoteIds: number[]): Promise<number> {
  const orgId = currentOrgId();
  const ids = Array.from(new Set(quoteIds));
  const found = await db.select().from(documents).where(and(eq(documents.orgId, orgId), inArray(documents.id, ids)));
  const ordered = ids.map((id) => found.find((d) => d.id === id)).filter((d): d is (typeof found)[number] => !!d);
  const problem = mergeQuotesError(ordered, ids.length);
  if (problem) throw new Error(problem);

  // Atomic claim, so a quote converted or merged by someone else a moment
  // ago can't end up in two places.
  const claimed = await db
    .update(documents)
    .set({ status: "merging" })
    .where(and(eq(documents.orgId, orgId), eq(documents.type, "quote"), inArray(documents.id, ids), inArray(documents.status, [...MERGEABLE_QUOTE_STATUSES])))
    .returning({ id: documents.id });
  const restore = async () => {
    for (const q of ordered) {
      await db.update(documents).set({ status: q.status }).where(and(eq(documents.orgId, orgId), eq(documents.id, q.id), eq(documents.status, "merging")));
    }
  };
  if (claimed.length !== ids.length) {
    await restore();
    throw new Error("One of those quotes was just changed by someone else — refresh and try again");
  }

  try {
    const lineRows = await db
      .select()
      .from(documentLines)
      .where(and(eq(documentLines.orgId, orgId), inArray(documentLines.documentId, ids)))
      .orderBy(documentLines.position);
    const assignments = await db
      .select({ memberId: documentAssignments.memberId })
      .from(documentAssignments)
      .where(and(eq(documentAssignments.orgId, orgId), inArray(documentAssignments.documentId, ids)));
    const lines = mergedQuoteLines(ordered.map((quote) => ({ quote, lines: lineRows.filter((l) => l.documentId === quote.id) })));
    const memberIds = Array.from(new Set(assignments.map((a) => a.memberId)));

    const mergedId = await saveDocument({
      type: "quote",
      contactId: ordered[0].contactId,
      date: todayISO(),
      dueDate: null,
      taxInclusive: ordered[0].taxInclusive,
      notes: mergedQuoteNotes(ordered),
      discount: ((d) => (d?.type === "fixed" && isForeign(ordered[0].currency) ? { type: "fixed" as const, value: fromKesCents(d.value, ordered[0].fxRate) } : d))(mergedQuoteDiscount(ordered)), currency: ordered[0].currency, fxRate: ordered[0].fxRate,
      assignedMemberIds: memberIds.length ? memberIds : undefined,
      lines: lines.map((l) => ({
        itemId: l.itemId,
        description: l.description,
        qty: l.qty,
        unitPriceCents: sourcePrice(ordered[0], { unitPriceCents: l.unitPriceCents, fxUnitPriceCents: l.fxUnitPriceCents ?? null }),
        discountPct: l.discountPct,
        taxClass: l.taxClass as TaxClass,
        accountId: l.accountId,
        customColumnValue: l.customColumnValue,
        costCenterId: l.costCenterId,
        warehouseId: l.warehouseId,
        isHeading: l.isHeading,
      })),
    });
    await db
      .update(documents)
      .set({ status: "merged", sourceDocId: mergedId })
      .where(and(eq(documents.orgId, orgId), inArray(documents.id, ids), eq(documents.status, "merging")));
    revalidatePath("/sales");
    return mergedId;
  } catch (e) {
    await restore();
    throw e;
  }
}

export async function mergeQuotesAction(quoteIds: number[]): Promise<{ id?: number; error?: string }> {
  try {
    const id = await withOrg(() => _mergeQuotes(quoteIds), { requireWrite: true });
    const [merged] = await db.select({ number: documents.number }).from(documents).where(eq(documents.id, id)).limit(1);
    const sources = await db.select({ number: documents.number }).from(documents).where(and(eq(documents.sourceDocId, id), eq(documents.status, "merged")));
    await logAudit({ action: "merge", module: "quotes", recordId: id, recordLabel: merged?.number, detail: `Merged from ${sources.map((q) => q.number).join(", ")}` });
    return { id };
  } catch (err: any) {
    return { error: err?.message || "Couldn't merge those quotes" };
  }
}

export async function markQuote(docId: number, status: "accepted" | "declined") {
  const result = await withOrg(() => _markQuote(docId, status));
  const [doc] = await db.select({ number: documents.number }).from(documents).where(eq(documents.id, docId)).limit(1);
  await logAudit({ action: status, module: "quotes", recordId: docId, recordLabel: doc?.number });
  return result;
}
export async function convertQuoteToInvoice(quoteId: number) {
  await assertNotDemoGuest("converting quotes");
  const invId = await withOrg(() => _convertQuoteToInvoice(quoteId));
  const [doc] = await db.select({ number: documents.number }).from(documents).where(eq(documents.id, invId)).limit(1);
  await logAudit({ action: "convert_from_quote", module: "invoices", recordId: invId, recordLabel: doc?.number });
  return invId;
}
export async function recordPayment(data: Parameters<typeof _recordPayment>[0]) {
  await assertDocNotLocked(data.documentId);
  const paymentId = await withOrg(() => _recordPayment(data));
  await logAudit({
    action: data.direction === "out" ? "pay_out" : "receive",
    module: "payments",
    recordId: paymentId,
    recordLabel: data.reference || `Payment #${paymentId}`,
    detail: `${fmtKES(data.amountCents)} via ${data.method}`,
  });
  return paymentId;
}
export async function addBankTransaction(data: Parameters<typeof _addBankTransaction>[0]) {
  return withOrg(() => _addBankTransaction(data));
}
export async function setMoneyAccountOpeningBalanceAction(
  data: Parameters<typeof _setMoneyAccountOpeningBalance>[0]
) {
  return withOrg(async () => {
    await _setMoneyAccountOpeningBalance(data);
    return { success: true };
  }, { requireWrite: true });
}
export async function categorizeTransaction(txnId: number, categoryAccountId: number) {
  const result = await withOrg(() => _categorizeTransaction(txnId, categoryAccountId));
  await logAudit({ action: "categorize", module: "banking", recordId: txnId });
  return result;
}
export async function bulkCategorizeTransactions(updates: { txnId: number; categoryAccountId: number }[]) {
  const result = await withOrg(() => _bulkCategorizeTransactions(updates));
  // One line per bank line, so a bulk run counts as the work it is.
  await logAuditMany({ action: "categorize", module: "banking", recordIds: updates.map((u) => u.txnId) });
  return result;
}
export async function createManualJournal(data: Parameters<typeof _createManualJournal>[0]) {
  const result = await withOrg(() => _createManualJournal(data));
  await logAudit({ action: "create", module: "accountant", recordLabel: data.memo || "Manual journal entry" });
  return result;
}

/* ---------------- Credit note from invoice / PO → bill ---------------- */

async function _createCreditNoteFromInvoice(invoiceId: number): Promise<number> {
  const [inv] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, invoiceId)))
    .limit(1);
  if (!inv || inv.type !== "invoice") throw new Error("Invoice not found");
  const lines = await db
    .select()
    .from(documentLines)
    .where(and(eq(documentLines.orgId, currentOrgId()), eq(documentLines.documentId, invoiceId)));
  const cnId = await _saveDocument({
    type: "credit_note",
    contactId: inv.contactId,
    date: todayISO(),
    taxInclusive: inv.taxInclusive,
    discount: sourceDiscount(inv), currency: inv.currency, fxRate: inv.fxRate,
    notes: `Credit note for invoice ${inv.number}`,
    lines: lines.map((l) => ({
      itemId: l.itemId,
      description: l.description,
      qty: l.qty,
      unitPriceCents: sourcePrice(inv, l),
      discountPct: l.discountPct,
      taxClass: l.taxClass as TaxClass,
      accountId: l.accountId,
    })),
  });
  await db
    .update(documents)
    .set({ sourceDocId: invoiceId })
    .where(and(eq(documents.orgId, currentOrgId()), eq(documents.id, cnId)));
  return cnId;
}

/**
 * Convert a PO to a bill, optionally billing less than the full remaining quantity
 * per line (partial receipt). `lineQtys` maps documentLines.id → qty to bill now;
 * omit a line (or the whole map) to default to its full remaining quantity.
 */
async function _convertPoToBill(poId: number, lineQtys?: Record<number, number>): Promise<number> {
  const orgId = currentOrgId();
  // Captured BEFORE the claim below — .returning() on that UPDATE reflects
  // the row AFTER it's applied (status already "converting"), so the catch
  // block's restore used to read this same already-mutated value and write
  // "converting" right back — a no-op that permanently stranded the PO the
  // moment anything downstream threw (confirmed live: org 33's PO-0036,
  // unrenderable and unbillable, with billedQty never incremented since the
  // final status-set line never ran either).
  const [before] = await db.select({ status: documents.status }).from(documents).where(and(eq(documents.orgId, orgId), eq(documents.id, poId))).limit(1);
  const originalStatus = before?.status ?? "open";

  // Atomic claim: a PO can be claimed from "open" (nothing billed yet) or "partial"
  // (some already billed) — but not from "closed" (fully billed) or mid-claim by
  // a concurrent request, closing the original "no guard at all" bug.
  const [po] = await db
    .update(documents)
    .set({ status: "converting" })
    .where(and(
      eq(documents.orgId, orgId), eq(documents.id, poId), eq(documents.type, "purchase_order"),
      sql`${documents.status} IN ('open', 'partial')`
    ))
    .returning();
  if (!po) throw new Error("This purchase order was already fully billed (or isn't open)");
  try {
    const poLines = await db
      .select()
      .from(documentLines)
      .where(and(eq(documentLines.orgId, orgId), eq(documentLines.documentId, poId)))
      .orderBy(documentLines.position);

    const toBill: { line: typeof poLines[number]; qty: number }[] = [];
    for (const l of poLines) {
      const remaining = l.qty - l.billedQty;
      const requested = lineQtys?.[l.id] ?? remaining;
      if (requested < 0) throw new Error(`Can't bill a negative quantity for "${l.description}"`);
      if (requested > remaining + 1e-9) throw new Error(`"${l.description}" only has ${remaining} remaining to bill`);
      if (requested > 0) toBill.push({ line: l, qty: requested });
    }
    if (toBill.length === 0) throw new Error("Nothing left to bill on this purchase order");

    // _convertPoToBill calls _saveDocument directly rather than the public
    // saveDocument() wrapper (already inside its own withOrg), so it has to
    // replicate the wrapper's auto-assign-the-actor and creator-attribution
    // steps itself — without this, a converted bill was invisible to the
    // converting accountant under staff data segregation (no assignment row)
    // and showed no creator on the document.
    const access = await getAccess();
    const assignedMemberIds = access && !access.isOwner && access.role !== "admin" && access.memberId ? [access.memberId] : undefined;

    const billId = await _saveDocument({
      type: "bill",
      contactId: po.contactId,
      date: todayISO(),
      taxInclusive: po.taxInclusive,
      billNumber: `BILL-${po.number}`,
      notes: po.notes ?? undefined,
      // Carried from the PO so the resulting bill can be paid straight from
      // the admin approval link without anyone having to open it and fill
      // this in manually — previously dropped entirely on conversion.
      payoutDestinationType: po.payoutDestinationType as "phone" | "till" | "paybill" | null | undefined,
      payoutDestination: po.payoutDestination,
      payoutAccountNumber: po.payoutAccountNumber,
      assignedMemberIds,
      createdByName: access?.memberName,
      createdByRole: access ? (access.isOwner ? "owner" : access.role) : undefined,
      createdByMemberId: access?.memberId ?? null,
      lines: toBill.map(({ line: l, qty }) => ({
        itemId: l.itemId,
        description: l.description,
        qty,
        unitPriceCents: l.unitPriceCents,
        discountPct: l.discountPct,
        taxClass: l.taxClass as TaxClass,
        accountId: l.accountId,
        // Previously dropped on conversion — the bill posted with no cost
        // center tag on its journal lines and, for stocked items, lost the
        // warehouse the receipt should have gone into, even when the PO
        // itself had both set correctly.
        costCenterId: l.costCenterId,
        warehouseId: l.warehouseId,
      })),
    });
    await db
      .update(documents)
      .set({ sourceDocId: poId })
      .where(and(eq(documents.orgId, orgId), eq(documents.id, billId)));

    // _saveDocument only ever creates a draft — without this, the bill sat
    // as an invisible, unissued draft forever: never posted to the ledger,
    // never routed into the approval workflow (if the org requires one),
    // and absent from the Bills screen's normal "what needs my attention"
    // view even though the PO already showed it as "converted to bill".
    await _issueDocument(billId);

    for (const { line: l, qty } of toBill) {
      await db.update(documentLines).set({ billedQty: l.billedQty + qty }).where(eq(documentLines.id, l.id));
    }
    const fullyBilled = poLines.every((l) => {
      const billedNow = toBill.find((t) => t.line.id === l.id)?.qty ?? 0;
      return l.billedQty + billedNow >= l.qty - 1e-9;
    });
    await db
      .update(documents)
      .set({ status: fullyBilled ? "closed" : "partial" })
      .where(and(eq(documents.orgId, orgId), eq(documents.id, poId)));
    revalidatePath("/purchases");
    return billId;
  } catch (e) {
    await db.update(documents).set({ status: originalStatus }).where(and(eq(documents.orgId, orgId), eq(documents.id, poId), eq(documents.status, "converting")));
    throw e;
  }
}

/* ---------------- Bank statement import ---------------- */

async function _importBankTransactions(
  bankAccountId: number,
  rows: { date: string; description: string; amountCents: number }[]
): Promise<number> {
  const valid = rows.filter((r) => r.date && r.amountCents !== 0);
  if (valid.length === 0) return 0;
  await db.insert(bankTransactions).values(
    valid.map((r) => ({
      orgId: currentOrgId(),
      bankAccountId,
      date: r.date,
      description: r.description || "Imported transaction",
      amountCents: r.amountCents,
      createdAt: nowISO(),
    }))
  );
  revalidatePath("/banking");
  return valid.length;
}

export async function createCreditNoteFromInvoice(invoiceId: number) {
  await assertDocNotLocked(invoiceId);
  return withOrg(() => _createCreditNoteFromInvoice(invoiceId));
}
export async function convertPoToBill(poId: number, lineQtys?: Record<number, number>) {
  const billId = await withOrg(() => _convertPoToBill(poId, lineQtys));
  const [[po], [bill]] = await Promise.all([
    db.select({ number: documents.number }).from(documents).where(eq(documents.id, poId)).limit(1),
    db.select({ number: documents.number }).from(documents).where(eq(documents.id, billId)).limit(1),
  ]);
  await logAudit({
    action: "convert_from_po",
    module: "bills",
    recordId: billId,
    recordLabel: bill?.number,
    detail: po?.number ? `Converted from PO ${po.number}` : undefined,
  });
  return billId;
}
export async function importBankTransactions(
  bankAccountId: number,
  rows: { date: string; description: string; amountCents: number }[]
) {
  return withOrg(() => _importBankTransactions(bankAccountId, rows));
}

/* ---------------- Categorization rules ---------------- */

export async function applyCategorizationRules(): Promise<{ applied: number }> {
  return withOrg(async () => {
    const { applyRulesToUncategorized } = await import("./categorization");
    const updates = await applyRulesToUncategorized();
    for (const { txnId, categoryAccountId } of updates) {
      await _categorizeTransaction(txnId, categoryAccountId);
    }
    revalidatePath("/banking");
    return { applied: updates.length };
  });
}

export async function listCategorizationRules() {
  return withOrg(async () => {
    const { listRules } = await import("./categorization");
    return listRules();
  });
}

export async function deleteCategorizationRule(ruleId: number) {
  await assertNotDemoGuest("deleting rules");
  return withOrg(async () => {
    const { deleteRule } = await import("./categorization");
    await deleteRule(ruleId);
    revalidatePath("/banking");
  });
}

/* ---------------- Client Portal ---------------- */

export async function updatePortalUserAction(contactId: number, email: string, password?: string) {
  return withOrg(async () => {
    // we need crypto to hash password
    const crypto = await import("crypto");
    const { portalUsers } = await import("@/db");
    const orgId = currentOrgId();
    
    const [existing] = await db.select().from(portalUsers)
      .where(and(eq(portalUsers.orgId, orgId), eq(portalUsers.contactId, contactId)))
      .limit(1);

    if (existing) {
      const updates: any = { email };
      if (password) {
        updates.passwordHash = crypto.createHash("sha256").update(password).digest("hex");
      }
      await db.update(portalUsers)
        .set(updates)
        .where(eq(portalUsers.id, existing.id));
    } else {
      if (!password) return { error: "Password is required for new users." };
      
      // Check email collision across the org
      const [emailClash] = await db.select().from(portalUsers)
        .where(and(eq(portalUsers.orgId, orgId), eq(portalUsers.email, email)))
        .limit(1);
      
      if (emailClash) return { error: "Email is already in use by another contact." };

      const passwordHash = crypto.createHash("sha256").update(password).digest("hex");
      await db.insert(portalUsers).values({
        orgId,
        contactId,
        email,
        passwordHash,
        isActive: true,
        createdAt: new Date().toISOString(),
      });
    }

    revalidatePath(`/contacts/${contactId}`);
    return { success: true };
  });
}

export async function saveArticleAction(id: number | null, title: string, content: string, published: boolean) {
  return withOrg(async () => {
    const { knowledgeArticles } = await import("@/db");
    const orgId = currentOrgId();
    
    if (id) {
      await db.update(knowledgeArticles)
        .set({ title, content, published })
        .where(and(eq(knowledgeArticles.orgId, orgId), eq(knowledgeArticles.id, id)));
    } else {
      await db.insert(knowledgeArticles).values({
        orgId,
        title,
        content,
        published,
        createdAt: new Date().toISOString(),
      });
    }

    revalidatePath("/settings/knowledge-base");
    return { success: true };
  });
}


/**
 * Invoices belonging to one customer, for the "rebilled on" picker on
 * expenses and bills. Loaded on demand rather than shipping every invoice in
 * the org to the client.
 */
export async function listCustomerInvoices(contactId: number) {
  return withOrg(async () => {
    if (!contactId) return [];
    const rows = await db
      .select({
        id: documents.id,
        number: documents.number,
        date: documents.date,
        totalCents: documents.totalCents,
        status: documents.status,
      })
      .from(documents)
      .where(
        and(
          eq(documents.orgId, currentOrgId()),
          eq(documents.contactId, contactId),
          eq(documents.type, "invoice"),
          eq(documents.isTemplate, false),
          ne(documents.status, "void")
        )
      )
      .orderBy(desc(documents.date))
      .limit(200);
    return rows;
  });
}
