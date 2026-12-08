import { withOrg } from "@/lib/org";
import { requirePerm } from "@/lib/guard";
import { eq, and } from "drizzle-orm";
import { getOrg } from "@/lib/org";
import Link from "next/link";
import { aging } from "@/lib/reports";
import { db, contacts } from "@/db";
import { fmtKES, todayISO } from "@/lib/money";
import { PageHeader, TableCard, Th, Td } from "@/components/ui";
import { PdfLinks } from "@/components/reportShared";
import { WriteOffButton } from "./WriteOffButton";

import { GlassRow, GlassStat } from "@/components/GlassWidgets";
export const dynamic = "force-dynamic";

const BUCKET_COLORS: Record<string, string> = { current: "#34C759", d1_30: "#F5A623", d31_60: "#FF8A3D", d61_90: "#FF5A5A", d90plus: "#C81E3A" };

const bucketLabels = [
  ["current", "Not yet due"],
  ["d1_30", "1–30 days late"],
  ["d31_60", "31–60 days"],
  ["d61_90", "61–90 days"],
  ["d90plus", "90+ days"],
] as const;

export default async function AgingPage() {
  await requirePerm("reports");
  const o = await getOrg();
  const today = todayISO();
  const ar = await withOrg(() => aging("invoice", today));
  const ap = await withOrg(() => aging("bill", today));
  const allContacts = await db.select().from(contacts).where(eq(contacts.orgId, o.id));
  const cname = (id: number | null) => allContacts.find((c) => c.id === id)?.displayName ?? "—";

  const Section = ({ title, data, href, showWriteOff }: { title: string; data: typeof ar; href: (id: number) => string; showWriteOff?: boolean }) => (
    <div className="mb-8">
      <h2 className="text-[15px] font-semibold mb-3">{title}</h2>
      <GlassRow cols={5} className="!mb-4">
        {bucketLabels.map(([k, label], idx) => {
          const share = data.total > 0 ? Math.round((data.buckets[k] / data.total) * 100) : 0;
          return (
            <GlassStat key={k} i={idx} icon={k === "current" ? "clock" : "alert"} label={label} cents={data.buckets[k]}
              caption={k === "current" ? "on time" : "overdue"}
              share={{ pct: share, color: BUCKET_COLORS[k], label: `${share}% of total` }} />
          );
        })}
      </GlassRow>
      {(() => {
        const late = data.total - data.buckets.current;
        const old = data.buckets.d61_90 + data.buckets.d90plus;
        if (data.total === 0) return null;
        return (
          <p className="mb-4 text-[12.5px] font-medium" style={{ color: old > 0 ? "#D23A3A" : late > 0 ? "#B86E00" : "#1E8E4E" }}>
            {late === 0 ? "Everything is within terms." : `${Math.round((late / data.total) * 100)}% is overdue${old > 0 ? `, and ${fmtKES(old)} is over 60 days late. Chase the oldest first.` : "."}`}
          </p>
        );
      })()}
      {data.openingBalancesCents > 0 && (
        <div className="mb-4 rounded-lg border border-[var(--color-ink-200)] bg-[var(--color-ink-50)] px-4 py-3">
          <div className="text-[12.5px] font-medium text-[var(--color-ink-700)]">
            Includes {fmtKES(data.openingBalancesCents)} brought forward from a previous system — folded into "Not yet due" above
            (real money owed, per the ledger, but not tied to a specific invoice/due date).
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[var(--color-ink-500)]">
            {data.openingBalanceContacts.map((c) => (
              <span key={c.id}>{c.displayName}: {fmtKES(c.openingBalanceCents)}{c.openingBalanceDate ? ` (as of ${c.openingBalanceDate})` : ""}</span>
            ))}
          </div>
        </div>
      )}
      {data.rows.length > 0 && (
        <TableCard>
          <thead className="hairline-b">
            <tr>
              <Th>Number</Th>
              <Th>Contact</Th>
              <Th>Due date</Th>
              <Th right>Days late</Th>
              <Th right>Balance</Th>
              {showWriteOff && <Th right>Action</Th>}
            </tr>
          </thead>
          <tbody>
            {data.rows
              .sort((a, b) => b.daysOverdue - a.daysOverdue)
              .map((d) => (
                <tr key={d.id} className="hairline-t">
                  <Td>
                    <Link href={href(d.id)} className="font-medium hover:text-[var(--color-accent-600)]">{d.number}</Link>
                  </Td>
                  <Td>{cname(d.contactId)}</Td>
                  <Td className="text-[var(--color-ink-400)]">{d.dueDate ?? d.date}</Td>
                  <Td right className={d.daysOverdue > 0 ? "text-[var(--color-bad)] font-semibold" : ""}>
                    {d.daysOverdue || "—"}
                  </Td>
                  <Td right className="font-medium">{fmtKES(d.balanceCents)}</Td>
                  {showWriteOff && (
                    <Td right>
                      {d.daysOverdue > 0 ? (
                        <WriteOffButton invoiceId={d.id} balanceLabel={fmtKES(d.balanceCents)} />
                      ) : (
                        <span className="text-[12px] text-[var(--color-ink-300)]">—</span>
                      )}
                    </Td>
                  )}
                </tr>
              ))}
          </tbody>
        </TableCard>
      )}
    </div>
  );

  return (
    <>
      <div className="flex items-start justify-between">
        <PageHeader title="Aging" subtitle="Chase the oldest first" />
        <div className="mt-2 flex gap-2">
          <PdfLinks report="aging" asOf={today} />
        </div>
      </div>
      <Section title={`Money owed to you — ${fmtKES(ar.total)}`} data={ar} href={(id) => `/sales/invoices/${id}`} showWriteOff={true} />
      <Section title={`Money you owe — ${fmtKES(ap.total)}`} data={ap} href={(id) => `/purchases/bills/${id}`} />
    </>
  );
}
