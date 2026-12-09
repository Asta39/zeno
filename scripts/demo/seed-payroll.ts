/**
 * Adds the demo company's payroll (docs/DEMO-SANDBOX.md §6, "6 staff with one
 * posted payroll run"): Kenyan statutory rules, 6 fictional staff, and one
 * run for last month, posted to the ledger and paid from the Main Bank
 * Account. Run after seed-demo.ts and before save-golden.ts.
 *
 * Writes to whatever DATABASE_URL points at. Does nothing without --confirm.
 *   DEMO_ORG_ID=... npx tsx --env-file=.env.local scripts/demo/seed-payroll.ts --confirm
 *
 * The run goes through the app's own payroll actions, so the engine works out
 * PAYE, NSSF, SHIF and the Housing Levy exactly as it does for real users.
 */
export {};

const EFFECTIVE_FROM = "2025-02-01";
const KES = (n: number) => Math.round(n * 100);

// Kenya, from Feb 2025. PAYE bands are widths, as the rules form stores them.
const RULES: { type: string; calculationType: string; params: unknown }[] = [
  {
    type: "PAYE",
    calculationType: "banded",
    params: {
      bands: [
        { upToCents: KES(24_000), rate: 0.1 },
        { upToCents: KES(8_333), rate: 0.25 },
        { upToCents: KES(467_667), rate: 0.3 },
        { upToCents: KES(300_000), rate: 0.325 },
        { upToCents: null, rate: 0.35 },
      ],
    },
  },
  { type: "RELIEF", calculationType: "flat_amount", params: { amountCents: KES(2_400) } },
  { type: "NSSF_1", calculationType: "banded_range", params: { lowerCents: 0, upperCents: KES(8_000), rate: 0.06 } },
  { type: "NSSF_2", calculationType: "banded_range", params: { lowerCents: KES(8_000), upperCents: KES(72_000), rate: 0.06 } },
  { type: "NSSF_1_EMPLOYER", calculationType: "banded_range", params: { lowerCents: 0, upperCents: KES(8_000), rate: 0.06 } },
  { type: "NSSF_2_EMPLOYER", calculationType: "banded_range", params: { lowerCents: KES(8_000), upperCents: KES(72_000), rate: 0.06 } },
  { type: "AHL", calculationType: "flat_percent", params: { rate: 0.015 } },
  { type: "AHL_EMPLOYER", calculationType: "flat_percent", params: { rate: 0.015 } },
  { type: "SHIF", calculationType: "flat_percent", params: { rate: 0.0275, minCents: KES(300) } },
  { type: "NITA", calculationType: "flat_amount", params: { amountCents: KES(50) } },
];

// Fictional staff of a Nairobi print shop. Placeholder KRA PINs.
const STAFF: [string, number][] = [
  ["Grace Wanjiku (Shop manager)", 85_000],
  ["Brian Otieno (Graphic designer)", 55_000],
  ["Faith Achieng (Accounts & admin)", 45_000],
  ["Kevin Mutua (Press operator)", 38_000],
  ["Dennis Kiprop (Press operator)", 32_000],
  ["Mercy Njeri (Sales & dispatch)", 30_000],
];

function lastMonth(): string {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
}

// The payroll actions end with redirect() or revalidatePath(), which only work
// inside a Next request. Both come after every write, so a script can ignore them.
const outsideNext = (e: unknown) =>
  String((e as { digest?: string })?.digest ?? "").startsWith("NEXT_REDIRECT") ||
  String((e as Error)?.message ?? "").includes("static generation store missing");
const attempt = <T,>(p: Promise<T>) => p.catch((e) => { if (!outsideNext(e)) throw e; });

async function main() {
  if (!process.argv.includes("--confirm")) {
    console.log("Dry run: nothing written. Re-run with --confirm.");
    return;
  }
  const orgId = Number(process.env.DEMO_ORG_ID);
  if (!orgId) throw new Error("Set DEMO_ORG_ID");
  process.env.BIASHARA_ORG_ID = String(orgId); // run the app's actions as this org's owner

  const { db, employees, statutoryRules, payrollRuns, accounts, bankAccounts } = await import("../../src/db");
  const { and, eq } = await import("drizzle-orm");
  const { createPayrollRunAction, postPayrollRunAction, payPayrollRunAction } = await import("../../src/app/(app)/payroll/runs/actions");

  const existing = await db.select({ id: employees.id }).from(employees).where(eq(employees.orgId, orgId)).limit(1);
  if (existing.length) throw new Error(`Org ${orgId} already has employees. Not seeding payroll twice.`);

  const now = new Date().toISOString();
  await db.insert(statutoryRules).values(
    RULES.map((r) => ({ orgId, type: r.type, calculationType: r.calculationType, effectiveFrom: EFFECTIVE_FROM, effectiveTo: null, parametersJson: JSON.stringify(r.params), createdAt: now })),
  );
  await db.insert(employees).values(
    STAFF.map(([name, kes], i) => ({ orgId, name, kraPin: `A00000000${i + 1}Z`, basicSalaryCents: KES(kes), isActive: true, createdAt: now })),
  );

  const month = lastMonth();
  const form = new FormData();
  form.set("month", month);
  await attempt(createPayrollRunAction(form));
  const [payroll] = await db.select().from(payrollRuns).where(and(eq(payrollRuns.orgId, orgId), eq(payrollRuns.month, month)));
  if (!payroll) throw new Error("Payroll run was not created");

  const acct = async (code: string) => {
    const [a] = await db.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.orgId, orgId), eq(accounts.code, code)));
    if (!a) throw new Error(`Account ${code} not found`);
    return a.id;
  };
  const post = new FormData();
  post.set("expenseAccountId", String(await acct("6030"))); // Salaries & Staff Wages
  post.set("payablesAccountId", String(await acct("2360"))); // Accrued Operating Expenses
  post.set("taxLiabilitiesAccountId", String(await acct("2300"))); // PAYE Payable
  await attempt(postPayrollRunAction(payroll.id, post));

  const [bank] = await db.select({ id: bankAccounts.id }).from(bankAccounts).where(and(eq(bankAccounts.orgId, orgId), eq(bankAccounts.name, "Main Bank Account")));
  if (!bank) throw new Error("Main Bank Account not found");
  await attempt(payPayrollRunAction(payroll.id, bank.id));
  const [done] = await db.select().from(payrollRuns).where(eq(payrollRuns.id, payroll.id));
  if (done.status !== "posted" || !done.paidAt) throw new Error(`Run ${payroll.id} ended as ${done.status}, paid ${done.paidAt ?? "no"}`);

  console.log(`Payroll added: ${STAFF.length} staff, ${RULES.length} statutory rules, run ${payroll.id} for ${month} posted and paid.`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
