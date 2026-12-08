import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { DEMO_INVOICE_COOKIE } from "@/lib/demo-tour";
import { DEMO_COOKIE } from "@/lib/demo";
import { isPageNavigation } from "@/lib/supabase/middleware";

export const dynamic = "force-dynamic";

const ALLOWED = new Set(["/", "/signup", "/login", "/pricing"]);

/** Leave the demo: sign the shared guest out so /signup and the marketing
 *  site behave normally, then go where the visitor asked. */
export async function GET(req: NextRequest) {
  const to = req.nextUrl.searchParams.get("to") ?? "/";
  // Background fetches (service worker, prefetch, client router) must never
  // sign the visitor out. A client-router fetch gets this non-RSC reply and
  // falls back to a full page load of the same URL, which does sign out.
  if (!isPageNavigation(req)) {
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }
  const supabase = await createServerClient();
  // "local": end only this browser's session. The default ("global") would
  // sign out every visitor, because they all share one guest account.
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  const res = NextResponse.redirect(new URL(ALLOWED.has(to) ? to : "/", req.url));
  res.cookies.delete(DEMO_COOKIE);
  res.cookies.delete(DEMO_INVOICE_COOKIE);
  return res;
}
