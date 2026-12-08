import { AppIcon } from "@/components/AppIcon";
import { fmtKES } from "@/lib/money";
import { TableCard, Th, Td, PrimaryLink } from "@/components/ui";

export function StatementTab({
  contact,
  docs,
  pays,
  portalSlug,
  openingBalanceCents,
  openingBalanceDate,
}: {
  contact: any;
  docs: any[];
  pays: any[];
  portalSlug?: string;
  openingBalanceCents?: number;
  openingBalanceDate?: string | null;
}) {
  // Vendors owe THIS org via bills, not invoices — filtering only
  // type==="invoice" and subtracting every payment regardless of direction
  // meant a vendor-kind contact's statement was silently empty (no bills
  // ever matched) or, for a "both" contact, actively wrong (an outbound
  // payment to them would incorrectly subtract from what THEY owe
  // this org). "Both" nets both relationships into one running balance.
  const isCustomer = contact.kind === "customer" || contact.kind === "both";
  const isVendor = contact.kind === "vendor" || contact.kind === "both";

  // Build a chronological ledger
  const ledger: {
    id: string;
    date: string;
    type: "invoice" | "bill" | "payment" | "opening_balance";
    description: string;
    amountCents: number;
  }[] = [];

  if (openingBalanceCents && openingBalanceDate) {
    ledger.push({
      id: "opening-balance",
      date: openingBalanceDate,
      type: "opening_balance",
      description: "Balance brought forward",
      amountCents: openingBalanceCents,
    });
  }

  for (const d of docs) {
    if (isCustomer && d.type === "invoice" && !["draft", "void"].includes(d.status)) {
      ledger.push({
        id: `doc-${d.id}`,
        date: d.date,
        type: "invoice",
        description: `Invoice ${d.number}`,
        amountCents: d.totalCents,
      });
    }
    if (isVendor && d.type === "bill" && !["draft", "void"].includes(d.status)) {
      ledger.push({
        id: `doc-${d.id}`,
        date: d.date,
        type: "bill",
        description: `Bill ${d.number}`,
        amountCents: d.totalCents,
      });
    }
  }

  for (const p of pays) {
    if ((p.direction === "in" && !isCustomer) || (p.direction === "out" && !isVendor)) continue;
    ledger.push({
      id: `pay-${p.id}`,
      date: p.date,
      type: "payment",
      description: `Payment ${p.number}`,
      amountCents: -p.amountCents, // Payments reduce balance
    });
  }

  // Sort by date, then by type (opening balance, then invoice, then payment if same date)
  const typeOrder = { opening_balance: 0, invoice: 1, bill: 1, payment: 2 };
  ledger.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return typeOrder[a.type] - typeOrder[b.type];
  });

  let runningBalance = 0;
  const ledgerWithBalance = ledger.map((item) => {
    runningBalance += item.amountCents;
    return { ...item, balance: runningBalance };
  });

  return (
    <>
      <div className="flex justify-between items-center mb-4">
        <h2 className="text-[15px] font-semibold">Account Statement</h2>
        <div className="flex gap-2">
          <a
            href={portalSlug ? `/portal/${portalSlug}/api/statement/pdf/${contact.id}` : `/api/statement/pdf/${contact.id}`}
            target="_blank"
            className="flex items-center gap-1 rounded-md border border-[var(--color-ink-200)] bg-white px-3 py-1.5 text-[12px] font-medium hover:bg-[var(--color-ink-50)] transition-colors"
          >
            <AppIcon name="file" size={16} /> View PDF
          </a>
          <a
            href={portalSlug ? `/portal/${portalSlug}/api/statement/pdf/${contact.id}?download=1` : `/api/statement/pdf/${contact.id}?download=1`}
            className="flex items-center gap-1 rounded-md bg-[var(--color-ink-900)] text-white px-3 py-1.5 text-[12px] font-medium hover:bg-black transition-colors"
          >
            ↓ Download
          </a>
        </div>
      </div>

      {ledgerWithBalance.length === 0 ? (
        <div className="card px-5 py-10 text-center text-[13px] text-[var(--color-ink-400)]">
          No {isCustomer && isVendor ? "invoices, bills or payments" : isVendor ? "bills or payments" : "invoices or payments"} to show.
        </div>
      ) : (
        <TableCard>
          <thead className="hairline-b">
            <tr>
              <Th>Date</Th>
              <Th>Details</Th>
              <Th right>Amount</Th>
              <Th right>Balance</Th>
            </tr>
          </thead>
          <tbody>
            {ledgerWithBalance.map((item) => (
              <tr key={item.id} className="hairline-t">
                <Td className="text-[var(--color-ink-400)]">{item.date}</Td>
                <Td className="font-medium">{item.description}</Td>
                <Td right className={item.type === "payment" ? "text-[var(--color-good)]" : ""}>
                  {fmtKES(item.amountCents)}
                </Td>
                <Td right className="font-medium">
                  {fmtKES(item.balance)}
                </Td>
              </tr>
            ))}
          </tbody>
        </TableCard>
      )}
    </>
  );
}
