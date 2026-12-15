import { NextResponse } from "next/server";
import { runDueRecurring } from "@/lib/phase-a-actions";
import { db, org } from "@/db";
import { orgContext } from "@/lib/org";
import { logCronRun } from "@/lib/cron-log";
import { runPrepaidAmortization } from "@/lib/prepaid";
import { todayISO } from "@/lib/money";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const started = Date.now();
  try {
    const authHeader = request.headers.get("authorization");
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return new Response("Unauthorized", { status: 401 });
    }

    const orgs = await db.select({ id: org.id }).from(org);
    let totalCreated = 0;
    let prepaidPosted = 0;
    const prepaidErrors: string[] = [];
    const today = todayISO();

    for (const o of orgs) {
      await orgContext.run(o.id, async () => {
        const { created } = await runDueRecurring();
        totalCreated += created;
        // Prepaid schedules: post each month's share once its 1st arrives.
        // Isolated so one org's failure doesn't stop the rest.
        try {
          const r = await runPrepaidAmortization(today);
          prepaidPosted += r.posted;
          prepaidErrors.push(...r.errors.map((e) => `org ${o.id}: ${e}`));
        } catch (e) {
          prepaidErrors.push(`org ${o.id}: ${String(e)}`);
        }
      });
    }

    const summary = `${totalCreated} document(s) created, ${prepaidPosted} prepaid month(s) expensed across ${orgs.length} org(s)`;
    if (prepaidErrors.length) console.error("Prepaid amortization errors:", prepaidErrors);
    await logCronRun("recurring", prepaidErrors.length ? "error" : "success", prepaidErrors.length ? `${summary}; prepaid errors: ${prepaidErrors.slice(0, 5).join(" | ")}` : summary, Date.now() - started);
    return NextResponse.json({ success: true, created: totalCreated, prepaidPosted, prepaidErrors });
  } catch (error) {
    console.error("Cron recurring error:", error);
    await logCronRun("recurring", "error", String(error), Date.now() - started);
    return NextResponse.json({ success: false, error: String(error) }, { status: 500 });
  }
}
