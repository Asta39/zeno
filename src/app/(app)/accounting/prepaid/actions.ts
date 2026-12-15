"use server";

import { demoBlockedResult } from "@/lib/demo";
import { requirePerm } from "@/lib/guard";
import { getOrg, orgContext } from "@/lib/org";
import { db, prepaidSchedules, accounts, bankAccounts, bankTransactions, journalEntries } from "@/db";
import { and, eq } from "drizzle-orm";
import { postEntry, mirrorBankTxn, reverseEntry } from "@/lib/posting";
import { runPrepaidAmortization, postedByMonth, progressOf } from "@/lib/prepaid";
import { logAudit } from "@/lib/audit";
import { todayISO } from "@/lib/money";
import { revalidatePath } from "next/cache";

type Result = { success?: true; error?: string };

export async function createPrepaidAction(formData: FormData): Promise<Result> {
  { const __demo = await demoBlockedResult("adding prepaid schedules"); if (__demo) return __demo; }
  try {
    await requirePerm("accountant");
    const o = await getOrg();
    return await orgContext.run(o.id, () => createPrepaid(o.id, formData));
  } catch (err: any) {
    return { error: err?.message || "Failed to save prepaid schedule" };
  }
}

async function createPrepaid(orgId: number, formData: FormData): Promise<Result> {
  const name = String(formData.get("name") || "").trim();
  const totalCents = Math.round(parseFloat(String(formData.get("amount") || "0")) * 100);
  const paidDate = String(formData.get("paidDate") || "");
  const paidFrom = formData.get("paidFromBankAccountId") ? Number(formData.get("paidFromBankAccountId")) : null;
  const prepaidAccountId = Number(formData.get("prepaidAccountId"));
  const expenseAccountId = Number(formData.get("expenseAccountId"));
  const isDeposit = formData.get("kind") === "deposit";
  const months = isDeposit ? 0 : parseInt(String(formData.get("months") || "0"), 10);
  const startMonth = isDeposit ? paidDate.slice(0, 7) : String(formData.get("startMonth") || "");

  if (!name) throw new Error("Give it a name, e.g. \"Office rent Jan–Mar 2027\"");
  if (!(totalCents > 0)) throw new Error("Enter the amount paid");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidDate)) throw new Error("Enter the date it was paid");
  if (!isDeposit && (!Number.isInteger(months) || months < 1 || months > 120)) throw new Error("Months covered must be between 1 and 120");
  if (!isDeposit && !/^\d{4}-\d{2}$/.test(startMonth)) throw new Error("Pick the first month it covers");

  const [prepaidAcct] = await db.select().from(accounts).where(and(eq(accounts.orgId, orgId), eq(accounts.id, prepaidAccountId))).limit(1);
  if (!prepaidAcct || prepaidAcct.type !== "asset") throw new Error("Pick an asset account to hold it, e.g. Prepaid Expenses & Deposits");
  if (["bank", "cash", "fixed_asset"].includes(prepaidAcct.subtype ?? "")) throw new Error("Hold it in a current-asset account such as Prepaid Expenses & Deposits, not a bank or fixed-asset account");
  let expenseAcctId = expenseAccountId;
  if (isDeposit) {
    expenseAcctId = expenseAccountId || prepaidAccountId; // never used for a deposit
  } else {
    const [expAcct] = await db.select().from(accounts).where(and(eq(accounts.orgId, orgId), eq(accounts.id, expenseAccountId))).limit(1);
    if (!expAcct || expAcct.type !== "expense") throw new Error("Pick the expense account it should go to each month, e.g. Rent");
  }

  let bank: typeof bankAccounts.$inferSelect | undefined;
  if (paidFrom) {
    [bank] = await db.select().from(bankAccounts).where(and(eq(bankAccounts.orgId, orgId), eq(bankAccounts.id, paidFrom))).limit(1);
    if (!bank) throw new Error("Bank/M-Pesa account not found");
  }

  const [s] = await db.insert(prepaidSchedules).values({
    orgId, name, totalCents, paidDate, paidFromBankAccountId: paidFrom,
    prepaidAccountId, expenseAccountId: expenseAcctId, startMonth, months,
    status: months === 0 ? "completed" : "active",
    createdAt: new Date().toISOString(),
  }).returning();

  try {
    if (bank) {
      const entryId = await postEntry({
        date: paidDate,
        memo: `Prepaid: ${name}`,
        sourceType: "prepaid_payment",
        sourceId: s.id,
        lines: [
          { accountId: prepaidAccountId, debitCents: totalCents },
          { accountId: bank.accountId, creditCents: totalCents },
        ],
      });
      await mirrorBankTxn({
        bankAccountId: bank.id,
        date: paidDate,
        description: `Prepaid: ${name}`,
        amountCents: -totalCents,
        journalEntryId: entryId,
        externalRef: `prepaid:${s.id}`,
      });
      await db.update(prepaidSchedules).set({ paymentJournalEntryId: entryId }).where(eq(prepaidSchedules.id, s.id));
    }
  } catch (e) {
    await db.delete(prepaidSchedules).where(eq(prepaidSchedules.id, s.id));
    throw e;
  }

  // Catch up any months already due (e.g. a start month in the past).
  const { errors } = await runPrepaidAmortization(todayISO(), s.id);

  await logAudit({
    action: "create",
    module: "accountant",
    recordId: s.id,
    recordLabel: name,
    detail: `${(totalCents / 100).toFixed(2)} ${months ? `over ${months} month(s) from ${startMonth}` : "held as a deposit"}${bank ? `, paid from ${bank.name} on ${paidDate}` : ""}`,
  });
  revalidatePath("/accounting/prepaid");
  if (errors.length) return { error: `Saved, but some months couldn't be posted yet: ${errors.join("; ")}` };
  return { success: true };
}

/** Delete a schedule before anything has been expensed: reverses the payment
 *  on its own date and removes its bank-register line. */
export async function deletePrepaidAction(id: number): Promise<Result> {
  { const __demo = await demoBlockedResult("deleting prepaid schedules"); if (__demo) return __demo; }
  try {
    await requirePerm("accountant");
    const o = await getOrg();
    return await orgContext.run(o.id, async () => {
      const [s] = await db.select().from(prepaidSchedules).where(and(eq(prepaidSchedules.orgId, o.id), eq(prepaidSchedules.id, id))).limit(1);
      if (!s) throw new Error("Schedule not found");
      const prog = progressOf(s, (await postedByMonth([s.id])).get(s.id));
      if (prog.expensedCents !== 0) throw new Error("Some months have already been expensed, so this schedule can't be deleted. Reverse those journal entries first.");

      if (s.paymentJournalEntryId) {
        const [entry] = await db.select().from(journalEntries).where(and(eq(journalEntries.orgId, o.id), eq(journalEntries.id, s.paymentJournalEntryId))).limit(1);
        const linked = await db.select().from(bankTransactions).where(and(eq(bankTransactions.orgId, o.id), eq(bankTransactions.journalEntryId, s.paymentJournalEntryId)));
        if (linked.some((t) => t.reconciliationId)) throw new Error("The payment's bank line is in a completed reconciliation. Reopen that reconciliation first.");
        if (linked.some((t) => t.externalRef !== `prepaid:${s.id}`)) throw new Error("An imported bank statement line is matched to this payment. Unmatch it in Bank & M-Pesa first.");
        if (entry) await reverseEntry(entry.id, entry.date, `Deleted prepaid: ${s.name}`);
        await db.delete(bankTransactions).where(and(eq(bankTransactions.orgId, o.id), eq(bankTransactions.externalRef, `prepaid:${s.id}`)));
      }
      await db.delete(prepaidSchedules).where(and(eq(prepaidSchedules.orgId, o.id), eq(prepaidSchedules.id, id)));
      await logAudit({ action: "delete", module: "accountant", recordId: id, recordLabel: s.name, detail: s.paymentJournalEntryId ? "Payment reversed" : null });
      revalidatePath("/accounting/prepaid");
      return { success: true as const };
    });
  } catch (err: any) {
    return { error: err?.message || "Failed to delete" };
  }
}
