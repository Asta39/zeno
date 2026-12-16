"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { saveSegmentAsGroupAction } from "@/lib/marketing-actions";
import type { SegmentKey } from "@/lib/marketing-data";

/** Saves the segment as a customer group and points at a new SMS to it. */
export function SaveSegmentButton({ segment, canSms }: { segment: SegmentKey | "win_back"; canSms: boolean }) {
  const [pending, start] = useTransition();
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await saveSegmentAsGroupAction(segment);
            if (res.error !== undefined) return setError(res.error);
            setDone(`Saved ${res.members} customers to the group "${res.name}".`);
          })
        }
        className="rounded-lg bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] disabled:opacity-50 text-white text-[13px] font-medium px-4 py-2"
      >
        {pending ? "Saving…" : "Save as customer group"}
      </button>
      {done && (
        <span className="text-[12.5px] text-[var(--color-good)]">
          {done}{" "}
          {canSms && <Link href={`/marketing/sms/new?audience=segment&key=${segment}`} className="font-medium underline">Send them an SMS</Link>}
        </span>
      )}
      {error && <span className="text-[12.5px] text-[var(--color-bad)]">{error}</span>}
    </div>
  );
}
