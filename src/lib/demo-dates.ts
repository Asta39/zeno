/** Pure date helpers for the demo reset (no database imports, unit-tested). */
import type { OrgBackup } from "./org-backup";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export function shiftDateString(value: string, days: number): string {
  if (days === 0) return value;
  if (DATE_ONLY.test(value)) {
    const d = new Date(`${value}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }
  if (DATE_TIME.test(value)) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    d.setUTCDate(d.getUTCDate() + days);
    // Keep the original's shape: with or without milliseconds/zone.
    const iso = d.toISOString();
    return value.length === iso.length ? iso : value.endsWith("Z") ? iso.replace(/\.\d{3}Z$/, "Z") : iso.slice(0, value.length);
  }
  return value;
}

function shiftRow(row: Record<string, unknown>, days: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k] = typeof v === "string" ? shiftDateString(v, days) : v;
  return out;
}

/** A copy of the snapshot with every date and timestamp moved by `days`. */
export function shiftBackupDates(backup: OrgBackup, days: number): OrgBackup {
  if (days === 0) return backup;
  const tables: OrgBackup["tables"] = {};
  for (const [t, rows] of Object.entries(backup.tables)) tables[t] = rows.map((r) => shiftRow(r, days));
  return { ...backup, org: backup.org ? shiftRow(backup.org, days) : null, tables };
}

export function daysBetween(fromISO: string, toISO: string): number {
  const a = Date.parse(`${fromISO.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toISO.slice(0, 10)}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

