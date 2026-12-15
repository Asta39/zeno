import { requirePerm } from "@/lib/guard";
import { getOrg } from "@/lib/org";
import { db, accounts, bankAccounts } from "@/db";
import { and, eq } from "drizzle-orm";
import { PageHeader } from "@/components/ui";
import { NewPrepaidForm } from "./NewPrepaidForm";

export const dynamic = "force-dynamic";

export default async function NewPrepaidPage() {
  await requirePerm("accountant");
  const o = await getOrg();
  const [allAccounts, banks] = await Promise.all([
    db.select().from(accounts).where(and(eq(accounts.orgId, o.id), eq(accounts.archived, false))),
    db.select().from(bankAccounts).where(and(eq(bankAccounts.orgId, o.id), eq(bankAccounts.archived, false))),
  ]);
  const holding = allAccounts
    .filter((a) => a.type === "asset" && !["bank", "cash", "fixed_asset", "accounts_receivable", "stock"].includes(a.subtype ?? ""))
    .sort((a, b) => a.code.localeCompare(b.code));
  const expense = allAccounts.filter((a) => a.type === "expense").sort((a, b) => a.code.localeCompare(b.code));
  const defaultHolding = holding.find((a) => a.code === "1320") ?? holding.find((a) => /prepaid|deposit/i.test(a.name));

  return (
    <>
      <PageHeader
        title="New prepaid expense"
        subtitle="Record a payment made in advance once. Each month's share moves to its expense account automatically."
      />
      <NewPrepaidForm
        holdingAccounts={holding.map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` }))}
        expenseAccounts={expense.map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` }))}
        banks={banks.map((b) => ({ id: b.id, label: b.name }))}
        defaultHoldingId={defaultHolding?.id}
      />
    </>
  );
}
