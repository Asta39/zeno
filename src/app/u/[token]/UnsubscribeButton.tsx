"use client";

import { useState, useTransition } from "react";
import { confirmUnsubscribeAction } from "./actions";

export function UnsubscribeButton({ token, orgName }: { token: string; orgName: string }) {
  const [state, setState] = useState<"idle" | "done" | "error">("idle");
  const [pending, start] = useTransition();
  if (state === "done") {
    return <p className="text-[15px]">You're unsubscribed. {orgName} won't send you marketing emails or SMS any more.</p>;
  }
  return (
    <>
      <p className="text-[15px] text-gray-700">Stop marketing emails and SMS from <b>{orgName}</b>? You'll still get receipts and invoices.</p>
      <button
        disabled={pending}
        onClick={() => start(async () => setState((await confirmUnsubscribeAction(token)).ok ? "done" : "error"))}
        className="mt-5 w-full rounded-xl bg-gray-900 px-4 py-3 text-[15px] font-semibold text-white disabled:opacity-60"
      >
        {pending ? "Unsubscribing…" : "Unsubscribe"}
      </button>
      {state === "error" && <p className="mt-3 text-sm text-red-600">That didn't work. Try again, or reply to the email and ask to be removed.</p>}
    </>
  );
}
