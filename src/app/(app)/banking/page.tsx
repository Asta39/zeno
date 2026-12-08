import { AppIcon } from "@/components/AppIcon";
import { withOrg } from "@/lib/org";
import { requirePerm } from "@/lib/guard";
import { eq, and } from "drizzle-orm";
import { getOrg } from "@/lib/org";
import { bankAccountLabel } from "@/lib/bank-label";
import { redirect } from "next/navigation";
import { db, bankAccounts, bankTransactions, accounts, journalLines, journalEntries } from "@/db";
import { sql, gte, count } from "drizzle-orm";
import { GlassRow, GlassStat, type Trend } from "@/components/GlassWidgets";
import { desc, inArray } from "drizzle-orm";
import { parseKES, todayISO } from "@/lib/money";
import { addBankTransaction, categorizeTransaction, bulkCategorizeTransactions, applyCategorizationRules, listCategorizationRules, deleteCategorizationRule } from "@/lib/actions";
import { accountBalances } from "@/lib/reports";
import { PageHeader, StatusPill, TableCard, Th, Td } from "@/components/ui";
import { BankImport } from "@/components/BankImport";
import { MpesaImport } from "@/components/MpesaImport";
import { Reconciliation } from "@/components/Reconciliation";
import { AccountTransfer } from "@/components/AccountTransfer";
import { bankReconciliations } from "@/db";
import { BankingTransactionsClient } from "@/components/BankingTransactionsClient";
import { MoneyAccountsClient } from "./MoneyAccountsClient";

export const dynamic = "force-dynamic";

export default async function BankingPage() {
  await requirePerm("banking");
  const o = await getOrg();
  const banks = await db.select().from(bankAccounts).where(and(eq(bankAccounts.orgId, o.id), eq(bankAccounts.archived, false)));
  const txns = await db
    .select()
    .from(bankTransactions).where(eq(bankTransactions.orgId, o.id))
    .orderBy(desc(bankTransactions.date), desc(bankTransactions.id))
    .limit(50);
  const balances = await withOrg(() => accountBalances({}));
  const categories = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.orgId, o.id), inArray(accounts.type, ["income", "expense"])));

  // Every in-progress reconciliation session, keyed by account — a single
  // "first one found" query showed the "Resume" prompt for whichever
  // account happened to have a stale session first, even while reconciling
  // a different account entirely. Keyed lookup lets the Resume button only
  // appear for the account actually selected in the form.
  const openRecRows = await db
    .select()
    .from(bankReconciliations)
    .where(and(eq(bankReconciliations.orgId, o.id), eq(bankReconciliations.status, "in_progress")));
  const openRecByBank: Record<number, { id: number }> = {};
  for (const r of openRecRows) openRecByBank[r.bankAccountId] = { id: r.id };

  // Learned-rule suggestions for the uncategorized rows
  const uncategorized = txns.filter((t) => t.status === "uncategorized");
  const suggestions = await withOrg(async () => {
    const { suggestCategories } = await import("@/lib/categorization");
    return suggestCategories(uncategorized);
  });
  const rules = await withOrg(() => listCategorizationRules());
  // Six-month money story for the summary row, from the ledger (every
  // payment, bill and transfer that touched a money account, not only the
  // imported statement lines).
  const moneyAcctIds = banks.map((b) => b.accountId);
  const months: { key: string; label: string }[] = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, label: d.toLocaleDateString("en-KE", { month: "short" }) });
  }
  const flowRows = moneyAcctIds.length
    ? await db
        .select({
          m: sql<string>`substr(${journalEntries.date}, 1, 7)`,
          inC: sql<number>`coalesce(sum(${journalLines.debitCents}), 0)`,
          outC: sql<number>`coalesce(sum(${journalLines.creditCents}), 0)`,
        })
        .from(journalLines)
        .innerJoin(journalEntries, eq(journalLines.entryId, journalEntries.id))
        .where(and(eq(journalLines.orgId, o.id), inArray(journalLines.accountId, moneyAcctIds), gte(journalEntries.date, `${months[0].key}-01`)))
        .groupBy(sql`substr(${journalEntries.date}, 1, 7)`)
    : [];
  const flow = months.map((m) => {
    const r = flowRows.find((x) => x.m === m.key);
    return { in: Number(r?.inC ?? 0), out: Number(r?.outC ?? 0) };
  });
  const balanceOf = (b: (typeof banks)[number]) => balances.find((x) => x.accountId === b.accountId)?.balanceCents ?? 0;
  const totalCash = banks.reduce((s, b) => s + balanceOf(b), 0);
  // Walk back from today's balance to each month-end.
  const ends: number[] = new Array(months.length);
  ends[months.length - 1] = totalCash;
  for (let i = months.length - 1; i > 0; i--) ends[i - 1] = ends[i] - (flow[i].in - flow[i].out);
  const labels = months.map((m) => m.label);
  const tr = (values: number[], label: string, kind: Trend["kind"], upIsGood: boolean): Trend => ({ values, months: labels, label, kind, upIsGood });
  const [{ n: toReview }] = await db
    .select({ n: count() })
    .from(bankTransactions)
    .where(and(eq(bankTransactions.orgId, o.id), eq(bankTransactions.status, "uncategorized")));
  const toReviewN = Number(toReview);
  const thisIn = flow[flow.length - 1].in, thisOut = flow[flow.length - 1].out;
  const net = thisIn - thisOut;
  const mpesaCash = banks.filter((b) => b.kind === "mpesa").reduce((s, b) => s + balanceOf(b), 0);
  const mpesaPct = totalCash > 0 ? Math.round((mpesaCash / totalCash) * 100) : 0;

  const acctName = (id: number) => categories.find((c) => c.id === id)?.name ?? `#${id}`;

  async function addTxn(formData: FormData) {
    "use server";
    const amt = parseKES(String(formData.get("amount") || ""));
    if (!amt) return;
    const isOut = formData.get("direction") === "out";
    await addBankTransaction({
      bankAccountId: Number(formData.get("bankAccountId")),
      date: String(formData.get("date") || todayISO()),
      description: String(formData.get("description") || "Transaction"),
      amountCents: isOut ? -Math.abs(amt) : Math.abs(amt),
    });
    redirect("/banking");
  }

  async function categorize(formData: FormData) {
    "use server";
    await categorizeTransaction(
      Number(formData.get("txnId")),
      Number(formData.get("categoryAccountId"))
    );
    redirect("/banking");
  }

  return (
    <>
      <PageHeader title="Bank & M-Pesa" subtitle="Your money accounts, per the ledger" />

      <GlassRow cols={4}>
        <GlassStat i={0} icon="wallet" label="Cash on hand" chip={`${banks.length} accounts`} cents={totalCash}
          caption="across all money accounts" trailing={mpesaPct > 0 ? `${mpesaPct}% on M-Pesa` : undefined}
          trend={tr(ends, "Balance at month end", "cumulative", true)} color="#1E8E4E" />
        <GlassStat i={1} icon="trending-up" label="Money in" chip={labels[labels.length - 1]} cents={thisIn}
          caption="received this month" trend={tr(flow.map((f) => f.in), "Money in per month", "monthly", true)} color="#2F6BFF" />
        <GlassStat i={2} icon="send" label="Money out" chip={labels[labels.length - 1]} cents={thisOut}
          caption="paid out this month" trend={tr(flow.map((f) => f.out), "Money out per month", "monthly", false)} color="#F5A623" />
        <GlassStat i={3} icon="clipboard" label="To review" value={toReviewN.toLocaleString("en-KE")}
          caption={toReviewN === 1 ? "transaction not categorized" : "transactions not categorized"}
          insight={toReviewN === 0
            ? `All caught up. Net ${net >= 0 ? "+" : "-"}KSh ${Math.abs(Math.round(net / 100)).toLocaleString("en-KE")} this month.`
            : `Uncategorized lines aren't in your reports yet. Sort them below.`}
          tone={toReviewN === 0 ? "good" : "warn"} />
      </GlassRow>

      <MoneyAccountsClient
        banks={banks.map((b) => ({
          id: b.id,
          name: bankAccountLabel(b, o.mpesaTillGatewayId),
          kind: b.kind,
          balanceCents: balances.find((x) => x.accountId === b.accountId)?.balanceCents ?? 0,
          openingBalanceCents: b.openingBalanceCents,
          openingBalanceDate: b.openingBalanceDate,
        }))}
      />

      <h2 className="text-[13px] font-medium text-[var(--color-ink-500)] mt-8 mb-3">Reconcile</h2>
      <Reconciliation
        banks={banks.map((b) => ({ id: b.id, label: bankAccountLabel(b, o.mpesaTillGatewayId) }))}
        openRecByBank={openRecByBank}
      />

      <h3 className="text-[13px] font-medium text-[var(--color-ink-500)] mt-6 mb-3">Transfer between accounts</h3>
      <AccountTransfer banks={banks.map((b) => ({ id: b.id, label: bankAccountLabel(b, o.mpesaTillGatewayId) }))} />

      <h2 className="text-[13px] font-medium text-[var(--color-ink-500)] mt-8 mb-3">Import M-Pesa statement</h2>
      <MpesaImport banks={banks.map((b) => ({ id: b.id, label: bankAccountLabel(b, o.mpesaTillGatewayId) }))} />

      <h2 className="text-[13px] font-medium text-[var(--color-ink-500)] mt-6 mb-3">Import CSV statement</h2>
      <BankImport banks={banks.map((b) => ({ id: b.id, label: bankAccountLabel(b, o.mpesaTillGatewayId) }))} />

      <h2 className="text-[13px] font-medium text-[var(--color-ink-500)] mt-8 mb-3">Add a transaction</h2>
      <form action={addTxn} className="card p-3 flex gap-2 items-center flex-wrap">
        <select name="bankAccountId" className="rounded-md border border-[var(--color-ink-200)] px-2 py-2 text-[13px] bg-white">
          {banks.map((b) => (
            <option key={b.id} value={b.id}>{bankAccountLabel(b, o.mpesaTillGatewayId)}</option>
          ))}
        </select>
        <select name="direction" className="rounded-md border border-[var(--color-ink-200)] px-2 py-2 text-[13px] bg-white">
          <option value="in">Money in</option>
          <option value="out">Money out</option>
        </select>
        <input type="date" name="date" defaultValue={todayISO()} className="rounded-md border border-[var(--color-ink-200)] px-2 py-2 text-[13px] bg-white" />
        <input name="description" placeholder="Description" className="flex-1 min-w-40 rounded-md border border-[var(--color-ink-200)] px-3 py-2 text-[13px]" />
        <input name="amount" placeholder="Amount (KSh)" className="w-32 rounded-md border border-[var(--color-ink-200)] px-3 py-2 text-[13px]" />
        <button className="rounded-md bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] text-white text-[13px] font-medium px-4 py-2">
          Add
        </button>
      </form>

      <div className="flex items-center justify-between mt-8 mb-3 gap-3 flex-wrap">
        <h2 className="text-[13px] font-medium text-[var(--color-ink-500)]">Transactions</h2>
        {uncategorized.length > 0 && rules.length > 0 && (
          <form
            action={async () => {
              "use server";
              await applyCategorizationRules();
              redirect("/banking");
            }}
          >
            <button className="rounded-lg border border-[var(--color-ink-200)] bg-white hover:bg-[var(--color-ink-50)] text-[13px] font-medium px-4 py-2">
              <span className="inline-flex items-center gap-1.5"><AppIcon name="zap" size={16} />Auto-categorize with saved rules ({rules.length})</span>
            </button>
          </form>
        )}
      </div>
      <BankingTransactionsClient
        txns={txns}
        banks={banks}
        categories={categories}
        suggestions={suggestions}
        bulkCategorizeAction={async (updates) => {
          "use server";
          await bulkCategorizeTransactions(updates);
        }}
      />

      {rules.length > 0 && (
        <details className="mt-6">
          <summary className="text-[13px] font-medium text-[var(--color-ink-600)] cursor-pointer">
            Saved categorization rules ({rules.length})
          </summary>
          <p className="text-[12px] text-[var(--color-ink-400)] mt-1 mb-2">
            Learned from your past choices. When a transaction description contains the keyword, it&apos;s booked to that account automatically.
          </p>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[420px]">
              <thead className="hairline-b">
                <tr>
                  <Th>Keyword</Th><Th>Direction</Th><Th>Books to</Th><Th right>Used</Th><Th></Th>
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id} className="hairline-t">
                    <Td className="font-medium">{r.keyword}</Td>
                    <Td className="text-[var(--color-ink-600)]">{r.direction === "in" ? "Money in" : "Money out"}</Td>
                    <Td>{acctName(r.categoryAccountId)}</Td>
                    <Td right className="tnum text-[var(--color-ink-400)]">{r.hits}×</Td>
                    <Td>
                      <form
                        action={async () => {
                          "use server";
                          await deleteCategorizationRule(r.id);
                          redirect("/banking");
                        }}
                      >
                        <button className="text-[12px] text-[var(--color-ink-400)] hover:text-[var(--color-bad)]">Remove</button>
                      </form>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </>
  );
}
