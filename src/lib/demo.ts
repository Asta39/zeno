/**
 * Public demo sandbox (docs/DEMO-SANDBOX.md).
 *
 * One shared company (DEMO_ORG_ID) that anonymous visitors enter from /demo
 * as a single shared guest login with the role "demo_guest". Guests can look
 * at everything and create/edit day-to-day records, but anything destructive,
 * any setting, and anything that would leave the system is refused here.
 */

import { AsyncLocalStorage } from "node:async_hooks";

export const DEMO_GUEST_ROLE = "demo_guest";

/** Set while the system itself acts in a guest's request (the simulated
 *  M-Pesa callback), so locks meant for the guest don't block it. */
const demoSystemContext = new AsyncLocalStorage<true>();
export function runAsDemoSystem<T>(fn: () => Promise<T>): Promise<T> {
  return demoSystemContext.run(true, fn);
}

/** Modules a demo guest can open. Settings, staff, payouts, campaigns
 *  (bulk SMS) and staff self-service are deliberately absent. */
export const DEMO_GUEST_PERMS = [
  "dashboard",
  "financials",
  "contacts",
  "marketing",
  "marketing_financials",
  "pipeline",
  "quotes",
  "invoices",
  "credit_notes",
  "expenses",
  "bills",
  "purchase_orders",
  "items",
  "banking",
  "view_all_documents",
  "payroll",
  "fixed_assets",
  "vat3",
  "accountant",
  "reports",
  "kpis_team",
] as const;

export function demoOrgId(): number | null {
  const raw = process.env.DEMO_ORG_ID;
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function isDemoOrg(orgId: number | null | undefined): boolean {
  const id = demoOrgId();
  return id !== null && orgId === id;
}

/** True for the shared guest login inside the demo org, never for the owner
 *  or for scripts (which act as owner). */
export function isDemoGuest(access: { orgId: number; role: string; isOwner: boolean } | null | undefined): boolean {
  return !!access && !access.isOwner && access.role === DEMO_GUEST_ROLE && isDemoOrg(access.orgId);
}

export class DemoBlockedError extends Error {
  readonly demoBlocked = true;
  constructor(what: string) {
    super(
      `This is a demo company, so ${what} is switched off. Start your free trial to do this in your own company.`,
    );
    this.name = "DemoBlockedError";
  }
}

/** Throw if the current request is the demo guest. Call at the top of every
 *  destructive or settings action. Cheap: getAccess is memoised per request. */
export async function assertNotDemoGuest(what: string): Promise<void> {
  if (demoOrgId() === null) return; // demo not configured: no-op everywhere
  const { getAccess } = await import("./access");
  const access = await getAccess().catch(() => null);
  if (isDemoGuest(access)) throw new DemoBlockedError(what);
}

/** The tour's story documents (set after seeding): DEMO_TOUR_QUOTE_ID and
 *  DEMO_TOUR_INVOICE_ID. Guests can view and pay them, never edit them. */
export function demoTourDocs(): { quoteId: number | null; invoiceId: number | null } {
  const n = (v: string | undefined) => {
    const x = Number(v);
    return Number.isInteger(x) && x > 0 ? x : null;
  };
  return { quoteId: n(process.env.DEMO_TOUR_QUOTE_ID), invoiceId: n(process.env.DEMO_TOUR_INVOICE_ID) };
}

export function demoLockedDocIds(): Set<number> {
  const { quoteId, invoiceId } = demoTourDocs();
  return new Set([quoteId, invoiceId].filter((x): x is number => x !== null));
}

/** Non-httpOnly marker cookie set at /demo so the middleware and the error
 *  page can tell a demo visitor apart. Carries no authority by itself. */
export const DEMO_COOKIE = "zeno_demo";

/** Guests can view and pay the tour documents (the seeded ones and every
 *  visitor's own copy, src/lib/demo-tour.ts) but never edit or credit them. */
export async function assertDocNotLocked(docId: number): Promise<void> {
  if (demoOrgId() === null) return; // demo not configured: no-op everywhere
  if (demoSystemContext.getStore()) return;
  const { getAccess } = await import("./access");
  const access = await getAccess().catch(() => null);
  if (!isDemoGuest(access)) return; // real users never pay for the lookup below
  if (demoLockedDocIds().has(docId)) throw new DemoBlockedError("changing the tour job");
  const { isTourDoc } = await import("./demo-tour");
  if (await isTourDoc(docId)) throw new DemoBlockedError("changing the tour job");
}

/** For actions that report failure as `{ error }` instead of throwing:
 *  returns the error result for the demo guest, else null. */
export async function demoBlockedResult(what: string): Promise<{ error: string } | null> {
  try {
    await assertNotDemoGuest(what);
    return null;
  } catch (e) {
    if (e instanceof DemoBlockedError) return { error: e.message };
    throw e;
  }
}

/** Phone shown in the simulated prompt: keeps the first 4 and last 3 digits. */
export function maskPhone(phone: string): string {
  const d = phone.replace(/\D/g, "");
  const local = d.startsWith("254") ? "0" + d.slice(3) : d;
  return local.length >= 7 ? `${local.slice(0, 4)} *** ${local.slice(-3)}` : "the customer's phone";
}
