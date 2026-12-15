import { db, fixedAssets, journalEntries, journalLines } from "@/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { postEntry } from "./posting";

export interface DepreciationResult {
  assetId: number;
  assetName: string;
  monthlyExpenseCents: number;
  journalEntryId?: number;
  /** Set when nothing was posted for this asset on purpose. */
  skipped?: "already_run" | "fully_depreciated";
  error?: string;
}

/**
 * Runs straight-line depreciation for all active assets in an org for a given month.
 *
 * Safe to run more than once: an asset that already has depreciation in the
 * run's month is skipped, and an asset stops once its accumulated
 * depreciation reaches cost − salvage (the last month posts only the
 * remainder). Before this, every run posted another full month for every
 * active asset forever — running twice double-posted, and a 1-month asset
 * kept expensing its whole cost every month.
 *
 * @param orgId The organization ID
 * @param date YYYY-MM-DD representing the end of the month to run depreciation for
 */
export async function runMonthlyDepreciation(orgId: number, date: string): Promise<DepreciationResult[]> {
  const assets = await db.select().from(fixedAssets).where(
    and(
      eq(fixedAssets.orgId, orgId),
      eq(fixedAssets.status, "active")
    )
  );
  if (assets.length === 0) return [];

  // Depreciation already booked per asset — in total and in the run's month —
  // netting any reversals so a voided month can be re-run.
  const month = date.slice(0, 7);
  const booked = await db
    .select({
      assetId: journalEntries.sourceId,
      accountId: journalLines.accountId,
      totalCents: sql<number>`coalesce(sum(${journalLines.creditCents} - ${journalLines.debitCents}), 0)`,
      monthCents: sql<number>`coalesce(sum(case when substr(${journalEntries.date}, 1, 7) = ${month} then ${journalLines.creditCents} - ${journalLines.debitCents} else 0 end), 0)`,
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalLines.entryId, journalEntries.id))
    .where(and(
      eq(journalEntries.orgId, orgId),
      inArray(journalEntries.sourceType, ["depreciation", "depreciation_reversal"]),
      inArray(journalEntries.sourceId, assets.map((a) => a.id)),
    ))
    .groupBy(journalEntries.sourceId, journalLines.accountId);

  const results: DepreciationResult[] = [];

  for (const asset of assets) {
    // Assets bought any time in the run's month or earlier get that month.
    if (asset.purchaseDate.slice(0, 7) > month) continue;

    const depreciableBase = asset.purchaseCostCents - asset.salvageValueCents;
    if (depreciableBase <= 0 || asset.usefulLifeMonths <= 0) continue;

    const monthlyExpense = Math.round(depreciableBase / asset.usefulLifeMonths);
    const row = booked.find((b) => b.assetId === asset.id && b.accountId === asset.depreciationAccountId);
    const accumulated = Number(row?.totalCents ?? 0);
    const thisMonth = Number(row?.monthCents ?? 0);

    if (thisMonth > 0) {
      results.push({ assetId: asset.id, assetName: asset.name, monthlyExpenseCents: 0, skipped: "already_run" });
      continue;
    }
    const remaining = depreciableBase - accumulated;
    let amount = Math.min(monthlyExpense, remaining);
    // Final month takes the rounding remainder instead of leaving a
    // cent-sized extra month (100,000 over 3 → 33,333 + 33,333 + 33,334).
    if (remaining - amount < monthlyExpense / 2) amount = remaining;
    if (amount <= 0) {
      results.push({ assetId: asset.id, assetName: asset.name, monthlyExpenseCents: 0, skipped: "fully_depreciated" });
      continue;
    }

    try {
      const entryId = await postEntry({
        date,
        memo: `Depreciation for ${asset.name} - ${month}`,
        sourceType: "depreciation",
        sourceId: asset.id,
        lines: [
          { accountId: asset.expenseAccountId, debitCents: amount, creditCents: 0 },
          { accountId: asset.depreciationAccountId, debitCents: 0, creditCents: amount },
        ],
      });

      results.push({
        assetId: asset.id,
        assetName: asset.name,
        monthlyExpenseCents: amount,
        journalEntryId: entryId,
      });
    } catch (e: any) {
      results.push({
        assetId: asset.id,
        assetName: asset.name,
        monthlyExpenseCents: amount,
        error: e.message,
      });
    }
  }

  return results;
}
