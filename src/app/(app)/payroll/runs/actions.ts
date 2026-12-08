"use server";

import { assertNotDemoGuest } from "@/lib/demo";
import { requirePerm } from "@/lib/guard";
import { getOrg, withOrg } from "@/lib/org";
import { db, employees, payrollRuns, payrollRunLineItems, payrollRunAttendance, leaveRecords, payrollAdjustments, loanLedger, loanInstallments, statutoryRules, accounts, journalEntries, bankAccounts } from "@/db";
import { and, eq } from "drizzle-orm";
import { runPayrollEngine, RuleDef, workingDaysInMonth } from "@/lib/payroll";
import { postEntry, mirrorBankTxn, isKopoKopoRouted, postKopoKopoFee } from "@/lib/posting";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

/**
 * Pick the statutory rule effective for this pay period, one per exact `type`.
 * Rules carry effectiveFrom/effectiveTo; if a rate change produced more than one
 * active row for the same type (e.g. old + new NSSF rule), the one with the
 * latest effectiveFrom wins rather than an arbitrary row.
 */
function selectEffectiveRules(allRules: RuleDef[] & { effectiveFrom: string; effectiveTo: string | null }[], month: string): RuleDef[] {
  const periodEnd = new Date(Number(month.split("-")[0]), Number(month.split("-")[1]), 0).toISOString().slice(0, 10);
  const active = allRules.filter((r: any) => r.effectiveFrom <= periodEnd && (!r.effectiveTo || r.effectiveTo >= periodEnd));
  const byType = new Map<string, any>();
  for (const r of active as any[]) {
    const existing = byType.get(r.type);
    if (!existing || r.effectiveFrom > existing.effectiveFrom) byType.set(r.type, r);
  }
  return [...byType.values()];
}

export async function createPayrollRunAction(formData: FormData) {
  await requirePerm("accountant");
  const o = await getOrg();

  const month = formData.get("month") as string;
  if (!month) throw new Error("Month is required");

  // Prevent duplicate runs for same month
  const existing = await db.select().from(payrollRuns).where(and(eq(payrollRuns.orgId, o.id), eq(payrollRuns.month, month)));
  if (existing.length > 0) {
    redirect(`/payroll/runs/${existing[0].id}`);
  }

  const activeEmployees = await db.select().from(employees).where(and(eq(employees.orgId, o.id), eq(employees.isActive, true)));
  if (activeEmployees.length === 0) {
    redirect("/payroll/employees?error=no_active_employees");
  }

  const rulesData = await db.select().from(statutoryRules).where(eq(statutoryRules.orgId, o.id));
  const rules = selectEffectiveRules(rulesData as any, month);
  const daysInMonth = workingDaysInMonth(month);

  const leaves = await db.select().from(leaveRecords).where(and(eq(leaveRecords.orgId, o.id), eq(leaveRecords.month, month)));
  const loans = await db.select().from(loanLedger).where(and(eq(loanLedger.orgId, o.id), eq(loanLedger.status, "active")));

  const run = await db.transaction(async (tx) => {
    const [run] = await tx.insert(payrollRuns).values({
      orgId: o.id,
      month,
      status: "draft",
      createdAt: new Date().toISOString()
    }).returning();

    const adjustments = await tx.select().from(payrollAdjustments).where(and(eq(payrollAdjustments.orgId, o.id), eq(payrollAdjustments.correctingRunId, run.id)));

    for (const emp of activeEmployees) {
      const empLeave = leaves.find(l => l.employeeId === emp.id)?.unpaidDaysCount || 0;
      const empAdjs = adjustments.filter(a => a.employeeId === emp.id).map(a => ({
        amountCents: a.amountCents,
        isTaxable: a.isTaxable,
        isDeduction: a.isDeduction,
        reason: a.reason
      }));

      const empLoans = loans.filter(l => l.employeeId === emp.id).map(l => ({
        amountCents: Math.min(l.installmentCents, l.balanceCents),
        loanId: l.id
      }));

      // Days worked default to the month's working days less unpaid leave;
      // the accountant can change them per employee while the run is a draft.
      const daysWorked = Math.max(0, daysInMonth - empLeave);
      await tx.insert(payrollRunAttendance).values({
        orgId: o.id,
        payrollRunId: run.id,
        employeeId: emp.id,
        daysWorked,
        workingDays: daysInMonth,
      });

      const lines = runPayrollEngine({
        employeeId: emp.id,
        basicSalaryCents: emp.basicSalaryCents,
        unpaidLeaveDays: empLeave,
        workingDaysInMonth: daysInMonth,
        daysWorked,
        adjustments: empAdjs,
        loanInstallments: empLoans
      }, rules);

      for (const line of lines) {
        await tx.insert(payrollRunLineItems).values({
          orgId: o.id,
          payrollRunId: run.id,
          employeeId: emp.id,
          type: line.type,
          subType: line.subType,
          amountCents: line.amountCents,
          isDeduction: line.isDeduction,
          statutoryRuleId: line.statutoryRuleId
        });
      }

      for (const loan of empLoans) {
        await tx.insert(loanInstallments).values({
          orgId: o.id,
          loanId: loan.loanId,
          payrollRunId: run.id,
          amountCents: loan.amountCents,
          createdAt: new Date().toISOString()
        });
      }
    }

    return run;
  });

  revalidatePath("/payroll/runs");
  redirect(`/payroll/runs/${run.id}`);
}

/**
 * Change how many days an employee worked in a draft run and recalculate
 * their payslip: basic pay is pro-rated by days worked ÷ the month's working
 * days, then PAYE, NSSF, SHIF and Housing Levy are worked out again on the new
 * gross. Their adjustments and loan installment for this run are kept.
 */
export async function setDaysWorkedAction(runId: number, employeeId: number, daysWorked: number): Promise<{ error?: string }> {
  try {
    await requirePerm("accountant");
    const o = await getOrg();
    if (!Number.isFinite(daysWorked) || daysWorked < 0) return { error: "Days worked can't be negative" };
    if (Math.round(daysWorked * 2) !== daysWorked * 2) return { error: "Use whole or half days (e.g. 20 or 20.5)" };

    const [run] = await db.select().from(payrollRuns).where(and(eq(payrollRuns.id, runId), eq(payrollRuns.orgId, o.id)));
    if (!run) return { error: "Payroll run not found" };
    if (run.status !== "draft") return { error: "Days can only be changed before the run is posted" };
    const [emp] = await db.select().from(employees).where(and(eq(employees.id, employeeId), eq(employees.orgId, o.id)));
    if (!emp) return { error: "Employee not found" };

    const [existing] = await db
      .select()
      .from(payrollRunAttendance)
      .where(and(eq(payrollRunAttendance.payrollRunId, runId), eq(payrollRunAttendance.employeeId, employeeId)));
    const workingDays = existing?.workingDays ?? workingDaysInMonth(run.month);
    if (daysWorked > workingDays) return { error: `${run.month} has ${workingDays} working days (Monday–Saturday) — days worked can't be more than that` };

    const rulesData = await db.select().from(statutoryRules).where(eq(statutoryRules.orgId, o.id));
    const rules = selectEffectiveRules(rulesData as any, run.month);
    const adjustments = await db
      .select()
      .from(payrollAdjustments)
      .where(and(eq(payrollAdjustments.orgId, o.id), eq(payrollAdjustments.correctingRunId, run.id), eq(payrollAdjustments.employeeId, employeeId)));
    const installments = await db
      .select()
      .from(loanInstallments)
      .where(and(eq(loanInstallments.orgId, o.id), eq(loanInstallments.payrollRunId, run.id)));
    const empLoanIds = new Set(
      (await db.select({ id: loanLedger.id }).from(loanLedger).where(and(eq(loanLedger.orgId, o.id), eq(loanLedger.employeeId, employeeId)))).map((l) => l.id),
    );
    const empLoans = installments.filter((i) => empLoanIds.has(i.loanId)).map((i) => ({ amountCents: i.amountCents, loanId: i.loanId }));

    const lines = runPayrollEngine({
      employeeId,
      basicSalaryCents: emp.basicSalaryCents,
      unpaidLeaveDays: 0,
      workingDaysInMonth: workingDays,
      daysWorked,
      adjustments: adjustments.map((a) => ({ amountCents: a.amountCents, isTaxable: a.isTaxable, isDeduction: a.isDeduction, reason: a.reason })),
      loanInstallments: empLoans,
    }, rules);

    await db.transaction(async (tx) => {
      // Re-check inside the transaction so a post that started meanwhile wins.
      const [still] = await tx.select({ status: payrollRuns.status }).from(payrollRuns).where(eq(payrollRuns.id, runId));
      if (still?.status !== "draft") throw new Error("Days can only be changed before the run is posted");
      await tx.delete(payrollRunLineItems).where(and(eq(payrollRunLineItems.payrollRunId, runId), eq(payrollRunLineItems.employeeId, employeeId)));
      for (const line of lines) {
        await tx.insert(payrollRunLineItems).values({
          orgId: o.id,
          payrollRunId: runId,
          employeeId,
          type: line.type,
          subType: line.subType,
          amountCents: line.amountCents,
          isDeduction: line.isDeduction,
          statutoryRuleId: line.statutoryRuleId,
        });
      }
      if (existing) {
        await tx.update(payrollRunAttendance).set({ daysWorked }).where(eq(payrollRunAttendance.id, existing.id));
      } else {
        await tx.insert(payrollRunAttendance).values({ orgId: o.id, payrollRunId: runId, employeeId, daysWorked, workingDays });
      }
    });

    revalidatePath(`/payroll/runs/${runId}`);
    return {};
  } catch (e: any) {
    return { error: e?.message || "Couldn't update days worked" };
  }
}

export async function postPayrollRunAction(runId: number, formData: FormData) {
  await assertNotDemoGuest("posting payroll");
  return withOrg(async () => {
    await requirePerm("accountant");
    const o = await getOrg();

    const expenseAccountId = parseInt(formData.get("expenseAccountId") as string, 10);
    const payablesAccountId = parseInt(formData.get("payablesAccountId") as string, 10);
    const taxLiabilitiesAccountId = parseInt(formData.get("taxLiabilitiesAccountId") as string, 10);

    if (!expenseAccountId || !payablesAccountId || !taxLiabilitiesAccountId) {
      throw new Error("Missing account mappings");
    }

    // Atomic claim: flip draft -> posting in one statement so two concurrent
    // posts can't both get past the status check and double-post the journal.
    // A read-then-check leaves that window open.
    const [run] = await db
      .update(payrollRuns)
      .set({ status: "posting" })
      .where(and(eq(payrollRuns.id, runId), eq(payrollRuns.orgId, o.id), eq(payrollRuns.status, "draft")))
      .returning();
    if (!run) {
      const [existing] = await db.select().from(payrollRuns).where(and(eq(payrollRuns.id, runId), eq(payrollRuns.orgId, o.id)));
      if (!existing) throw new Error("Not found");
      throw new Error(existing.status === "posted" ? "Already posted" : "This run is already being posted");
    }

    try {
    const lines = await db.select().from(payrollRunLineItems).where(eq(payrollRunLineItems.payrollRunId, runId));

    let totalGross = 0;
    let totalNet = 0;
    let totalTax = 0;
    let totalLoans = 0;
    let totalEmployerCost = 0;

    for (const line of lines) {
      if (line.type === "gross_pay") {
        totalGross += line.amountCents;
      } else if (line.type === "net_pay") {
        totalNet += line.amountCents;
      } else if (line.type === "deduction" && line.subType === "loan") {
        totalLoans += line.amountCents;
      } else if (line.type === "deduction" && line.subType !== "adjustment") {
        totalTax += line.amountCents;
      } else if (line.type === "employer_cost") {
        totalEmployerCost += line.amountCents;
      }
    }

    let arAccountId: number | null = null;
    if (totalLoans > 0) {
      const [ar] = await db.select().from(accounts).where(and(eq(accounts.orgId, o.id), eq(accounts.code, "1200")));
      if (!ar) throw new Error("Accounts Receivable account (1200) not found. Required for loan recoveries.");
      arAccountId = ar.id;
    }

    const date = new Date(Number(run.month.split("-")[0]), Number(run.month.split("-")[1]), 0).toISOString().slice(0, 10);

    const journalLines = [
      { accountId: expenseAccountId, debitCents: totalGross, creditCents: 0 },
      { accountId: payablesAccountId, debitCents: 0, creditCents: totalNet },
      { accountId: taxLiabilitiesAccountId, debitCents: 0, creditCents: totalTax }
    ];

    if (totalLoans > 0 && arAccountId) {
      journalLines.push({ accountId: arAccountId, debitCents: 0, creditCents: totalLoans });
    }

    // Employer-borne statutory costs (NSSF employer match, AHL employer, NITA) are an
    // additional payroll expense — not deducted from any employee's pay — balanced
    // against the same statutory liability account.
    if (totalEmployerCost > 0) {
      journalLines.push({ accountId: expenseAccountId, debitCents: totalEmployerCost, creditCents: 0 });
      journalLines.push({ accountId: taxLiabilitiesAccountId, debitCents: 0, creditCents: totalEmployerCost });
    }

    const entryId = await postEntry({
      date,
      memo: `Payroll Run for ${run.month}`,
      sourceType: "payroll",
      sourceId: run.id,
      lines: journalLines
    });

    // Journal entry is posted; the run-status flip and loan-balance updates that
    // follow it are grouped so a mid-loop failure can't leave loans half-updated.
    await db.transaction(async (tx) => {
      await tx.update(payrollRuns).set({
        status: "posted",
        journalEntryId: entryId,
        payablesAccountId,
        taxLiabilitiesAccountId
      }).where(eq(payrollRuns.id, run.id));

      // Update loan balances
      const installments = await tx.select().from(loanInstallments).where(eq(loanInstallments.payrollRunId, run.id));
      for (const inst of installments) {
        const [loan] = await tx.select().from(loanLedger).where(eq(loanLedger.id, inst.loanId));
        if (loan) {
          const newBalance = Math.max(0, loan.balanceCents - inst.amountCents);
          await tx.update(loanLedger).set({
            balanceCents: newBalance,
            status: newBalance === 0 ? "paid" : "active"
          }).where(eq(loanLedger.id, loan.id));
        }
      }
    });

    revalidatePath(`/payroll/runs/${run.id}`);
    revalidatePath("/payroll/runs");
    } catch (err) {
      // Release the claim so the run can be retried. Only safe while it's still
      // "posting" — once the transaction below has flipped it to "posted" the
      // journal entry and loan balances are committed and must not be undone.
      await db
        .update(payrollRuns)
        .set({ status: "draft" })
        .where(and(eq(payrollRuns.id, runId), eq(payrollRuns.status, "posting")));
      throw err;
    }
  });
}

/**
 * Second half of the two-step flow — postPayrollRunAction only ever accrues
 * the Net Salary Payable liability, the same accrue-then-pay split bills and
 * expense claims already use; nothing about it moves cash. The accountant
 * reported that posting payroll never asked which account the money came
 * from — this is that missing step: clear the liability against a real
 * bank account and mirror the outflow so reconciliation sees it.
 */
export async function payPayrollRunAction(runId: number, bankAccountId: number) {
  await assertNotDemoGuest("paying salaries");
  return withOrg(async () => {
    await requirePerm("accountant");
    const o = await getOrg();

    const [run] = await db.select().from(payrollRuns).where(and(eq(payrollRuns.id, runId), eq(payrollRuns.orgId, o.id)));
    if (!run) throw new Error("Not found");
    if (run.status !== "posted") throw new Error("Post this run to the ledger before recording payment");
    if (run.paidAt) throw new Error("Already marked paid");
    if (!run.payablesAccountId) throw new Error("This run has no recorded payables account — it may predate this feature; clear the liability manually in the Accountant module instead");

    const [bank] = await db.select().from(bankAccounts).where(and(eq(bankAccounts.orgId, o.id), eq(bankAccounts.id, bankAccountId)));
    if (!bank) throw new Error("Bank account not found");

    const lines = await db.select().from(payrollRunLineItems).where(eq(payrollRunLineItems.payrollRunId, runId));
    const totalNet = lines.filter((l) => l.type === "net_pay").reduce((s, l) => s + l.amountCents, 0);
    if (totalNet <= 0) throw new Error("Nothing to pay on this run");

    const date = new Date().toISOString().slice(0, 10);
    const entryId = await postEntry({
      date,
      memo: `Salary payment — payroll run ${run.month}`,
      sourceType: "payroll_payment",
      sourceId: run.id,
      lines: [
        { accountId: run.payablesAccountId, debitCents: totalNet },
        { accountId: bank.accountId, creditCents: totalNet },
      ],
    });

    await mirrorBankTxn({
      bankAccountId: bank.id,
      date,
      description: `Salaries — payroll run ${run.month}`,
      amountCents: -totalNet,
      journalEntryId: entryId,
      externalRef: `payroll-pay:${run.id}`,
    });

    if (await isKopoKopoRouted("", bank)) {
      await postKopoKopoFee({
        bankId: bank.id,
        bankAccountId: bank.accountId,
        date,
        sourceType: "payroll_payment",
        sourceId: run.id,
        memo: `Salaries — payroll run ${run.month}`,
      });
    }

    await db.update(payrollRuns).set({
      paidFromBankAccountId: bank.id,
      paidJournalEntryId: entryId,
      paidAt: date,
    }).where(eq(payrollRuns.id, run.id));

    revalidatePath(`/payroll/runs/${run.id}`);
    revalidatePath("/payroll/runs");
    revalidatePath("/banking");
  });
}

/**
 * Remit the accrued statutory liability (PAYE/NSSF/SHIF/AHL, plus any
 * employer-borne match) to KRA/NSSF/SHIF from a real bank account — the tax
 * counterpart of payPayrollRunAction. Posting a run only ever accrued this
 * into taxLiabilitiesAccountId; nothing previously cleared it, so the
 * liability just grew every month with no way to record actually paying it
 * over. Reported live as "having paid for tax remittance for the month"
 * having no effect on any account.
 */
export async function payTaxRemittanceAction(runId: number, bankAccountId: number) {
  await assertNotDemoGuest("paying tax");
  return withOrg(async () => {
    await requirePerm("accountant");
    const o = await getOrg();

    const [run] = await db.select().from(payrollRuns).where(and(eq(payrollRuns.id, runId), eq(payrollRuns.orgId, o.id)));
    if (!run) throw new Error("Not found");
    if (run.status !== "posted") throw new Error("Post this run to the ledger before recording a tax remittance");
    if (run.taxPaidAt) throw new Error("Already marked remitted");
    if (!run.taxLiabilitiesAccountId) throw new Error("This run has no recorded tax liability account — it may predate this feature; clear the liability manually in the Accountant module instead");

    const [bank] = await db.select().from(bankAccounts).where(and(eq(bankAccounts.orgId, o.id), eq(bankAccounts.id, bankAccountId)));
    if (!bank) throw new Error("Bank account not found");

    const lines = await db.select().from(payrollRunLineItems).where(eq(payrollRunLineItems.payrollRunId, runId));
    let totalTax = 0;
    for (const line of lines) {
      if (line.type === "employer_cost") totalTax += line.amountCents;
      else if (line.type === "deduction" && line.subType !== "adjustment" && line.subType !== "loan") totalTax += line.amountCents;
    }
    if (totalTax <= 0) throw new Error("Nothing to remit on this run");

    const date = new Date().toISOString().slice(0, 10);
    const entryId = await postEntry({
      date,
      memo: `Tax remittance — payroll run ${run.month}`,
      sourceType: "payroll_tax_payment",
      sourceId: run.id,
      lines: [
        { accountId: run.taxLiabilitiesAccountId, debitCents: totalTax },
        { accountId: bank.accountId, creditCents: totalTax },
      ],
    });

    await mirrorBankTxn({
      bankAccountId: bank.id,
      date,
      description: `Statutory remittance — payroll run ${run.month}`,
      amountCents: -totalTax,
      journalEntryId: entryId,
      externalRef: `payroll-tax-pay:${run.id}`,
    });

    if (await isKopoKopoRouted("", bank)) {
      await postKopoKopoFee({
        bankId: bank.id,
        bankAccountId: bank.accountId,
        date,
        sourceType: "payroll_tax_payment",
        sourceId: run.id,
        memo: `Statutory remittance — payroll run ${run.month}`,
      });
    }

    await db.update(payrollRuns).set({
      taxPaidFromBankAccountId: bank.id,
      taxPaidJournalEntryId: entryId,
      taxPaidAt: date,
    }).where(eq(payrollRuns.id, run.id));

    revalidatePath(`/payroll/runs/${run.id}`);
    revalidatePath("/payroll/runs");
    revalidatePath("/banking");
  });
}

export async function deletePayrollRunAction(runId: number) {
  await assertNotDemoGuest("deleting payroll runs");
  await requirePerm("accountant");
  const o = await getOrg();

  const [run] = await db.select().from(payrollRuns).where(and(eq(payrollRuns.id, runId), eq(payrollRuns.orgId, o.id)));
  if (!run) throw new Error("Not found");
  if (run.status === "posted") throw new Error("Cannot delete a posted run");
  if (run.status === "posting") throw new Error("This run is currently being posted — try again in a moment");

  await db.delete(payrollRunLineItems).where(eq(payrollRunLineItems.payrollRunId, runId));
  await db.delete(payrollRunAttendance).where(eq(payrollRunAttendance.payrollRunId, runId));
  await db.delete(loanInstallments).where(eq(loanInstallments.payrollRunId, runId));
  await db.delete(payrollAdjustments).where(eq(payrollAdjustments.correctingRunId, runId));
  await db.delete(payrollRuns).where(eq(payrollRuns.id, runId));

  revalidatePath("/payroll/runs");
  redirect("/payroll/runs");
}

/**
 * Recovers a run stuck in "posting".
 *
 * postPayrollRunAction releases its claim on a thrown error, but not if the
 * process itself dies (deploy, OOM, timeout) between claiming the run and
 * committing. That leaves a run no UI path can act on: the post form and the
 * delete button both require "draft".
 *
 * Which way to recover depends on whether the journal entry made it. The
 * status/loan transaction commits together, so a run still sitting in
 * "posting" never applied its loan balances — completing it here can't
 * double-apply them, and resetting a run whose entry does exist would
 * double-post the ledger on retry, which is why the entry is looked up rather
 * than assumed.
 */
export async function recoverStuckPayrollRunAction(runId: number) {
  await assertNotDemoGuest("changing payroll runs");
  return withOrg(async () => {
    await requirePerm("accountant");
    const o = await getOrg();

    const [run] = await db.select().from(payrollRuns).where(and(eq(payrollRuns.id, runId), eq(payrollRuns.orgId, o.id)));
    if (!run) throw new Error("Not found");
    if (run.status !== "posting") throw new Error("This run isn't stuck — nothing to recover");

    const [entry] = await db
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(and(eq(journalEntries.orgId, o.id), eq(journalEntries.sourceType, "payroll"), eq(journalEntries.sourceId, runId)))
      .limit(1);

    if (!entry) {
      await db.update(payrollRuns).set({ status: "draft" }).where(eq(payrollRuns.id, runId));
      revalidatePath(`/payroll/runs/${runId}`);
      return { recovered: "reset_to_draft" as const };
    }

    // The entry landed — finish what the interrupted post started.
    await db.transaction(async (tx) => {
      await tx.update(payrollRuns).set({ status: "posted", journalEntryId: entry.id }).where(eq(payrollRuns.id, runId));
      const installments = await tx.select().from(loanInstallments).where(eq(loanInstallments.payrollRunId, runId));
      for (const inst of installments) {
        const [loan] = await tx.select().from(loanLedger).where(eq(loanLedger.id, inst.loanId));
        if (loan) {
          const newBalance = Math.max(0, loan.balanceCents - inst.amountCents);
          await tx.update(loanLedger).set({
            balanceCents: newBalance,
            status: newBalance === 0 ? "paid" : "active",
          }).where(eq(loanLedger.id, loan.id));
        }
      }
    });

    revalidatePath(`/payroll/runs/${runId}`);
    revalidatePath("/payroll/runs");
    return { recovered: "completed_post" as const };
  });
}
