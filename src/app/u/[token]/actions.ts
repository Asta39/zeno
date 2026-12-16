"use server";

import { applyUnsubscribe } from "@/lib/unsubscribe";

export async function confirmUnsubscribeAction(token: string): Promise<{ ok: boolean }> {
  const res = await applyUnsubscribe(token).catch(() => ({ ok: false }));
  return { ok: res.ok };
}
