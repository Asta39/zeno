"use server";

import { demoBlockedResult } from "@/lib/demo";
import { requirePerm } from "@/lib/guard";
import { getOrg, orgContext } from "@/lib/org";
import { db, fixedAssets, journalEntries, journalLines, bankAccounts, bankTransactions } from "@/db";
import { and, eq } from "drizzle-orm";
import { runMonthlyDepreciation } from "@/lib/depreciation";
import { postEntry, mirrorBankTxn, reverseEntry, type PostLine } from "@/lib/posting";
import { ensureAccount } from "@/lib/phase-a-actions";
import { logAudit } from "@/lib/audit";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

export async function runDepreciationAction(dateStr: string) {
  try {
    await requirePerm("fixed_assets");
    const o = await getOrg();
    // runMonthlyDepreciation posts journal entries via postEntry(), which
    // reads the org from AsyncLocalStorage (currentOrgId()) rather than a
    // parameter — without this, every posting call throws "No organization
    // in context", silently swallowed here by the catch below.
    const results = await orgContext.run(o.id, () => runMonthlyDepreciation(o.id, dateStr));

    // Check for errors
    const errors = results.filter(r => r.error);
    if (errors.length > 0) {
      console.error("Depreciation errors:", errors);
      return { error: `Failed to depreciate ${errors.length} assets. See console.` };
    }

    revalidatePath("/accounting/assets");
    return {
      count: results.filter((r) => r.journalEntryId).length,
      alreadyRun: results.filter((r) => r.skipped === "already_run").length,
      fullyDepreciated: results.filter((r) => r.skipped === "fully_depreciated").length,
    };
  } catch (e: any) {
    return { error: e.message };
  }
}

export async function createAssetAction(formData: FormData) {
  await requirePerm("fixed_assets");
  const o = await getOrg();
  // postEntry()/mirrorBankTxn() read the org from AsyncLocalStorage
  // (currentOrgId()), not a parameter — outside orgContext.run() the first
  // one throws "No organization in context", uncaught, crashing the whole
  // page to Next.js's generic Server Components error screen. (This is why
  // registering an asset with a "Paid from" account picked crashed every
  // time — disposeAssetAction has the same gap but a catch block that hides
  // it; this action had no catch, so the crash was visible.)
  return orgContext.run(o.id, () => createAsset(o, formData));
}

type AssetFields = {
  name: string;
  assetAccountId: number;
  depreciationAccountId: number;
  expenseAccountId: number;
  purchaseDate: string;
  purchaseCostCents: number;
  salvageValueCents: number;
  usefulLifeMonths: number;
  paidFromBankAccountId: number | null;
};

function parseAssetForm(formData: FormData): AssetFields {
  const f: AssetFields = {
    name: String(formData.get("name") || "").trim(),
    assetAccountId: parseInt(formData.get("assetAccountId") as string, 10),
    depreciationAccountId: parseInt(formData.get("depreciationAccountId") as string, 10),
    expenseAccountId: parseInt(formData.get("expenseAccountId") as string, 10),
    purchaseDate: formData.get("purchaseDate") as string,
    purchaseCostCents: Math.round(parseFloat(formData.get("purchaseCost") as string) * 100),
    salvageValueCents: Math.round(parseFloat((formData.get("salvageValue") as string) || "0") * 100),
    usefulLifeMonths: parseInt(formData.get("usefulLifeMonths") as string, 10),
    paidFromBankAccountId: formData.get("paidFromBankAccountId") ? parseInt(formData.get("paidFromBankAccountId") as string, 10) : null,
  };
  if (!f.name || !f.assetAccountId || !f.depreciationAccountId || !f.expenseAccountId || !f.purchaseDate || !(f.purchaseCostCents > 0) || !(f.usefulLifeMonths > 0)) {
    throw new Error("Missing or invalid required fields");
  }
  return f;
}

/** DR the asset account · CR the bank/M-Pesa account it was paid from, plus
 *  the matching bank-register line so reconciliation sees the outflow. */
async function postAssetPurchase(orgId: number, assetId: number, f: AssetFields): Promise<number> {
  const [bank] = await db.select().from(bankAccounts).where(and(eq(bankAccounts.orgId, orgId), eq(bankAccounts.id, f.paidFromBankAccountId!))).limit(1);
  if (!bank) throw new Error("Bank/M-Pesa account not found");
  const entryId = await postEntry({
    date: f.purchaseDate,
    memo: `Purchase of fixed asset: ${f.name}`,
    sourceType: "asset_purchase",
    sourceId: assetId,
    lines: [
      { accountId: f.assetAccountId, debitCents: f.purchaseCostCents },
      { accountId: bank.accountId, creditCents: f.purchaseCostCents },
    ],
  });
  await mirrorBankTxn({
    bankAccountId: bank.id,
    date: f.purchaseDate,
    description: `Asset purchase: ${f.name}`,
    amountCents: -f.purchaseCostCents,
    journalEntryId: entryId,
    externalRef: `assetpurchase:${assetId}`,
  });
  return entryId;
}

async function createAsset(o: Awaited<ReturnType<typeof getOrg>>, formData: FormData) {
  const f = parseAssetForm(formData);

  // Insert first so the purchase entry can carry the asset's id as its
  // sourceId (it used to be posted before the row existed, leaving the
  // entry with no link back to the asset).
  const [created] = await db.insert(fixedAssets).values({
    orgId: o.id,
    name: f.name,
    assetAccountId: f.assetAccountId,
    depreciationAccountId: f.depreciationAccountId,
    expenseAccountId: f.expenseAccountId,
    purchaseDate: f.purchaseDate,
    purchaseCostCents: f.purchaseCostCents,
    salvageValueCents: f.salvageValueCents,
    usefulLifeMonths: f.usefulLifeMonths,
    depreciationMethod: "straight_line",
    paidFromBankAccountId: f.paidFromBankAccountId,
    createdAt: new Date().toISOString(),
  }).returning();

  // Records the purchase itself so registering an asset actually moves
  // money in the books instead of just seeding depreciation tracking.
  if (f.paidFromBankAccountId) {
    try {
      const purchaseJournalEntryId = await postAssetPurchase(o.id, created.id, f);
      await db.update(fixedAssets).set({ purchaseJournalEntryId }).where(and(eq(fixedAssets.orgId, o.id), eq(fixedAssets.id, created.id)));
    } catch (e) {
      // e.g. books locked for that date — don't leave a half-registered asset
      await db.delete(fixedAssets).where(and(eq(fixedAssets.orgId, o.id), eq(fixedAssets.id, created.id)));
      throw e;
    }
  }

  revalidatePath("/accounting/assets");
  redirect("/accounting/assets");
}

/**
 * An asset can be edited or deleted only while nothing has been built on it:
 * still active (not disposed), no depreciation posted, and its purchase's
 * bank line not ticked in a reconciliation. Past that point the fix is a
 * disposal, not a rewrite of history.
 */
async function loadChangeableAsset(orgId: number, assetId: number) {
  const [asset] = await db.select().from(fixedAssets).where(and(eq(fixedAssets.orgId, orgId), eq(fixedAssets.id, assetId))).limit(1);
  if (!asset) throw new Error("Asset not found");
  if (asset.status !== "active") throw new Error("Only active assets can be edited or deleted — this one has been disposed.");

  const [dep] = await db
    .select({ id: journalEntries.id })
    .from(journalEntries)
    .where(and(eq(journalEntries.orgId, orgId), eq(journalEntries.sourceType, "depreciation"), eq(journalEntries.sourceId, assetId)))
    .limit(1);
  if (dep) throw new Error("Depreciation has already been posted for this asset, so it can't be edited or deleted. Dispose of it instead.");

  let purchaseEntry: typeof journalEntries.$inferSelect | undefined;
  if (asset.purchaseJournalEntryId) {
    [purchaseEntry] = await db.select().from(journalEntries)
      .where(and(eq(journalEntries.orgId, orgId), eq(journalEntries.id, asset.purchaseJournalEntryId))).limit(1);
    const linked = await db.select().from(bankTransactions)
      .where(and(eq(bankTransactions.orgId, orgId), eq(bankTransactions.journalEntryId, asset.purchaseJournalEntryId)));
    if (linked.some((t) => t.reconciliationId)) {
      throw new Error("This purchase's bank line is in a completed reconciliation. Reopen that reconciliation first.");
    }
    if (linked.some((t) => t.externalRef !== `assetpurchase:${asset.id}`)) {
      throw new Error("An imported bank statement line is matched to this purchase. Unmatch it in Bank & M-Pesa first.");
    }
  }
  return { asset, purchaseEntry };
}

/** Undo a recorded purchase: reverse its entry on the same date (so the
 *  ledger nets to zero at every date, and both stay as an audit trail) and
 *  drop the bank-register line that mirrored it. */
async function unpostAssetPurchase(orgId: number, asset: typeof fixedAssets.$inferSelect, entry: typeof journalEntries.$inferSelect | undefined, memo: string) {
  if (!asset.purchaseJournalEntryId || !entry) return;
  await reverseEntry(entry.id, entry.date, memo);
  await db.delete(bankTransactions).where(and(
    eq(bankTransactions.orgId, orgId),
    eq(bankTransactions.journalEntryId, entry.id),
    eq(bankTransactions.externalRef, `assetpurchase:${asset.id}`),
  ));
}

export async function deleteAssetAction(assetId: number): Promise<{ success?: true; error?: string }> {
  { const __demo = await demoBlockedResult("deleting assets"); if (__demo) return __demo; }
  try {
    await requirePerm("fixed_assets");
    const o = await getOrg();
    return await orgContext.run(o.id, async () => {
      const { asset, purchaseEntry } = await loadChangeableAsset(o.id, assetId);
      await unpostAssetPurchase(o.id, asset, purchaseEntry, `Deleted asset: ${asset.name}`);
      await db.delete(fixedAssets).where(and(eq(fixedAssets.orgId, o.id), eq(fixedAssets.id, assetId)));
      await logAudit({
        action: "delete",
        module: "items",
        recordId: assetId,
        recordLabel: asset.name,
        detail: purchaseEntry ? `Purchase of ${(asset.purchaseCostCents / 100).toFixed(2)} dated ${purchaseEntry.date} reversed` : "No purchase had been recorded",
      });
      revalidatePath("/accounting/assets");
      return { success: true as const };
    });
  } catch (err: any) {
    return { error: err?.message || "Failed to delete asset" };
  }
}

export async function updateAssetAction(assetId: number, formData: FormData): Promise<{ success?: true; error?: string }> {
  { const __demo = await demoBlockedResult("editing assets"); if (__demo) return __demo; }
  try {
    await requirePerm("fixed_assets");
    const o = await getOrg();
    return await orgContext.run(o.id, async () => {
      const { asset, purchaseEntry } = await loadChangeableAsset(o.id, assetId);
      const f = parseAssetForm(formData);

      // Only touch the ledger when something the purchase entry depends on
      // changed — a rename shouldn't leave a reverse/re-post pair behind.
      const ledgerChanged =
        f.purchaseDate !== asset.purchaseDate ||
        f.purchaseCostCents !== asset.purchaseCostCents ||
        f.assetAccountId !== asset.assetAccountId ||
        (f.paidFromBankAccountId ?? null) !== (asset.paidFromBankAccountId ?? null);

      let purchaseJournalEntryId = asset.purchaseJournalEntryId;
      if (ledgerChanged) {
        await unpostAssetPurchase(o.id, asset, purchaseEntry, `Edited asset: ${asset.name}`);
        purchaseJournalEntryId = f.paidFromBankAccountId ? await postAssetPurchase(o.id, asset.id, f) : null;
      }

      await db.update(fixedAssets).set({
        name: f.name,
        assetAccountId: f.assetAccountId,
        depreciationAccountId: f.depreciationAccountId,
        expenseAccountId: f.expenseAccountId,
        purchaseDate: f.purchaseDate,
        purchaseCostCents: f.purchaseCostCents,
        salvageValueCents: f.salvageValueCents,
        usefulLifeMonths: f.usefulLifeMonths,
        paidFromBankAccountId: f.paidFromBankAccountId,
        purchaseJournalEntryId,
      }).where(and(eq(fixedAssets.orgId, o.id), eq(fixedAssets.id, assetId)));

      await logAudit({
        action: "update",
        module: "items",
        recordId: assetId,
        recordLabel: f.name,
        detail: ledgerChanged ? `Purchase re-posted: ${(f.purchaseCostCents / 100).toFixed(2)} dated ${f.purchaseDate}` : "Details only, ledger unchanged",
      });
      revalidatePath("/accounting/assets");
      return { success: true as const };
    });
  } catch (err: any) {
    return { error: err?.message || "Failed to update asset" };
  }
}

/**
 * Post an asset's purchase after the fact — for assets registered with
 * "Paid from" left blank (the form's default), which never touched the
 * ledger at all. Reported live: an accountant registered an asset expecting
 * its cost to show up under the asset account immediately, but the default
 * option on that field is "I've already booked it another way" (to avoid
 * double-counting for assets whose purchase bill/expense already exists) —
 * easy to miss since nothing on the form calls out that skipping it means
 * the asset never appears on the books. This lets them fix it without
 * re-registering the asset from scratch.
 */
export async function recordAssetPurchaseAction(assetId: number, paidFromBankAccountId: number, purchaseDate: string): Promise<{ success?: true; error?: string }> {
  try {
    await requirePerm("fixed_assets");
    const o = await getOrg();
    return await orgContext.run(o.id, () => recordAssetPurchase(o, assetId, paidFromBankAccountId, purchaseDate));
  } catch (err: any) {
    return { error: err?.message || "Failed to record asset purchase" };
  }
}

async function recordAssetPurchase(
  o: Awaited<ReturnType<typeof getOrg>>,
  assetId: number,
  paidFromBankAccountId: number,
  purchaseDate: string
): Promise<{ success?: true; error?: string }> {
  const [asset] = await db.select().from(fixedAssets).where(and(eq(fixedAssets.orgId, o.id), eq(fixedAssets.id, assetId))).limit(1);
  if (!asset) throw new Error("Asset not found");
  if (asset.purchaseJournalEntryId) throw new Error("This asset's purchase is already recorded");

  const [bank] = await db.select().from(bankAccounts).where(and(eq(bankAccounts.orgId, o.id), eq(bankAccounts.id, paidFromBankAccountId))).limit(1);
  if (!bank) throw new Error("Bank/M-Pesa account not found");

  const purchaseJournalEntryId = await postEntry({
    date: purchaseDate,
    memo: `Purchase of fixed asset: ${asset.name}`,
    sourceType: "asset_purchase",
    sourceId: asset.id,
    lines: [
      { accountId: asset.assetAccountId, debitCents: asset.purchaseCostCents },
      { accountId: bank.accountId, creditCents: asset.purchaseCostCents },
    ],
  });

  await db.update(fixedAssets).set({ paidFromBankAccountId, purchaseJournalEntryId }).where(and(eq(fixedAssets.orgId, o.id), eq(fixedAssets.id, assetId)));

  await mirrorBankTxn({
    bankAccountId: bank.id,
    date: purchaseDate,
    description: `Asset purchase: ${asset.name}`,
    amountCents: -asset.purchaseCostCents,
    journalEntryId: purchaseJournalEntryId,
    externalRef: `assetpurchase:${asset.id}`,
  });

  revalidatePath("/accounting/assets");
  return { success: true };
}

/**
 * Dispose of a fixed asset — sale, scrap, or write-off. Previously there was
 * no way to do this at all: an asset just sat in the register forever,
 * still picked up by runMonthlyDepreciation's `status = "active"` filter,
 * permanently overstating depreciation expense past the point it was
 * actually owned. Posts the standard disposal entry:
 *   DR Accumulated Depreciation (to date) · CR Asset (original cost)
 *   DR proceeds received (if any) · plug DR/CR Gain-or-Loss on Disposal
 * Accumulated depreciation is derived from the depreciation entries already
 * posted for this asset (sourceType "depreciation", sourceId = asset id) —
 * nothing is tracked as a separate running total that could drift.
 */
export type DisposalType = "sale" | "scrap" | "trade";

export async function disposeAssetAction(
  assetId: number,
  disposalDate: string,
  disposalType: DisposalType,
  proceedsCents: number,
  bankAccountId?: number
): Promise<{ success?: true; error?: string }> {
  { const __demo = await demoBlockedResult("disposing assets"); if (__demo) return __demo; }
  try {
    await requirePerm("fixed_assets");
    const o = await getOrg();
    // See createAssetAction: postEntry()/ensureAccount()/mirrorBankTxn() all
    // need the org set in AsyncLocalStorage. This action's outer catch was
    // masking that as "No organization in context — call within withOrg()
    // or sign in.", meaning disposal never actually worked.
    return await orgContext.run(o.id, () => disposeAsset(o, assetId, disposalDate, disposalType, proceedsCents, bankAccountId));
  } catch (err: any) {
    return { error: err?.message || "Failed to dispose of asset" };
  }
}

const DISPOSAL_TYPES: DisposalType[] = ["sale", "scrap", "trade"];
const DISPOSAL_LABEL: Record<DisposalType, string> = { sale: "Sold", scrap: "Scrapped", trade: "Traded in" };

async function disposeAsset(
  o: Awaited<ReturnType<typeof getOrg>>,
  assetId: number,
  disposalDate: string,
  disposalType: DisposalType,
  proceedsCents: number,
  bankAccountId?: number
): Promise<{ success?: true; error?: string }> {
    if (!DISPOSAL_TYPES.includes(disposalType)) throw new Error("Invalid disposal type");
    if (proceedsCents < 0) throw new Error("Proceeds can't be negative");
    if (disposalType === "scrap" && proceedsCents > 0) throw new Error("Scrapped assets can't have proceeds — record it as a sale or trade instead");

    // Atomic claim — two concurrent dispose attempts on the same asset must
    // not both post the removal entry.
    const [asset] = await db
      .update(fixedAssets)
      .set({ status: "disposing" })
      .where(and(eq(fixedAssets.orgId, o.id), eq(fixedAssets.id, assetId), eq(fixedAssets.status, "active")))
      .returning();
    if (!asset) throw new Error("Asset not found or already disposed");

    try {
      const depRows = await db
        .select({ credit: journalLines.creditCents })
        .from(journalLines)
        .innerJoin(journalEntries, eq(journalLines.entryId, journalEntries.id))
        .where(and(
          eq(journalEntries.orgId, o.id),
          eq(journalEntries.sourceType, "depreciation"),
          eq(journalEntries.sourceId, assetId),
          eq(journalLines.accountId, asset.depreciationAccountId),
        ));
      const accumulatedDepCents = depRows.reduce((s, r) => s + r.credit, 0);
      const netBookValueCents = asset.purchaseCostCents - accumulatedDepCents;
      const gainLossCents = proceedsCents - netBookValueCents; // positive = gain, negative = loss

      let bank: { id: number; accountId: number } | undefined;
      if (proceedsCents > 0) {
        if (!bankAccountId) throw new Error(`Select which account received the ${disposalType === "trade" ? "trade-in" : "disposal"} proceeds`);
        const [b] = await db.select().from(bankAccounts).where(and(eq(bankAccounts.orgId, o.id), eq(bankAccounts.id, bankAccountId))).limit(1);
        if (!b) throw new Error("Bank account not found");
        bank = b;
      }

      const gainLossAccountId = await ensureAccount("7200", "Gain/Loss on Asset Disposal", "income", "other_income");

      const lines: PostLine[] = [
        { accountId: asset.depreciationAccountId, debitCents: accumulatedDepCents },
        { accountId: asset.assetAccountId, creditCents: asset.purchaseCostCents },
      ];
      if (bank && proceedsCents > 0) lines.push({ accountId: bank.accountId, debitCents: proceedsCents });
      if (gainLossCents > 0) lines.push({ accountId: gainLossAccountId, creditCents: gainLossCents });
      else if (gainLossCents < 0) lines.push({ accountId: gainLossAccountId, debitCents: -gainLossCents });

      const entryId = await postEntry({
        date: disposalDate,
        memo: `${DISPOSAL_LABEL[disposalType]}: ${asset.name}`,
        sourceType: "asset_disposal",
        sourceId: asset.id,
        lines,
      });

      if (bank && proceedsCents > 0) {
        await mirrorBankTxn({
          bankAccountId: bank.id,
          date: disposalDate,
          description: `${DISPOSAL_LABEL[disposalType]}: ${asset.name}`,
          amountCents: proceedsCents,
          journalEntryId: entryId,
          externalRef: `assetdisp:${asset.id}`,
        });
      }

      await db.update(fixedAssets).set({ status: "disposed", disposalType }).where(and(eq(fixedAssets.orgId, o.id), eq(fixedAssets.id, assetId)));
      await logAudit({
        action: "dispose",
        module: "items",
        recordId: assetId,
        recordLabel: asset.name,
        detail: `${DISPOSAL_LABEL[disposalType]} — net book value ${(netBookValueCents / 100).toFixed(2)}, proceeds ${(proceedsCents / 100).toFixed(2)}, ${gainLossCents >= 0 ? "gain" : "loss"} ${(Math.abs(gainLossCents) / 100).toFixed(2)}`,
      });

      revalidatePath("/accounting/assets");
      return { success: true };
    } catch (e) {
      await db.update(fixedAssets).set({ status: "active" }).where(and(eq(fixedAssets.orgId, o.id), eq(fixedAssets.id, assetId), eq(fixedAssets.status, "disposing")));
      throw e;
    }
}
