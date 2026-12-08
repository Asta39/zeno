import { db, documents, documentLines, accounts, contacts } from "@/db";
import { and, eq, gte, inArray, sql, desc } from "drizzle-orm";
import { currentOrgId } from "@/lib/org";
import { todayISO } from "@/lib/money";

/** Last `n` months, oldest first, as YYYY-MM keys with short labels. */
function lastMonths(n: number) {
  const now = new Date();
  const out: { key: string; label: string }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push({
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      label: d.toLocaleDateString("en-KE", { month: "short" }),
    });
  }
  return out;
}

const LIVE = ["open", "partial", "paid"];

async function monthlyTotals(type: string, months: { key: string }[]) {
  const rows = await db
    .select({
      m: sql<string>`substr(${documents.date}, 1, 7)`,
      total: sql<number>`coalesce(sum(${documents.totalCents}), 0)`,
    })
    .from(documents)
    .where(and(
      eq(documents.orgId, currentOrgId()),
      eq(documents.type, type),
      eq(documents.isTemplate, false),
      inArray(documents.status, LIVE),
      gte(documents.date, `${months[0].key}-01`),
    ))
    .groupBy(sql`substr(${documents.date}, 1, 7)`);
  return months.map((m) => Number(rows.find((r) => r.m === m.key)?.total ?? 0));
}

/** Expenses: what was spent, how it's trending, and where it goes. */
export async function expenseSummary() {
  const orgId = currentOrgId();
  const months = lastMonths(6);
  const monthly = await monthlyTotals("expense", months);
  const year = todayISO().slice(0, 4);

  const [ytdRow] = await db
    .select({ total: sql<number>`coalesce(sum(${documents.totalCents}), 0)`, n: sql<number>`count(*)` })
    .from(documents)
    .where(and(eq(documents.orgId, orgId), eq(documents.type, "expense"), eq(documents.isTemplate, false),
      inArray(documents.status, LIVE), gte(documents.date, `${year}-01-01`)));

  const cats = await db
    .select({ name: accounts.name, total: sql<number>`coalesce(sum(${documentLines.netCents}), 0)` })
    .from(documentLines)
    .innerJoin(documents, eq(documentLines.documentId, documents.id))
    .innerJoin(accounts, eq(documentLines.accountId, accounts.id))
    .where(and(eq(documents.orgId, orgId), eq(documents.type, "expense"), eq(documents.isTemplate, false),
      inArray(documents.status, LIVE), gte(documents.date, `${year}-01-01`)))
    .groupBy(accounts.name)
    .orderBy(desc(sql`sum(${documentLines.netCents})`))
    .limit(1);

  const vendors = await db
    .select({ name: contacts.displayName, total: sql<number>`coalesce(sum(${documents.totalCents}), 0)` })
    .from(documents)
    .innerJoin(contacts, eq(documents.contactId, contacts.id))
    .where(and(eq(documents.orgId, orgId), eq(documents.type, "expense"), eq(documents.isTemplate, false),
      inArray(documents.status, LIVE), gte(documents.date, `${year}-01-01`)))
    .groupBy(contacts.displayName)
    .orderBy(desc(sql`sum(${documents.totalCents})`))
    .limit(1);

  return {
    months: months.map((m) => m.label),
    monthly,
    ytdCents: Number(ytdRow?.total ?? 0),
    ytdCount: Number(ytdRow?.n ?? 0),
    year,
    topCategory: cats[0] ? { name: cats[0].name, cents: Number(cats[0].total) } : null,
    topVendor: vendors[0]?.name ? { name: vendors[0].name, cents: Number(vendors[0].total) } : null,
  };
}

/** Bills: what you owe, what's due soon, and how billing is trending. */
export async function billSummary() {
  const orgId = currentOrgId();
  const today = todayISO();
  const in7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const months = lastMonths(6);
  const monthly = await monthlyTotals("bill", months);
  const balance = sql<number>`coalesce(sum(${documents.totalCents} - ${documents.paidCents} - ${documents.creditedCents}), 0)`;
  const openWhere = and(eq(documents.orgId, orgId), eq(documents.type, "bill"), eq(documents.isTemplate, false),
    inArray(documents.status, ["open", "partial"]));

  const [owed] = await db.select({ total: balance, n: sql<number>`count(*)` }).from(documents).where(openWhere);
  const [overdue] = await db.select({ total: balance, n: sql<number>`count(*)` }).from(documents)
    .where(and(openWhere, sql`${documents.dueDate} < ${today}`));
  const [soon] = await db.select({ total: balance, n: sql<number>`count(*)` }).from(documents)
    .where(and(openWhere, sql`${documents.dueDate} >= ${today}`, sql`${documents.dueDate} <= ${in7}`));
  const vendors = await db
    .select({ name: contacts.displayName, total: balance })
    .from(documents)
    .innerJoin(contacts, eq(documents.contactId, contacts.id))
    .where(openWhere)
    .groupBy(contacts.displayName)
    .orderBy(desc(balance))
    .limit(1);

  return {
    months: months.map((m) => m.label),
    monthly,
    owedCents: Number(owed?.total ?? 0),
    owedCount: Number(owed?.n ?? 0),
    overdueCents: Number(overdue?.total ?? 0),
    overdueCount: Number(overdue?.n ?? 0),
    soonCents: Number(soon?.total ?? 0),
    soonCount: Number(soon?.n ?? 0),
    topVendor: vendors[0]?.name ? { name: vendors[0].name, cents: Number(vendors[0].total) } : null,
  };
}
