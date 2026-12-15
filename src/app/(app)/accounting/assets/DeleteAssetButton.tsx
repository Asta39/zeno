"use client";

import { useState } from "react";
import { deleteAssetAction } from "./actions";

export function DeleteAssetButton({ assetId, assetName, recorded }: { assetId: number; assetName: string; recorded: boolean }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    const msg = recorded
      ? `Delete "${assetName}"? Its purchase entry is reversed on the same date and its bank line is removed, so the money goes back into the account it was paid from.`
      : `Delete "${assetName}" from the register?`;
    if (!confirm(msg)) return;
    setError(null);
    setLoading(true);
    const res = await deleteAssetAction(assetId);
    setLoading(false);
    if (res.error) return setError(res.error);
    window.location.reload();
  }

  return (
    <span className="flex flex-col items-end">
      <button disabled={loading} onClick={handleDelete} className="text-[12px] font-medium text-[var(--color-ink-500)] hover:text-[var(--color-bad)] hover:underline disabled:opacity-50">
        {loading ? "Deleting…" : "Delete"}
      </button>
      {error && <span className="text-[11px] text-[var(--color-bad)] max-w-56 text-right">{error}</span>}
    </span>
  );
}
