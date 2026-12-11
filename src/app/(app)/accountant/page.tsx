import { withOrg } from "@/lib/org";
import { requirePerm } from "@/lib/guard";
import { eq } from "drizzle-orm";
import { getOrg } from "@/lib/org";
import { GlassTabs } from "@/components/GlassTabs";
import { db, accounts, bankAccounts, items } from "@/db";
import { accountBalances } from "@/lib/reports";
import { PageHeader, PrimaryLink } from "@/components/ui";
import { ChartOfAccountsClient } from "./ChartOfAccountsClient";
import { ExpenseClaimAccountBanner } from "./ExpenseClaimAccountBanner";
import { previewExpenseClaimAccountDrift } from "@/lib/expense-claims";

export const dynamic = "force-dynamic";

export default async function AccountantPage() {
  await requirePerm("accountant");
  const o = await getOrg();
  const all = await db.select().from(accounts).where(eq(accounts.orgId, o.id));
  const [bankLinked, itemLinked] = await Promise.all([
    db.select({ accountId: bankAccounts.accountId }).from(bankAccounts).where(eq(bankAccounts.orgId, o.id)),
    db
      .select({ salesAccountId: items.salesAccountId, purchaseAccountId: items.purchaseAccountId })
      .from(items)
      .where(eq(items.orgId, o.id)),
  ]);
  const balances = await withOrg(() => accountBalances({}));
  const balMap: Record<number, number> = Object.fromEntries(balances.map((b) => [b.accountId, b.balanceCents]));
  const autoManagedIds = new Set<number>();
  for (const row of bankLinked) autoManagedIds.add(row.accountId);
  for (const row of itemLinked) {
    if (row.salesAccountId) autoManagedIds.add(row.salesAccountId);
    if (row.purchaseAccountId) autoManagedIds.add(row.purchaseAccountId);
  }
  const balanceAdjustable: Record<number, boolean> = Object.fromEntries(
    all.map((a) => [a.id, !a.isSystem && !autoManagedIds.has(a.id)])
  );
  const claimDrift = await previewExpenseClaimAccountDrift();

  return (
    <>
      <PageHeader
        title="Accountant"
        subtitle="Chart of accounts and the general ledger behind every number"
        action={<PrimaryLink href="/accountant/journals/new">+ Manual journal</PrimaryLink>}
      />
      <ExpenseClaimAccountBanner count={claimDrift.count} totalCents={claimDrift.totalCents} />
      <GlassTabs
        label="Accountant sections"
        tabs={[
          { href: "/accountant", label: "Chart of accounts", icon: "folders", active: true },
          { href: "/accountant/journals", label: "Journal entries", icon: "book" },
          { href: "/reports/trial-balance", label: "Trial balance", icon: "chart-bar" },
          { href: "/accounting/period-lock", label: "Lock books", icon: "lock" },
          { href: "/accounting/drawings", label: "Owner's drawings", icon: "hand" },
          { href: "/recurring", label: "Recurring", icon: "repeat" },
          { href: "/accountant/cost-centers", label: "Cost centers", icon: "map-pin" },
          { href: "/accountant/uncategorized", label: "Uncategorized", icon: "alert" },
          { href: "/accounting/budgets", label: "Budgets", icon: "wallet" },
        ]}
      />

      <ChartOfAccountsClient accounts={all} balances={balMap} balanceAdjustable={balanceAdjustable} />
    </>
  );
}
