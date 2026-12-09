/**
 * The org's own settings row in a backup, keyed by database column name.
 *
 * Backups used to store this row as Drizzle returns it (camelCase:
 * nextInvoiceNo, brandColor…), while the restore writes it back by column
 * name (next_invoice_no, brand_color…). Only single-word columns matched, so
 * a restore silently kept today's numbering, prefixes, branding and most
 * other settings. Both old and new backups go through this before a restore.
 *
 * No database imports: unit-tested on its own.
 */
import { getTableColumns } from "drizzle-orm";
import { org } from "@/db/schema";

const COLUMN_BY_KEY: Record<string, string> = Object.fromEntries(
  Object.entries(getTableColumns(org)).map(([key, col]) => [key, col.name]),
);

/** Same row with every Drizzle property name replaced by its column name.
 *  Keys that are already column names pass through unchanged. */
export function orgRowByColumn(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[COLUMN_BY_KEY[k] ?? k] = v;
  return out;
}

/** Org columns a restore leaves as they are now: the owner link and id, the
 *  public portal address (another org may have taken the old one), and links
 *  to payment gateways, which are themselves kept current (RESTORE_KEEP_CURRENT). */
export const ORG_ROW_KEEP = new Set([
  "id",
  "user_id",
  "portal_slug",
  "mpesa_till_gateway_id",
  "bill_payout_gateway_id",
  "expense_claim_payout_gateway_id",
]);
