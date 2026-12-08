export type GatewayId = "mpesa_daraja" | "kopokopo";

import { getMpesaDarajaGateway } from "./mpesaDaraja";
import { getKopoKopoGateway } from "./kopokopo";
import { isDemoOrg } from "../demo";

export interface GatewayOrgConfig {
  orgId?: number;
  gatewayId: string;
  configJson: string | null;
  environment: string;
  webhookSecret?: string | null;
}

export interface PaymentGateway {
  id: GatewayId;
  /** Prompt a customer's phone to pay (STK push / incoming payment). */
  requestPayment(input: {
    phone: string;
    amountCents: number;
    accountRef: string;   // invoice number — echoed back in the callback
    description: string;
    payerName?: string;
    payerEmail?: string;
  }): Promise<{ providerRef: string }>;
  /** Send money out (pay a bill). */
  payOut(input: {
    destination: string;  // phone | till | paybill
    destinationType: "phone" | "till" | "paybill";
    /** Account number at the receiving paybill (required for paybill). */
    accountNumber?: string;
    amountCents: number;
    accountRef?: string;
    /** Who's being paid — some providers validate this as a person's name. */
    payeeName?: string;
    payeeEmail?: string;
    reason: string;
  }): Promise<{ providerRef: string }>;
  /** Verify + normalize an inbound webhook/callback into a common shape.
   *  Throws on signature verification failure; returns null for
   *  unrecognized payloads. */
  parseInbound(req: Request): Promise<InboundResult | null>;
  /** Register C2B confirmation/validation URLs with the provider (Daraja paybill). */
  registerC2b?(): Promise<void>;
  /** Actively re-fetch a payout's current status by its own request id — a
   *  backstop for when the provider's webhook callback never arrives (Kopo
   *  Kopo has been observed doing this for every single payout in
   *  production). Returns the same InboundResult shape parseInbound would
   *  have produced from the equivalent webhook delivery, or null if still
   *  in progress. Optional: only gateways with a real status-check
   *  endpoint implement it. */
  checkPayoutStatus?(requestId: string): Promise<InboundResult | null>;
  /** Same idea as checkPayoutStatus, for an inbound STK/incoming-payment
   *  request instead of an outbound payout — the webhook path for these is
   *  equally unreliable. Optional: only gateways with a real status-check
   *  endpoint implement it. */
  checkIncomingPaymentStatus?(requestId: string): Promise<InboundResult | null>;
}

export interface InboundPayment {
  providerRef: string;      // idempotency key (M-Pesa receipt / KK id)
  /** "in" = customer payment received, "out" = payout result. Default "in". */
  direction?: "in" | "out";
  amountCents: number;
  payerPhone?: string;
  payerName?: string;
  accountRef?: string;      // what the customer typed (invoice number, if paybill)
  /** Provider ref of the originating request (e.g. Daraja CheckoutRequestID),
   *  used to reconcile against the pending event created at push time. */
  requestRef?: string;
  paidAt: string;
  raw: unknown;             // full payload, stored for audit
}

/** A callback for a request that failed or was cancelled by the customer. */
export interface InboundFailure {
  failed: true;
  requestRef: string;
  raw: unknown;
}

export type InboundResult = InboundPayment | InboundFailure;

export function isInboundFailure(r: InboundResult): r is InboundFailure {
  return (r as InboundFailure).failed === true;
}

export function appBaseUrl(): string {
  const url = process.env.NEXT_PUBLIC_APP_URL;
  if (!url) throw new Error("NEXT_PUBLIC_APP_URL is not set — cannot build gateway callback URLs");
  return url.replace(/\/$/, "");
}

export function getGateway(orgConfig: GatewayOrgConfig): PaymentGateway {
  // Public demo company: never talk to a real provider (docs/DEMO-SANDBOX.md).
  if (isDemoOrg(orgConfig.orgId)) return getSimulatedGateway(orgConfig.gatewayId as GatewayId);
  if (orgConfig.gatewayId === "mpesa_daraja") {
    return getMpesaDarajaGateway(orgConfig);
  }
  if (orgConfig.gatewayId === "kopokopo") {
    return getKopoKopoGateway(orgConfig);
  }
  throw new Error(`Unknown gateway: ${orgConfig.gatewayId}`);
}

/** Stand-in gateway for the demo org. requestPayment hands back a fake
 *  reference (the caller then completes it via applySimulatedDemoPayment);
 *  everything that would move money or touch a provider refuses. */
export function getSimulatedGateway(id: GatewayId): PaymentGateway {
  const refuse = async (): Promise<never> => {
    throw new Error("This is a demo company, so paying out money is switched off. Start your free trial to do this in your own company.");
  };
  return {
    id,
    async requestPayment() {
      return { providerRef: `DEMO-${Date.now().toString(36).toUpperCase()}` };
    },
    payOut: refuse,
    async parseInbound() {
      return null;
    },
    registerC2b: refuse,
  };
}
