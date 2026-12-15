import { requirePerm } from "@/lib/guard";
import { getOrg } from "@/lib/org";
import { db, accounts, bankAccounts, fixedAssets } from "@/db";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { EditAssetForm } from "./EditAssetForm";

export const dynamic = "force-dynamic";

export default async function EditAssetPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePerm("fixed_assets");
  const o = await getOrg();
  const { id } = await params;
  const assetId = Number(id);

  const [[asset], allAccounts, banks] = await Promise.all([
    db.select().from(fixedAssets).where(and(eq(fixedAssets.orgId, o.id), eq(fixedAssets.id, assetId))).limit(1),
    db.select().from(accounts).where(and(eq(accounts.orgId, o.id), eq(accounts.archived, false))),
    db.select().from(bankAccounts).where(and(eq(bankAccounts.orgId, o.id), eq(bankAccounts.archived, false))),
  ]);
  if (!asset) notFound();

  const opt = (a: { id: number; code?: string | null; name: string }) => ({ id: a.id, code: a.code ?? undefined, name: a.name });

  return (
    <>
      <PageHeader
        title={`Edit ${asset.name}`}
        subtitle="Changing the date, cost, asset account or paid-from account reverses the old purchase entry and posts a new one"
      />
      <EditAssetForm
        assetId={asset.id}
        assetAccounts={allAccounts.filter((a) => a.type === "asset").map(opt)}
        expenseAccounts={allAccounts.filter((a) => a.type === "expense").map(opt)}
        banks={banks.map(opt)}
        defaults={{
          name: asset.name,
          purchaseDate: asset.purchaseDate,
          usefulLifeMonths: asset.usefulLifeMonths,
          purchaseCostCents: asset.purchaseCostCents,
          salvageValueCents: asset.salvageValueCents,
          paidFromBankAccountId: asset.paidFromBankAccountId,
          assetAccountId: asset.assetAccountId,
          depreciationAccountId: asset.depreciationAccountId,
          expenseAccountId: asset.expenseAccountId,
        }}
      />
    </>
  );
}
