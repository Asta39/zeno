import { NextResponse } from "next/server";
import { resetDemoOrg } from "@/lib/demo-reset";
import { demoOrgId } from "@/lib/demo";
import { logCronRun } from "@/lib/cron-log";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** 02:30 EAT: put the public demo company back to its golden state. */
export async function GET(request: Request) {
  const started = Date.now();
  const authHeader = request.headers.get("authorization");
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (!demoOrgId()) return NextResponse.json({ skipped: "DEMO_ORG_ID not set" });
  try {
    const result = await resetDemoOrg();
    await logCronRun("demo-reset", "success", `restored ${result.restored} rows, dates +${result.shiftedDays}d`, Date.now() - started);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error("Cron demo-reset error:", error);
    await logCronRun("demo-reset", "error", String(error), Date.now() - started);
    return NextResponse.json({ success: false, error: String(error) }, { status: 500 });
  }
}
