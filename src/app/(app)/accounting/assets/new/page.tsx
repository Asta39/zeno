import { requirePerm } from "@/lib/guard";
import { getOrg, orgContext } from "@/lib/org";
import { db, accounts, bankAccounts } from "@/db";
import { and, eq } from "drizzle-orm";
import { PageHeader, PrimaryButton } from "@/components/ui";
import { createAssetAction } from "../actions";
import { ensureAccount } from "@/lib/phase-a-actions";
import { AssetFormFields } from "../AssetFormFields";

export const dynamic = "force-dynamic";

export default async function NewAssetPage() {
  await requirePerm("fixed_assets");
  const o = await getOrg();

  // Orgs seeded before intangible-asset support existed won't have these
  // accounts yet — create them on first visit to this page, same pattern as
  // the on-demand Gain/Loss account in disposeAssetAction, so "Intangible
  // Assets" / "Accumulated Amortization" / "Amortization Expense" are always
  // selectable below instead of requiring a manual Chart of Accounts step.
  await orgContext.run(o.id, () => Promise.all([
    ensureAccount("1540", "Intangible Assets", "asset", "fixed_asset"),
    ensureAccount("1535", "Accumulated Amortization", "asset", "fixed_asset"),
    ensureAccount("6125", "Amortization Expense", "expense", "expense"),
  ]));

  // Load all accounts to let the user map the asset, accumulated depreciation, and expense accounts
  const [allAccounts, banks] = await Promise.all([
    db.select().from(accounts).where(and(eq(accounts.orgId, o.id), eq(accounts.archived, false))),
    db.select().from(bankAccounts).where(and(eq(bankAccounts.orgId, o.id), eq(bankAccounts.archived, false))),
  ]);

  const assetAccounts = allAccounts.filter(a => a.type === "asset");
  const expenseAccounts = allAccounts.filter(a => a.type === "expense");

  return (
    <>
      <PageHeader
        title="Register Fixed / Intangible Asset"
        subtitle="Add a new long-term tangible or intangible asset to the register"
      />
      <form action={createAssetAction} className="card p-6 max-w-2xl grid grid-cols-1 sm:grid-cols-2 gap-4">
        <AssetFormFields assetAccounts={assetAccounts} expenseAccounts={expenseAccounts} banks={banks} />

        <div className="col-span-2 pt-1">
          <PrimaryButton className="px-5 py-2.5">Register Asset</PrimaryButton>
        </div>
      </form>
    </>
  );
}
