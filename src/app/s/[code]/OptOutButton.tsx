"use client";

import { useState, useTransition } from "react";
import { confirmSmsOptOutAction } from "./actions";

export function OptOutButton({ code, orgName }: { code: string; orgName: string }) {
  const [state, setState] = useState<"idle" | "done" | "error">("idle");
  const [pending, start] = useTransition();
  if (state === "done") {
    return (
      <>
        <h1 className="text-xl font-semibold mb-2">You're opted out</h1>
        <p className="text-[15px] text-gray-600">{orgName} won't send you marketing texts or emails any more.</p>
      </>
    );
  }
  return (
    <>
      <h1 className="text-xl font-semibold mb-2">Stop texts from {orgName}?</h1>
      <p className="text-[15px] text-gray-600">You won't get their marketing texts or emails any more. Receipts and invoices still come through.</p>
      <button
        disabled={pending}
        onClick={() => start(async () => setState((await confirmSmsOptOutAction(code)).ok ? "done" : "error"))}
        className="mt-6 w-full min-h-12 rounded-xl bg-gray-900 px-4 py-3.5 text-base font-semibold text-white active:bg-gray-800 disabled:opacity-60"
      >
        {pending ? "Stopping texts…" : "Stop texts"}
      </button>
      {state === "error" && <p className="mt-3 text-sm text-red-600">That didn't work. Try again in a moment.</p>}
    </>
  );
}
