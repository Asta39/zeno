import Image from "next/image";
import { AfterTrialSteps, PlanRequest } from "./PlanPicker";

const SUPPORT_PHONE = "+254115706542";
const SUPPORT_PHONE_WA = "254115706542";

/** Plan keys for the org's stated preference from the welcome screen. */
const PLAN_BY_PREF: Record<string, string> = {
  crm: "crm",
  crm_accounting: "crm_accounting",
  crm_payroll: "crm_payroll",
  all: "crm_accounting_payroll",
};

/** Full-page notice that replaces the app shell when an org is locked.
 *  After a trial it shows the same plans and prices as the pricing page,
 *  with a request form; a suspended paid org just gets the contact options. */
export function LockedScreen({
  orgName,
  trialEnded,
  trialEndsAt,
  modulePreference,
  memberName,
  phone,
  email,
  perStaffFeeKes,
}: {
  orgName: string;
  trialEnded: boolean;
  trialEndsAt: string;
  modulePreference: string | null;
  memberName: string;
  phone: string;
  email: string;
  perStaffFeeKes: number;
}) {
  const who = orgName || "This account";
  return (
    <div className="min-h-screen bg-[var(--color-ink-50)]">
      <div className="max-w-3xl mx-auto px-4 py-10 sm:py-16 space-y-10">
        <div className="text-center">
          <Image
            src="/site/zeno-mark.png"
            alt="Zeno"
            width={34}
            height={32}
            unoptimized
            className="mx-auto"
          />
          <div className="mt-6 inline-flex items-center rounded-full border border-[var(--color-ink-200)] bg-white px-3 py-1 text-[12px] font-medium text-[var(--color-ink-600)]">
            {trialEnded ? "Trial ended" : "Access paused"}
          </div>
          <h1 className="mt-4 text-[34px] sm:text-[44px] leading-[1.05] font-semibold tracking-tight text-[var(--color-ink-900)]">
            {trialEnded
              ? "Pick a plan to keep going."
              : `${who}'s access is paused.`}
          </h1>
          <p className="mt-4 text-[15px] text-[var(--color-ink-600)] max-w-lg mx-auto">
            {trialEnded
              ? `${who}'s books are safe. Everything you entered is still there, and it all opens again as soon as your plan is set up.`
              : "Your books are safe and nothing has been deleted. Call or WhatsApp us and we'll get you back in."}
          </p>
        </div>

        {trialEnded && (
          <>
            <PlanRequest
              orgName={orgName}
              defaultName={memberName}
              defaultPhone={phone}
              defaultEmail={email}
              defaultPlan={
                modulePreference ? PLAN_BY_PREF[modulePreference] : null
              }
              perStaffFeeKes={perStaffFeeKes}
            />
            <AfterTrialSteps
              endsOn={trialEndsAt}
              ended
              perStaffFeeKes={perStaffFeeKes}
            />
          </>
        )}

        <div className="flex flex-col items-center gap-3">
          {trialEnded && (
            <div className="text-[13px] text-[var(--color-ink-500)]">
              Rather talk it through?
            </div>
          )}
          <div className="flex items-center justify-center gap-3">
            <a
              href={`tel:${SUPPORT_PHONE}`}
              className="rounded-full border border-[var(--color-ink-200)] bg-white hover:border-[var(--color-ink-400)] text-[13.5px] font-medium px-5 py-2.5"
            >
              Call us
            </a>
            <a
              href={`https://wa.me/${SUPPORT_PHONE_WA}`}
              target="_blank"
              rel="noreferrer"
              className="rounded-full border border-[var(--color-ink-200)] bg-white hover:border-[var(--color-ink-400)] text-[13.5px] font-medium px-5 py-2.5"
            >
              WhatsApp
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
