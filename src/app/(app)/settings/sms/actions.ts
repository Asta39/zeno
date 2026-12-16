"use server";

import { assertNotDemoGuest } from "@/lib/demo";
import { db, smsSettings } from "@/db";
import { eq } from "drizzle-orm";
import { requirePerm } from "@/lib/guard";
import { getOrg, withOrg } from "@/lib/org";
import { encryptConfig, decryptConfig } from "@/lib/payments/crypto";
import { getOrgSmsConfig, sendSms } from "@/lib/sms";
import { revalidatePath } from "next/cache";

export async function saveSmsSettingsAction(formData: FormData) {
  await assertNotDemoGuest("changing SMS settings");
  return withOrg(async () => {
    await requirePerm("settings");
    const o = await getOrg();

    const enabled = formData.get("enabled") === "on";
    // Optional, in KSh with up to 2 decimals; stored as cents. Blank clears it.
    const priceRaw = String(formData.get("pricePerSms") ?? "").trim().replace(/,/g, "");
    let pricePerSmsCents: number | null = null;
    if (priceRaw) {
      const price = Number(priceRaw);
      if (!Number.isFinite(price) || price < 0 || price > 100) return { error: "Enter the price per SMS in KSh, e.g. 0.80" };
      pricePerSmsCents = Math.round(price * 100);
    }
    const config: any = {
      apiKey: formData.get("apiKey") as string,
      partnerId: formData.get("partnerId") as string,
      senderId: formData.get("senderId") as string,
    };

    const [existing] = await db.select().from(smsSettings).where(eq(smsSettings.orgId, o.id));

    if (existing) {
      const old = decryptConfig(existing.configJson) || {};
      config.apiKey = config.apiKey || old.apiKey;
      config.partnerId = config.partnerId || old.partnerId;
      config.senderId = config.senderId || old.senderId;
    }

    let configJson: string;
    try {
      configJson = encryptConfig(config);
    } catch (e: any) {
      return { error: e.message || "Failed to encrypt configuration" };
    }

    if (existing) {
      await db.update(smsSettings).set({
        enabled,
        configJson,
        pricePerSmsCents,
        updatedAt: new Date().toISOString(),
      }).where(eq(smsSettings.id, existing.id));
    } else {
      await db.insert(smsSettings).values({
        orgId: o.id,
        provider: "advanta",
        enabled,
        configJson,
        pricePerSmsCents,
        createdAt: new Date().toISOString(),
      });
    }

    revalidatePath("/settings/sms");
    revalidatePath("/marketing/sms", "layout");
    return { success: true };
  });
}

export async function sendTestSmsAction(phone: string) {
  await assertNotDemoGuest("sending SMS");
  return withOrg(async () => {
    await requirePerm("settings");
    const o = await getOrg();

    const cfg = await getOrgSmsConfig(o.id);
    if (!cfg) return { error: "SMS is not enabled — save your Advanta settings first" };

    const result = await sendSms(cfg, phone, `Test message from ${o.name || "Zeno"} — SMS receipts are working.`);
    if (!result.ok) return { error: result.error || "Send failed" };
    return { success: true };
  });
}
