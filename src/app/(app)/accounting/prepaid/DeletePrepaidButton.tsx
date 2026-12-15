"use client";

import { useState } from "react";
import { deletePrepaidAction } from "./actions";

export function DeletePrepaidButton({ id, name, paid }: { id: number; name: string; paid: boolean }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    if (!confirm(paid
      ? `Delete "${name}"? The payment is reversed on its own date and its bank line removed, so the money goes back into the account it was paid from.`
      : `Delete "${name}"?`)) return;
    setError(null);
    setLoading(true);
    const res = await deletePrepaidAction(id);
    setLoading(false);
    if (res.error) return setError(res.error);
    window.location.reload();
  }
  return (
    <span className="flex flex-col items-end">
      <button disabled={loading} onClick={go} className="text-[12px] font-medium text-[var(--color-ink-500)] hover:text-[var(--color-bad)] hover:underline disabled:opacity-50">
        {loading ? "Deleting…" : "Delete"}
      </button>
      {error && <span className="text-[11px] text-[var(--color-bad)] max-w-56 text-right">{error}</span>}
    </span>
  );
}
