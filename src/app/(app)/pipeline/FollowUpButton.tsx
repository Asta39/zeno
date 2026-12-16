"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { submitForm } from "@/lib/form-submit";
import { sendQuoteFollowUpAction } from "@/lib/deal-actions";

const MAX = 320;

/** GSM-7 SMS: 160 characters in one message, 153 per part once it splits. */
function smsParts(text: string) {
  const n = text.length;
  if (n === 0) return 0;
  return n <= 160 ? 1 : Math.ceil(n / 153);
}

/**
 * The "No reply in N days" strip on a Quote-sent card, with an inline SMS
 * follow-up. `sinceFollowUp`: counting from an earlier follow-up, not the quote. `reason` (SMS not set up, no phone, opted out) disables it.
 */
export function FollowUpButton({ quoteId, days, sinceFollowUp, text, to, reason }: {
  quoteId: number; days: number; sinceFollowUp: boolean; text: string; to: string | null; reason: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState(text);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();

  const send = submitForm(() => {
    setError(null);
    start(async () => {
      const res = await sendQuoteFollowUpAction(quoteId, message);
      if (res.error !== undefined) return setError(res.error);
      setSent(true);
      setOpen(false);
      // The board reloads: the card shows "Followed up today" and won't nudge for six days.
      router.refresh();
    });
  });

  const parts = smsParts(message);
  const tooLong = message.length > MAX;

  return (
    <div className="mt-2 rounded-md bg-amber-50 px-2 py-1 text-[11px] text-amber-700">
      <div className="flex items-center justify-between gap-2">
        <span>{sent ? "Follow-up sent" : `No reply in ${days} days${sinceFollowUp ? " since your follow-up" : ""}`}</span>
        {!sent && (
          <button
            type="button"
            disabled={!!reason}
            title={reason ?? undefined}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="font-semibold hover:underline disabled:opacity-50 disabled:cursor-not-allowed disabled:no-underline"
          >
            {open ? "Cancel" : "Send follow-up"}
          </button>
        )}
      </div>
      {open && !reason && (
        <form onSubmit={send} className="mt-1.5 pb-1 space-y-1.5">
          {to && <div className="text-amber-800/80">SMS to +{to}</div>}
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={4}
            maxLength={MAX}
            required
            aria-label="Follow-up message"
            className="w-full rounded border border-amber-200 bg-white px-2 py-1.5 text-[12px] text-[var(--color-ink-700)] outline-none focus:border-[var(--color-accent-500)] resize-none"
          />
          <div className="flex items-center justify-between gap-2">
            <span className={`tnum ${parts > 1 || tooLong ? "text-[var(--color-warn)]" : "text-amber-700/80"}`}>
              {message.length}/{MAX} · {parts || 1} SMS
            </span>
            <button
              disabled={pending || !message.trim() || tooLong}
              className="rounded bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] disabled:opacity-50 text-white font-semibold px-2.5 py-1"
            >
              {pending ? "Sending…" : "Send"}
            </button>
          </div>
          {error && <div className="text-[var(--color-bad)]">{error}</div>}
        </form>
      )}
    </div>
  );
}
