import { withOrg } from "@/lib/org";
import { requirePerm } from "@/lib/guard";
import { balanceSheet } from "@/lib/reports";
import { fmtKES, todayISO } from "@/lib/money";
import { PageHeader, TableCard, Th, Td } from "@/components/ui";
import { PdfLinks } from "@/components/reportShared";

import { GlassRow, GlassStat } from "@/components/GlassWidgets";
export const dynamic = "force-dynamic";

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

export default async function BalanceSheetPage({
  searchParams,
}: {
  searchParams: Promise<{ to?: string }>;
}) {
  await requirePerm("reports");
  const sp = await searchParams;
  const asOf = sp.to || todayISO();
  const bs = await withOrg(() => balanceSheet(asOf));

  const Rows = ({ rows }: { rows: typeof bs.assets }) => (
    <>
      {rows.map((r) => (
        <tr key={r.accountId} className="hairline-t">
          <Td className="pl-8">{r.name}</Td>
          <Td right>{fmtKES(r.balanceCents)}</Td>
        </tr>
      ))}
    </>
  );

  return (
    <>
      <PageHeader title="Balance Sheet" subtitle={`As of ${asOf}`} />
      <form className="no-print flex items-center gap-2 mb-5 text-[13px]">
        <label className="text-[var(--color-ink-600)]">As of</label>
        <input type="date" name="to" defaultValue={asOf} className="rounded-md border border-[var(--color-ink-200)] px-2 py-1.5 bg-white" />
        <button className="rounded-md bg-[var(--color-accent-500)] text-white font-medium px-3 py-1.5">Run</button>
        <PdfLinks report="balance-sheet" asOf={asOf} />
      </form>
      {(() => {
        const diff = bs.totalAssets - (bs.totalLiabilities + bs.totalEquity);
        const cover = bs.totalLiabilities > 0 ? bs.totalAssets / bs.totalLiabilities : null;
        return (
          <GlassRow>
            <GlassStat i={0} icon="wallet" label="What you own" cents={bs.totalAssets} caption="total assets" />
            <GlassStat i={1} icon="bag" label="What you owe" cents={bs.totalLiabilities} caption="total liabilities"
              insight={cover === null ? "Nothing owed" : cover >= 1 ? `Assets cover debts ${cover.toFixed(1)}×` : "You owe more than you own"}
              tone={cover === null || cover >= 1.5 ? "good" : cover >= 1 ? "warn" : "bad"}
              share={{ pct: pct(bs.totalLiabilities, bs.totalAssets), color: "#F5A623", label: `${pct(bs.totalLiabilities, bs.totalAssets)}% of assets` }} />
            <GlassStat i={2} icon="chart-bar" label="Owner's stake" cents={bs.totalEquity} caption="total equity"
              insight={bs.totalEquity >= 0 ? "Positive: the business is worth more than its debts" : "Negative: debts exceed what the business owns"}
              tone={bs.totalEquity >= 0 ? "good" : "bad"} />
            <GlassStat i={3} icon="shield" label="Books check" value={diff === 0 ? "Balanced" : "Off"} caption={`as of ${asOf}`}
              insight={diff === 0 ? "Assets = Liabilities + Equity" : `Out by ${fmtKES(Math.abs(diff))}: check opening balances`}
              tone={diff === 0 ? "good" : "bad"} />
          </GlassRow>
        );
      })()}
      <TableCard>
        <thead className="hairline-b"><tr><Th>Account</Th><Th right>Amount</Th></tr></thead>
        <tbody>
          <tr className="bg-[var(--color-ink-50)]/60"><Td className="font-semibold">What you own (Assets)</Td><Td right /></tr>
          <Rows rows={bs.assets} />
          <tr className="hairline-t"><Td className="font-semibold pl-8">Total assets</Td><Td right className="font-semibold">{fmtKES(bs.totalAssets)}</Td></tr>

          <tr className="hairline-t bg-[var(--color-ink-50)]/60"><Td className="font-semibold">What you owe (Liabilities)</Td><Td right /></tr>
          <Rows rows={bs.liabilities} />
          <tr className="hairline-t"><Td className="font-semibold pl-8">Total liabilities</Td><Td right className="font-semibold">{fmtKES(bs.totalLiabilities)}</Td></tr>

          <tr className="hairline-t bg-[var(--color-ink-50)]/60"><Td className="font-semibold">Owner&apos;s stake (Equity)</Td><Td right /></tr>
          <Rows rows={bs.equity} />
          <tr className="hairline-t"><Td className="pl-8">Retained earnings (since inception)</Td><Td right>{fmtKES(bs.currentEarningsCents)}</Td></tr>
          <tr className="hairline-t"><Td className="font-semibold pl-8">Total equity</Td><Td right className="font-semibold">{fmtKES(bs.totalEquity)}</Td></tr>

          <tr className="hairline-t bg-[var(--color-accent-50)]">
            <Td className="font-bold">Liabilities + Equity</Td>
            <Td right className="font-bold">{fmtKES(bs.totalLiabilities + bs.totalEquity)}</Td>
          </tr>
        </tbody>
      </TableCard>
      {bs.totalAssets !== bs.totalLiabilities + bs.totalEquity && (
        <p className="mt-3 text-[13px] text-[var(--color-bad)]">
          ⚠︎ Sheet is out of balance — check opening balances.
        </p>
      )}
    </>
  );
}
