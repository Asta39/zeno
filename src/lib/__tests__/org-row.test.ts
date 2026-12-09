/**
 * The org settings row in a backup must line up with the database columns,
 * or a restore silently skips it (numbering, prefixes, branding…).
 * Pure: no database. Run: npx tsx --test src/lib/__tests__/org-row.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { getTableColumns } from "drizzle-orm";
import { org } from "@/db/schema";
import { ORG_ROW_KEEP, orgRowByColumn } from "../org-row";

test("old camelCase backup rows map onto real org columns", () => {
  const row = orgRowByColumn({ id: 7, name: "Kamau Print & Brand", nextInvoiceNo: 413, brandColor: "#0F766E", invoicePrefix: "INV-", lockDate: "2026-11-30" });
  assert.deepEqual(row, { id: 7, name: "Kamau Print & Brand", next_invoice_no: 413, brand_color: "#0F766E", invoice_prefix: "INV-", lock_date: "2026-11-30" });
});

test("rows already keyed by column name pass through unchanged", () => {
  const row = { next_invoice_no: 413, brand_color: "#0F766E", portal_slug: "kamau" };
  assert.deepEqual(orgRowByColumn(row), row);
});

test("every org property has a column, and the restore can write all but the kept ones", () => {
  const columns = Object.values(getTableColumns(org)).map((c) => c.name);
  const fromProps = Object.keys(orgRowByColumn(Object.fromEntries(Object.keys(getTableColumns(org)).map((k) => [k, null]))));
  assert.deepEqual(fromProps.sort(), [...columns].sort());
  for (const keep of ORG_ROW_KEEP) assert.ok(columns.includes(keep), `${keep} is not an org column`);
  assert.ok(columns.includes("next_invoice_no") && !ORG_ROW_KEEP.has("next_invoice_no"), "numbering must be restored");
});
