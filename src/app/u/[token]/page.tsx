import type { Metadata } from "next";
import { lookupUnsubscribe } from "@/lib/unsubscribe";
import { UnsubscribeButton } from "./UnsubscribeButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false } };

/**
 * A button, not an automatic opt-out on page load: mail scanners open every
 * link in an email, and they shouldn't unsubscribe people by doing so.
 */
export default async function UnsubscribePage(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const hit = await lookupUnsubscribe(token).catch(() => null);
  return (
    <div className="min-h-screen bg-gray-50 grid place-items-center px-5">
      <div className="w-full max-w-sm rounded-3xl bg-white border border-gray-100 shadow-sm p-7 text-center">
        <h1 className="text-lg font-semibold mb-3">Unsubscribe</h1>
        {!hit ? (
          <p className="text-[15px] text-gray-600">This link isn't valid. Reply to the email and ask to be removed instead.</p>
        ) : hit.consent === "opted_out" ? (
          <p className="text-[15px]">You're already unsubscribed from {hit.orgName}'s marketing.</p>
        ) : (
          <UnsubscribeButton token={token} orgName={hit.orgName} />
        )}
      </div>
    </div>
  );
}
