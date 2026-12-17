import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { rateLimit, clientIp } from "@/lib/rate-limit";

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;

  // Provider webhooks authenticate themselves (URL token / HMAC signature),
  // never via a browser session — a redirect to /login would silently drop
  // every payment callback.
  if (path.startsWith("/api/payments/webhook/") || path === "/api/payments/intasend") {
    // Generous ceiling — providers retry, but nobody legitimate sends 300/min
    if (!rateLimit(`wh:${clientIp(request)}`, 300, 60_000)) {
      return new NextResponse("Too many requests", { status: 429 });
    }
    return;
  }
  // Cron routes authenticate with CRON_SECRET themselves; a login redirect
  // would make Vercel cron "succeed" against /login without running anything.
  if (path.startsWith("/api/cron/")) {
    return;
  }
  // Static public downloads (e.g. the docs PDF) — no session needed.
  if (path.startsWith("/docs/")) {
    return;
  }
  // Public receipt links: the token in the URL is the credential.
  // Customer portal (/p/) authenticates with its own phone+OTP session.
  // Rate-limited to blunt token brute-forcing and scraping.
  // Tracked short links (/l/) and marketing opt-out pages (/u/ for email,
  // /s/ for SMS, /api/unsubscribe/) are public too: the code or signed
  // token is the key.
  if (path.startsWith("/r/") || path.startsWith("/p/") || path.startsWith("/portal/") || path.startsWith("/l/") || path.startsWith("/u/") || path.startsWith("/s/") || path.startsWith("/api/unsubscribe/")) {
    if (!rateLimit(`pub:${clientIp(request)}`, 60, 60_000)) {
      return new NextResponse("Too many requests", { status: 429 });
    }
    return;
  }
  // Demo entry signs in a shared guest: cap how fast one address can do it.
  if (path === "/demo") {
    if (!rateLimit(`demo:${clientIp(request)}`, 20, 60_000)) {
      return new NextResponse("Too many requests", { status: 429 });
    }
  }
  // Homepage: a visitor with no Supabase session cookie can't be signed in,
  // so skip the auth round trip (about half a second) and serve the static
  // page straight away. Anyone with a session cookie still goes through
  // updateSession, which sends signed-in users to /home.
  if (path === "/" && !hasSupabaseSessionCookie(request)) {
    if (request.cookies.get("zeno_returning")) return redirectTo(request, "/login");
    return;
  }
  return await updateSession(request);
}

/** Supabase SSR stores the session as sb-<project>-auth-token, split into
 *  .0/.1 chunks when large. */
function hasSupabaseSessionCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));
}

function redirectTo(request: NextRequest, pathname: string) {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico, sitemap.xml, robots.txt
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
