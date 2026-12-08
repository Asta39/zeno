import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { DEMO_COOKIE, DEMO_GUEST_ROLE, demoOrgId, demoTourDocs } from "@/lib/demo";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEMO_INVOICE_COOKIE, createVisitorTourInvoice } from "@/lib/demo-tour";
import { db, members } from "@/db";
import { and, eq } from "drizzle-orm";

async function restoreGuestLogin(email: string, password: string) {
  const orgId = demoOrgId();
  if (!orgId) return;
  const [m] = await db
    .select({ userId: members.userId })
    .from(members)
    .where(and(eq(members.orgId, orgId), eq(members.role, DEMO_GUEST_ROLE)))
    .limit(1);
  if (!m) return;
  const { error } = await createAdminClient().auth.admin.updateUserById(m.userId, { email, password, email_confirm: true });
  if (error) console.error("Could not restore the demo guest login:", error.message);
}

export const dynamic = "force-dynamic";

/** Public entry to the demo company: sign in as the shared guest and land
 *  on the tour's first step. No signup, no form. */
export async function GET(req: NextRequest) {
  const home = new URL("/", req.url);
  const email = process.env.DEMO_GUEST_EMAIL;
  const password = process.env.DEMO_GUEST_PASSWORD;
  const { quoteId } = demoTourDocs();
  if (!demoOrgId() || !email || !password) return NextResponse.redirect(home);

  const supabase = await createServerClient();
  let { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    // A visitor could change the shared guest's password or email from the
    // browser. Put the login back from env and try once more.
    console.error("Demo sign-in failed, restoring the guest login:", error.message);
    await restoreGuestLogin(email, password);
    ({ error } = await supabase.auth.signInWithPassword({ email, password }));
    if (error) {
      console.error("Demo sign-in still failing:", error.message);
      return NextResponse.redirect(home);
    }
  }

  // The company is shared, so each visitor gets their own copy of the tour
  // invoice (KSh 45,000 due) and pays only that one. Two visitors at once
  // never touch each other's invoice. If the copy fails, the tour falls back
  // to the seeded invoice rather than blocking the visit.
  const visitorInvoiceId = await createVisitorTourInvoice().catch((e) => {
    console.error("Could not create the visitor's tour invoice:", e);
    return null;
  });

  const target = new URL(quoteId ? `/sales/quotes/${quoteId}` : "/home", req.url);
  target.searchParams.set("tour", "1");
  // Keep UTM tags so PostHog can attribute the demo start.
  for (const [k, v] of req.nextUrl.searchParams) if (k.startsWith("utm_")) target.searchParams.set(k, v);

  const res = NextResponse.redirect(target);
  res.cookies.set(DEMO_COOKIE, "1", { path: "/", maxAge: 60 * 60 * 24, sameSite: "lax" });
  if (visitorInvoiceId) {
    res.cookies.set(DEMO_INVOICE_COOKIE, String(visitorInvoiceId), { path: "/", maxAge: 60 * 60 * 24, sameSite: "lax", httpOnly: true, secure: req.nextUrl.protocol === "https:" });
  } else {
    res.cookies.delete(DEMO_INVOICE_COOKIE);
  }
  return res;
}
