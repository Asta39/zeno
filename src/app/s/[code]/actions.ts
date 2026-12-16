"use server";

import { applyShortOptOut } from "@/lib/unsubscribe";

/** Re-verifies the code on the server: the client only ever passes back what was in the link. */
export async function confirmSmsOptOutAction(code: string): Promise<{ ok: boolean }> {
  const res = await applyShortOptOut(code).catch(() => ({ ok: false }));
  return { ok: res.ok };
}
