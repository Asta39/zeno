import Link from "next/link";
import { requirePerm } from "@/lib/guard";
import { getOrg, withOrg } from "@/lib/org";
import { db, prepaidSchedules, accounts, bankAccounts } from "@/db";
import { desc, eq } from "drizzle-orm";
import { PageHeader, TableCard, Th, Td } from "@/components/ui";
import { fmtKES } from "@/lib/money";
import { postedByMonth, progressOf } from "@/lib/prepaid";
import { DeletePrepaidButton } from "./DeletePrepaidButton";

export const dynamic = "force-dynamic";

const monthLabel = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-KE", { month: "short", year: "numeric", timeZone: "UTC" });
};

export default async function PrepaidPage() {
  await requirePerm("accountant");
  const o = await getOrg();
  const [scheds, accts, banks] = await Promise.all([
    db.select().from(prepaidSchedules).where(eq(prepaidSchedules.orgId, o.id)).orderBy(desc(prepaidSchedules.paidDate), desc(prepaidSchedules.id)),
    db.select().from(accounts).where(eq(accounts.orgId, o.id)),
    db.select().from(bankAccounts).where(eq(bankAccounts.orgId, o.id)),
  ]);
  const posted = await withOrg(() => postedByMonth(scheds.map((s) => s.id)));
  const acctName = (id: number) => accts.find((a) => a.id === id)?.name ?? "—";
  const bankName = (id: number | null) => (id ? banks.find((b) => b.id === id)?.name ?? "—" : "Recorded elsewhere");

  return (
    <>
      <PageHeader
        title="Prepaid & deposits"
        subtitle="Costs paid in advance, expensed automatically on the 1st of each month they cover"
        action={
          <Link href="/accounting/prepaid/new" className="rounded-lg bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] text-white text-[13px] font-medium px-4 py-2 transition-colors">
            New prepaid expense
          </Link>
        }
      />
      {scheds.length === 0 ? (
        <div className="card px-6 py-10 text-center text-[13px] text-[var(--color-ink-400)]">
          Nothing prepaid yet. Rent paid in advance, annual subscriptions and deposits go here.
        </div>
      ) : (
        <TableCard>
          <thead className="hairline-b">
            <tr>
              <Th>Name</Th>
              <Th>Paid</Th>
              <Th right>Amount</Th>
              <Th>Moves from → to</Th>
              <Th>Progress</Th>
              <Th right>Still prepaid</Th>
              <Th></Th>
            </tr>
          </thead>
          <tbody>
            {scheds.map((s) => {
              const p = progressOf(s, posted.get(s.id));
              return (
                <tr key={s.id} className="hairline-b">
                  <Td className="font-medium">{s.name}</Td>
                  <Td>
                    <div>{s.paidDate}</div>
                    <div className="text-[11.5px] text-[var(--color-ink-400)]">{bankName(s.paidFromBankAccountId)}</div>
                  </Td>
                  <Td right>{fmtKES(s.totalCents)}</Td>
                  <Td>
                    {s.months === 0 ? (
                      <span>{acctName(s.prepaidAccountId)} <span className="text-[var(--color-ink-400)]">(deposit)</span></span>
                    ) : (
                      <span>{acctName(s.prepaidAccountId)} → {acctName(s.expenseAccountId)}</span>
                    )}
                  </Td>
                  <Td>
                    {s.months === 0 ? (
                      <span className="text-[var(--color-ink-500)]">Held</span>
                    ) : (
                      <>
                        <div>{p.monthsPosted} of {s.months} months</div>
                        <div className="text-[11.5px] text-[var(--color-ink-400)]">
                          {p.nextMonth ? `Next: 1 ${monthLabel(p.nextMonth)}` : "Fully expensed"}
                        </div>
                      </>
                    )}
                  </Td>
                  <Td right>{fmtKES(p.remainingCents)}</Td>
                  <Td right>
                    {p.expensedCents === 0 && <DeletePrepaidButton id={s.id} name={s.name} paid={!!s.paymentJournalEntryId} />}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </TableCard>
      )}
    </>
  );
}
