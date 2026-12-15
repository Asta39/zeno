"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PrimaryButton } from "@/components/ui";
import { AssetFormFields, type AssetDefaults } from "../../AssetFormFields";
import { updateAssetAction } from "../../actions";

type Opt = { id: number; code?: string; name: string };

export function EditAssetForm(props: {
  assetId: number;
  assetAccounts: Opt[];
  expenseAccounts: Opt[];
  banks: Opt[];
  defaults: AssetDefaults;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(formData: FormData) {
    setError(null);
    setSaving(true);
    const res = await updateAssetAction(props.assetId, formData);
    setSaving(false);
    if (res.error) return setError(res.error);
    router.push("/accounting/assets");
    router.refresh();
  }

  return (
    <form action={save} className="card p-6 max-w-2xl grid grid-cols-1 sm:grid-cols-2 gap-4">
      <AssetFormFields assetAccounts={props.assetAccounts} expenseAccounts={props.expenseAccounts} banks={props.banks} defaults={props.defaults} />
      <div className="col-span-2 pt-1 flex items-center gap-3">
        <PrimaryButton className="px-5 py-2.5" disabled={saving}>{saving ? "Saving…" : "Save changes"}</PrimaryButton>
        {error && <span className="text-[12px] text-[var(--color-bad)]">{error}</span>}
      </div>
    </form>
  );
}
