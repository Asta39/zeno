import { NextResponse } from "next/server";
import { applyUnsubscribe } from "@/lib/unsubscribe";

export const dynamic = "force-dynamic";

/** RFC 8058 one-click unsubscribe: Gmail and Apple Mail POST here from their own button. */
export async function POST(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const res = await applyUnsubscribe(token).catch(() => ({ ok: false }));
  return NextResponse.json({ ok: res.ok }, { status: res.ok ? 200 : 404 });
}
