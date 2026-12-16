import { NextResponse } from "next/server";
import { db, trackedLinks, trackedLinkClicks, marketingCampaigns } from "@/db";
import { and, eq } from "drizzle-orm";
import { nowISO } from "@/lib/money";
import { redirectTarget, isBot, deviceOf, referrerHost } from "@/lib/leads";

export const dynamic = "force-dynamic";

const gone = () =>
  new NextResponse(
    `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Link not available</title><body style="font-family:system-ui;padding:48px 24px;text-align:center;color:#333"><h1 style="font-size:18px">This link isn't available any more</h1><p style="color:#777;font-size:14px">The business may have turned it off.</p></body>`,
    { status: 404, headers: { "content-type": "text/html; charset=utf-8" } },
  );

export async function GET(request: Request, ctx: { params: Promise<{ code: string }> }) {
  const { code: raw } = await ctx.params;
  const code = raw.toLowerCase();
  if (!/^[a-z0-9-]{3,32}$/.test(code)) return gone();
  const [link] = await db.select().from(trackedLinks).where(eq(trackedLinks.code, code));
  if (!link || !link.active) return gone();

  const ua = request.headers.get("user-agent");
  if (!isBot(ua)) {
    // Counting must never block the visitor: a failed insert still redirects.
    await db.insert(trackedLinkClicks).values({
      orgId: link.orgId, linkId: link.id, at: nowISO(), device: deviceOf(ua), referrer: referrerHost(request.headers.get("referer")),
    }).catch((e) => console.error("click log failed", e));
  }
  let campaignName: string | null = null;
  if (link.marketingCampaignId) {
    const [c] = await db.select({ name: marketingCampaigns.name }).from(marketingCampaigns)
      .where(and(eq(marketingCampaigns.orgId, link.orgId), eq(marketingCampaigns.id, link.marketingCampaignId)));
    campaignName = c?.name ?? null;
  }
  const origin = new URL(request.url).origin;
  return NextResponse.redirect(redirectTarget({ ...link, campaignName }, origin), { status: 302, headers: { "cache-control": "no-store" } });
}
