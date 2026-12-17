import type { Metadata } from "next";
import { lookupShortOptOut } from "@/lib/unsubscribe";
import { OptOutButton } from "./OptOutButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Stop texts", robots: { index: false } };

/**
 * The short opt-out link at the end of marketing texts. Like `/u/`, opting out
 * takes a tap on the button (a server action POST), never the page load:
 * link-preview bots in chat apps fetch every URL they see, and they shouldn't
 * opt people out by doing so. An unknown contact and a bad signature show the
 * same page, so the link reveals nothing about who exists.
 */
export default async function SmsOptOutPage(props: { params: Promise<{ code: string }> }) {
  const { code } = await props.params;
  const hit = await lookupShortOptOut(code).catch(() => null);
  return (
    <div className="min-h-[100dvh] bg-gray-50 flex items-start sm:items-center justify-center px-5 pt-[18vh] sm:pt-0">
      <div className="w-full max-w-sm rounded-3xl bg-white border border-gray-100 shadow-sm p-7 text-center">
        {!hit ? (
          <>
            <h1 className="text-xl font-semibold mb-2">This link isn't valid</h1>
            <p className="text-[15px] text-gray-600">Check you copied the whole link, or contact the business and ask them to stop texting you.</p>
          </>
        ) : hit.consent === "opted_out" ? (
          <>
            <h1 className="text-xl font-semibold mb-2">You're already opted out</h1>
            <p className="text-[15px] text-gray-600">{hit.orgName} won't send you marketing texts or emails.</p>
          </>
        ) : (
          <OptOutButton code={code} orgName={hit.orgName} />
        )}
      </div>
    </div>
  );
}
