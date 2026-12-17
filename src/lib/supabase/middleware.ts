import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/** Public paths that don't require authentication */
const PUBLIC_PATHS = [
  "/login", "/signup", "/auth/callback", "/forgot-password", "/update-password",
  // Legal pages — must be readable by anyone (Kenya DPA transparency)
  "/privacy", "/terms",
  // Public comparison/landing pages — same marketing surface as "/"
  "/vs", "/features/", "/pricing",
  // PWA assets must be reachable without auth
  "/manifest.webmanifest", "/app-icon", "/sw.js",
  // Link-preview image for the homepage share card — same problem as
  // robots.txt/sitemap.xml had: unauthenticated crawlers/link-unfurlers
  // fetching this need real image bytes back, not a login redirect.
  "/opengraph-image",
  // Public marketing-site AI assistant — anonymous visitors on the landing
  // page hit this; it has no db/access/tools wiring (see marketing-assistant.ts)
  "/api/marketing-chat",
  // Public pricing page's one-time-purchase lead form — submitted before
  // any account/org exists.
  "/api/purchase-request",
  // Public demo company entry/exit (docs/DEMO-SANDBOX.md)
  "/demo",
  // SMS opt-out links (the signed code is the key). src/middleware.ts
  // rate-limits and returns before reaching here; this is the backstop.
  "/s/",
];

/** Exact-match public paths — startsWith would also match every real app
 *  route (everything starts with "/"), so the marketing landing page needs
 *  its own check instead of joining the prefix list above. robots.txt and
 *  sitemap.xml were falling through to this same auth gate and redirecting
 *  crawlers to /login instead of serving actual robots/sitemap content —
 *  the site had zero pages indexed by Google as a direct result. */
const PUBLIC_EXACT_PATHS = ["/", "/robots.txt", "/sitemap.xml"];

/** True for a top-level page load the visitor started (address bar, plain
 *  link, form GET), including one the service worker forwards. False for
 *  the service worker's own fetches, Next prefetches, RSC requests and
 *  server actions. curl sends no Sec-Fetch headers and counts
 *  as a page load. */
export function isPageNavigation(request: NextRequest): boolean {
  if (request.method !== "GET") return false;
  const h = request.headers;
  if (h.get("next-action") || h.get("rsc") || h.get("next-router-prefetch") || h.get("purpose") === "prefetch") return false;
  // Sec-Fetch-Mode, not Sec-Fetch-Dest: once the service worker controls the
  // page it forwards a link click with dest "empty" but mode "navigate",
  // while its own background fetches use mode "cors".
  const mode = h.get("sec-fetch-mode");
  if (mode !== null) return mode === "navigate";
  const dest = h.get("sec-fetch-dest");
  return dest === null || dest === "document";
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Refresh session — MUST NOT remove this block
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some((p) => pathname.startsWith(p)) || PUBLIC_EXACT_PATHS.includes(pathname);

  if (!user && !isPublic) {
    // Not logged in → redirect to /login
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // A demo visitor heading back to the site, signup or login leaves the
  // shared guest session first, instead of being bounced into the app.
  // Only for a real page load: the service worker pre-caches "/" in the
  // background, and Next prefetches and server actions also pass through
  // here. Sending those to /demo/exit signed visitors out a second after
  // they landed.
  if (user && request.cookies.get("zeno_demo")?.value && isPageNavigation(request) && (pathname === "/login" || pathname === "/signup" || pathname === "/")) {
    const url = request.nextUrl.clone();
    url.pathname = "/demo/exit";
    url.search = `?to=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(url);
  }

  // Returning visitor (signed in or up on this device before) whose session
  // has ended: skip the marketing page and go straight to login. Used to live
  // in the homepage itself, which made the page dynamic.
  if (!user && pathname === "/" && request.cookies.get("zeno_returning")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (user && (pathname === "/login" || pathname === "/signup" || pathname === "/")) {
    // Already logged in → redirect to the dashboard, not the marketing page
    const url = request.nextUrl.clone();
    url.pathname = "/home";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}
