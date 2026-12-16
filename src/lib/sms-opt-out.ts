/**
 * Server-only: the short opt-out link every marketing SMS ends with
 * (`<host>/s/<code>`), shared by SMS campaigns and SMS sequence steps.
 */
import "server-only";
import { appOrigin } from "@/lib/receipts/tokens";
import { unsubscribeSecret } from "@/lib/marketing-mailer";
import { signShortOptOut } from "@/lib/unsubscribe-token";

/** The host opt-out links use, without the scheme, e.g. `zenobooks.co.ke`. */
export async function optOutHost(): Promise<string> {
  const origin = await appOrigin();
  return origin.replace(/^https?:\/\//, "") || "zenobooks.co.ke";
}

/** One contact's opt-out link on `host`. Pass `secret` when making many. */
export function optOutLink(host: string, contactId: number, secret: string = unsubscribeSecret()): string {
  return `${host}/s/${signShortOptOut(contactId, secret)}`;
}
