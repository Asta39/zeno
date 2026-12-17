import { db, smsSettings } from "@/db";
import { eq } from "drizzle-orm";
import { decryptConfig } from "@/lib/payments/crypto";
import { sendViaAdvanta } from "./advanta";
import { normalizeKePhone } from "./phone";

export { normalizeKePhone };

export interface SmsResult {
  ok: boolean;
  providerRef?: string;
  error?: string;
  /** The request timed out or was aborted after it may have reached the
   *  provider, so the text may have been delivered. Never retry these. */
  uncertain?: boolean;
}

export interface SmsProviderConfig {
  provider: string;
  config: any; // decrypted provider credentials
}

export async function getOrgSmsConfig(orgId: number): Promise<SmsProviderConfig | null> {
  const { isDemoOrg } = await import("../demo");
  if (isDemoOrg(orgId)) return null; // the demo company never sends SMS
  const [row] = await db.select().from(smsSettings).where(eq(smsSettings.orgId, orgId));
  if (!row || !row.enabled) return null;
  return { provider: row.provider, config: decryptConfig(row.configJson) };
}

export async function sendSms(cfg: SmsProviderConfig, to: string, message: string): Promise<SmsResult> {
  const phone = normalizeKePhone(to);
  if (!phone) return { ok: false, error: `Invalid Kenyan phone number: ${to}` };

  if (cfg.provider === "advanta") {
    return sendViaAdvanta(cfg.config, phone, message);
  }
  return { ok: false, error: `Unknown SMS provider: ${cfg.provider}` };
}
