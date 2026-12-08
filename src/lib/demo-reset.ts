/**
 * Nightly reset of the public demo company (docs/DEMO-SANDBOX.md §7).
 *
 * The "golden" snapshot is stored at demo-golden/latest.json, outside the
 * <orgId>/ folder that the nightly backup cron prunes. Each night the demo
 * org is restored from it with every date moved forward by the days since
 * the snapshot was taken, so the tour's "Friday" story never goes stale.
 */
import { createAdminClient } from "@/lib/supabase/admin";
import { BUCKET, buildOrgBackup, ensureBucket, type OrgBackup } from "./org-backup";
import { restoreOrgFromBackup } from "./org-restore";
import { demoOrgId } from "./demo";
import { daysBetween, shiftBackupDates } from "./demo-dates";
export { daysBetween, shiftBackupDates, shiftDateString } from "./demo-dates";

export const DEMO_GOLDEN_PATH = "demo-golden/latest.json";

/** Owner-run, after seeding: store the current demo org as the golden copy. */
export async function saveDemoGolden(): Promise<{ path: string; rows: number }> {
  const orgId = demoOrgId();
  if (!orgId) throw new Error("DEMO_ORG_ID is not set");
  const backup = await buildOrgBackup(orgId);
  await ensureBucket(); // a fresh project has no bucket yet
  const supabase = createAdminClient();
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(DEMO_GOLDEN_PATH, JSON.stringify(backup), { contentType: "application/json", upsert: true });
  if (error) throw error;
  return { path: DEMO_GOLDEN_PATH, rows: Object.values(backup.rowCounts).reduce((s, n) => s + n, 0) };
}

export async function resetDemoOrg(today = new Date().toISOString()): Promise<{ shiftedDays: number; restored: number }> {
  const orgId = demoOrgId();
  if (!orgId) throw new Error("DEMO_ORG_ID is not set");
  const supabase = createAdminClient();
  const { data, error } = await supabase.storage.from(BUCKET).download(DEMO_GOLDEN_PATH);
  if (error || !data) throw error || new Error("Demo golden snapshot not found");
  const golden = JSON.parse(await data.text()) as OrgBackup;
  if (golden.orgId !== orgId) throw new Error(`Golden snapshot is for org ${golden.orgId}, not the demo org ${orgId}`);
  const shiftedDays = daysBetween(golden.generatedAt, today);
  const restoredCounts = await restoreOrgFromBackup(orgId, shiftBackupDates(golden, shiftedDays));
  return { shiftedDays, restored: Object.values(restoredCounts).reduce((s, n) => s + n, 0) };
}

