import { AppIcon } from "@/components/AppIcon";
import { eq, and, desc, exists, or } from "drizzle-orm";
import { requirePerm } from "@/lib/guard";
import { getOrg } from "@/lib/org";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db, contacts, documents, activities, payments, portalUsers, customerGroups, contactGroupMemberships, documentAssignments, journalEntries, expenseClaims, bankAccounts, members, marketingCampaigns } from "@/db";
import { getAccessCached, canViewAllData } from "@/lib/access";
import { fmtKES, todayISO, nowISO } from "@/lib/money";
import { addActivity } from "@/lib/actions";
import { CONSENT, isConsent, normalizeSource } from "@/lib/marketing";
import { PageHeader, StatusPill, StatCard, TableCard, Th, Td, PrimaryLink } from "@/components/ui";
import { StatementTab } from "@/components/StatementTab";
import { CustomerProfitabilityReport, VendorSpendReport } from "@/components/ContactReports";
import { customerProfitability, vendorSpend } from "@/lib/reports";
import { withOrg } from "@/lib/org";
import { resolvePeriod } from "@/lib/report-period";
import { ReportFilters } from "@/components/ReportFilters";
import { ClientPortalTab } from "@/components/ClientPortalTab";
import { ContactOpeningBalanceCard } from "@/components/ContactOpeningBalanceCard";
import { getStatementOpeningBalance } from "@/lib/statement-opening";
import { loadBoard, type BoardData } from "@/lib/deals-data";
import { COLUMN_LABEL, type Tag } from "@/lib/deals-board";
import { nairobiDateISO } from "@/lib/timezone";

export const dynamic = "force-dynamic";

/**
 * Customer/vendor workspace — mini sidebar with contact-scoped views.
 * Everything created here also appears in the main module tabs; this is
 * just a filtered lens on the same data.
 */

const TABS = [
  { key: "overview", label: "Overview", icon: "house" },
  { key: "invoices", label: "Invoices", icon: "receipt", docType: "invoice", newHref: "/sales/invoices/new" },
  { key: "quotes", label: "Quotes", icon: "file-pen", docType: "quote", newHref: "/sales/quotes/new" },
  { key: "credit_notes", label: "Credit notes", icon: "undo", docType: "credit_note", newHref: "/sales/credit-notes/new" },
  { key: "bills", label: "Bills", icon: "file", docType: "bill", newHref: "/purchases/bills/new" },
  { key: "deals", label: "Deals", icon: "kanban" },
  { key: "profitability", label: "Profitability", icon: "trending-up" },
  { key: "spend", label: "Spend", icon: "activity" },
  { key: "statement", label: "Statement", icon: "chart-bar" },
  { key: "notes", label: "Notes & activity", icon: "clipboard" },
  { key: "portal", label: "Client Portal", icon: "lock" },
] as const;

const DEAL_TAG: Record<Exclude<Tag, null>, string> = {
  invoice_drafted: "invoice drafted",
  invoice_voided: "invoice voided",
  expired: "expired",
  draft_quote: "draft",
};

/** One row of the contact's Deals tab: where the quote sits on the Deals
 *  board today, or, for older quotes the board no longer shows, its status. */
function dealRow(q: BoardData["quotes"][number] | BoardData["offBoard"][number]) {
  const base = { id: q.id, number: q.number, date: q.date, cents: q.netCents };
  if ("column" in q) {
    return {
      ...base,
      pill: q.column,
      label: q.tag ? `${COLUMN_LABEL[q.column]} · ${DEAL_TAG[q.tag]}` : COLUMN_LABEL[q.column],
      cents: q.column === "won" ? q.invoice!.netCents : q.netCents,
    };
  }
  // Off the board: an open quote is only off it once long expired; a
  // converted one was invoiced in an earlier month, or its invoice voided.
  if (q.status === "open") return { ...base, pill: "expired", label: "Expired" };
  if (q.status === "converted" && q.invoice?.status === "void") return { ...base, pill: "lost", label: "Invoice voided" };
  if (q.status === "converted" && q.invoice) return { ...base, pill: "converted", label: "Converted to invoice", cents: q.invoice.netCents };
  return { ...base, pill: q.status, label: undefined };
}

function docHref(type: string, id: number) {
  const map: Record<string, string> = {
    invoice: `/sales/invoices/${id}`,
    quote: `/sales/quotes/${id}`,
    credit_note: `/sales/credit-notes/${id}`,
    bill: `/purchases/bills/${id}`,
    expense: `/purchases/expenses/${id}`,
    purchase_order: `/purchases/orders/${id}`,
  };
  return map[type] ?? "#";
}

export default async function ContactDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; period?: string; from?: string; to?: string }>;
}) {
  await requirePerm("contacts");
  const o = await getOrg();
  const { id } = await params;
  const sp = await searchParams;
  const { tab: tabParam } = sp;
  const cid = Number(id);
  const [c] = await db.select().from(contacts).where(and(eq(contacts.orgId, o.id), eq(contacts.id, cid))).limit(1);
  if (!c) notFound();

  const access = await getAccessCached();
  const viewAll = !access || canViewAllData(access);
  // A role without "financials" (e.g. Marketer) can create/edit this contact
  // and follow up with them, but sees none of their money: no balances, no
  // document totals, no profitability/spend/statement.
  const showFinancials = !access || access.perms.has("financials");
  // Deal values follow the Deals board rule: the books or marketing money.
  const showDealAmounts = showFinancials || !!access?.perms.has("marketing_financials");
  const FINANCIAL_TABS = ["profitability", "spend", "statement"];
  // Document tabs follow the document module's own perm too: the Invoices/
  // Quotes/… modules show the same totals to anyone holding that perm without
  // checking "financials", so a role granted "invoices" but not "financials"
  // (e.g. a custom Operations role) could open every invoice from the
  // Invoices menu yet saw no Invoices tab on the customer. Holding
  // "financials" still shows them, as before.
  const DOC_TAB_PERM: Record<string, string> = { invoices: "invoices", quotes: "quotes", credit_notes: "credit_notes", bills: "bills" };

  const isVendor = c.kind === "vendor" || c.kind === "both";
  const isCustomer = c.kind === "customer" || c.kind === "both";
  const visibleTabs = TABS.filter((t) => {
    if (FINANCIAL_TABS.includes(t.key) && !showFinancials) return false;
    if (t.key in DOC_TAB_PERM && !showFinancials && !access?.perms.has(DOC_TAB_PERM[t.key])) return false;
    // Deals shows what the Deals board does, so it needs the same "pipeline" perm.
    if (t.key === "deals" && access && !access.perms.has("pipeline")) return false;
    if (["invoices", "quotes", "credit_notes", "portal", "profitability"].includes(t.key)) return isCustomer;
    if (["bills", "spend"].includes(t.key)) return isVendor;
    return true;
  });
  const tab = visibleTabs.some((t) => t.key === tabParam) ? tabParam! : "overview";
  const period = resolvePeriod(sp);
  // Balance-brought-forward is org financial data, not a "my assigned docs"
  // concern — accountants can always see/manage it regardless of the doc/
  // payment staff-segregation setting above (matches setContactOpeningBalanceAction's
  // own access check in actions.ts, which already allows accountants).
  const canManageOpeningBalance = !access || access.isOwner || access.role === "admin" || access.role === "accountant";
  const moneyAccounts = canManageOpeningBalance
    ? await db.select({ id: bankAccounts.id, name: bankAccounts.name }).from(bankAccounts).where(and(eq(bankAccounts.orgId, o.id), eq(bankAccounts.archived, false)))
    : [];
  const docStaffScope = !viewAll
    ? exists(
        db
          .select()
          .from(documentAssignments)
          .where(and(eq(documentAssignments.documentId, documents.id), eq(documentAssignments.memberId, access!.memberId!)))
      )
    : undefined;
  const paymentStaffScope = !viewAll
    ? or(
        exists(
          db
            .select()
            .from(documentAssignments)
            .where(and(eq(documentAssignments.documentId, payments.documentId), eq(documentAssignments.memberId, access!.memberId!)))
        ),
        exists(
          db
            .select()
            .from(journalEntries)
            .innerJoin(expenseClaims, eq(expenseClaims.id, journalEntries.sourceId))
            .where(and(
              eq(journalEntries.id, payments.journalEntryId),
              eq(journalEntries.sourceType, "expense_claim_payment"),
              eq(expenseClaims.memberId, access!.memberId!)
            ))
        )
      )
    : undefined;

  const allDocs = await db
    .select()
    .from(documents)
    .where(and(eq(documents.orgId, o.id), eq(documents.contactId, cid), docStaffScope))
    .orderBy(desc(documents.date), desc(documents.id));

  // Statement tab specifically: an accountant needs the client's real,
  // complete account statement (customer or vendor) to be trustworthy —
  // a statement quietly missing invoices/payments another staff member
  // created is worse than no statement at all. Owner/admin already see
  // everything via viewAll; this only changes anything for an accountant
  // under data segregation, who otherwise gets the same assigned-docs-only
  // view as regular staff on every other tab (deliberately unchanged here —
  // this widening is scoped to the statement alone).
  const needsFullStatement = !viewAll && canManageOpeningBalance;
  const statementDocs = needsFullStatement
    ? await db
        .select()
        .from(documents)
        .where(and(eq(documents.orgId, o.id), eq(documents.contactId, cid)))
        .orderBy(desc(documents.date), desc(documents.id))
    : allDocs;

  const acts = await db
    .select()
    .from(activities)
    .where(and(eq(activities.orgId, o.id), eq(activities.contactId, cid)))
    .orderBy(desc(activities.createdAt));
  // Deals tab: this customer's quotes as the Deals board reads them (same
  // Data Segregation), and any deals typed in by hand before that.
  const dealsBoard = tab === "deals" ? await loadBoard({ contactId: cid }, nairobiDateISO()) : null;
  const dealRows = dealsBoard
    ? [...dealsBoard.quotes, ...dealsBoard.offBoard].map(dealRow).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    : [];
  const handDeals = dealsBoard?.handDeals ?? [];
  const canQuote = !access || access.perms.has("quotes");
  const contactPayments = await db.select().from(payments).where(and(eq(payments.orgId, o.id), eq(payments.contactId, cid), paymentStaffScope));
  const statementPayments = needsFullStatement
    ? await db.select().from(payments).where(and(eq(payments.orgId, o.id), eq(payments.contactId, cid)))
    : contactPayments;
  const [portalUser] = await db.select().from(portalUsers).where(and(eq(portalUsers.orgId, o.id), eq(portalUsers.contactId, cid))).limit(1);

  // Statement opens with the ORIGINAL brought-forward amount (from its journal
  // entry); c.openingBalanceCents is only what's still unpaid, and payments
  // against it already appear as payment rows.
  const statementOpening = await getStatementOpeningBalance(o.id, c);

  const isPayableContact = c.kind === "vendor";
  const owedToYou =
    allDocs
      .filter((d) => d.type === "invoice" && ["open", "partial"].includes(d.status))
      .reduce((s, d) => s + d.totalCents - d.paidCents, 0) + (isPayableContact ? 0 : c.openingBalanceCents);
  const youOwe =
    allDocs
      .filter((d) => d.type === "bill" && ["open", "partial"].includes(d.status))
      .reduce((s, d) => s + d.totalCents - d.paidCents, 0) + (isPayableContact ? c.openingBalanceCents : 0);
  const lifetime = allDocs
    .filter((d) => d.type === "invoice" && !["draft", "void"].includes(d.status))
    .reduce((s, d) => s + d.totalCents, 0);

  async function note(formData: FormData) {
    "use server";
    const content = String(formData.get("content") || "").trim();
    if (content) await addActivity(cid, String(formData.get("kind") || "note"), content);
    redirect(`/contacts/${cid}?tab=notes`);
  }

  async function markFollowedUp() {
    "use server";
    await db.update(contacts).set({ nextFollowUpAt: null }).where(and(eq(contacts.orgId, o.id), eq(contacts.id, cid)));
    await addActivity(cid, "note", "Followed up");
    redirect(`/contacts/${cid}`);
  }

  // Record a consent change straight from the profile (e.g. the customer
  // asked to stop getting offers), with a note so there's a trail.
  async function setConsent(formData: FormData) {
    "use server";
    const next = String(formData.get("consent") || "");
    if (!isConsent(next)) return;
    await db.update(contacts).set({ marketingConsent: next, marketingConsentAt: nowISO() }).where(and(eq(contacts.orgId, o.id), eq(contacts.id, cid)));
    await addActivity(cid, "note", `Marketing messages: ${CONSENT[next]}`);
    redirect(`/contacts/${cid}`);
  }

  const [campaignRow] = c.marketingCampaignId
    ? await db.select({ id: marketingCampaigns.id, name: marketingCampaigns.name }).from(marketingCampaigns)
        .where(and(eq(marketingCampaigns.orgId, o.id), eq(marketingCampaigns.id, c.marketingCampaignId))).limit(1)
    : [];
  const consentKey = isConsent(c.marketingConsent) ? c.marketingConsent : "unknown";

  const [assignedMember] = c.assignedMemberId
    ? await db.select({ name: members.name }).from(members).where(eq(members.id, c.assignedMemberId)).limit(1)
    : [];

  const groupNames = (
    await db
      .select({ name: customerGroups.name })
      .from(contactGroupMemberships)
      .innerJoin(customerGroups, eq(contactGroupMemberships.groupId, customerGroups.id))
      .where(and(eq(contactGroupMemberships.orgId, o.id), eq(contactGroupMemberships.contactId, cid)))
      .orderBy(customerGroups.name)
  ).map((g) => g.name);

  const activeTabDef = TABS.find((t) => t.key === tab);
  const today = todayISO();

  const DocTable = ({ type, newHref, newLabel }: { type: string; newHref: string; newLabel: string }) => {
    const rows = allDocs.filter((d) => d.type === type);
    return (
      <>
        <div className="flex justify-end mb-3">
          <PrimaryLink href={`${newHref}?contact=${cid}`}>{newLabel}</PrimaryLink>
        </div>
        {rows.length === 0 ? (
          <div className="card px-5 py-10 text-center text-[13px] text-[var(--color-ink-400)]">
            Nothing for {c.displayName} yet.
          </div>
        ) : (
          <TableCard>
            <thead className="hairline-b">
              <tr><Th>Date</Th><Th>Number</Th><Th>Status</Th><Th right>Total</Th><Th right>Balance</Th></tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id} className="hairline-t hover:bg-[var(--color-ink-50)]/60">
                  <Td className="text-[var(--color-ink-400)]">{d.date}</Td>
                  <Td>
                    <Link href={docHref(d.type, d.id)} className="font-medium hover:text-[var(--color-accent-600)]">
                      {d.number}
                    </Link>
                  </Td>
                  <Td><StatusPill status={d.status} overdue={(d.status === "open" || d.status === "partial") && !!d.dueDate && d.dueDate < today} docType={d.type} /></Td>
                  <Td right>{fmtKES(d.totalCents)}</Td>
                  <Td right className="font-medium">
                    {["open", "partial"].includes(d.status) ? fmtKES(d.totalCents - d.paidCents) : "—"}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableCard>
        )}
      </>
    );
  };

  return (
    <>
      <PageHeader
        title={c.displayName}
        subtitle={[c.kind, groupNames.join(", ") || null, c.city, c.kraPin && `PIN ${c.kraPin}`, c.phone].filter(Boolean).join(" · ")}
        action={
          <Link
            href={`/contacts/${cid}/edit`}
            className="rounded-lg border border-[var(--color-ink-200)] bg-white hover:bg-[var(--color-ink-50)] text-[13px] font-medium px-4 py-2 h-9 inline-flex items-center"
          >
            Edit
          </Link>
        }
      />

      <div className="flex flex-col md:flex-row gap-5 items-start">
        {/* Mini sidebar */}
        <nav className="w-full md:w-[180px] shrink-0 md:sticky md:top-6">
          <ul className="flex md:flex-col gap-1 overflow-x-auto pb-1 md:pb-0">
            {visibleTabs.map((t) => (
              <li key={t.key} className="shrink-0">
                <Link
                  href={`/contacts/${cid}?tab=${t.key}`}
                  className={`flex items-center gap-2 rounded-lg px-3 py-2 text-[13px] whitespace-nowrap transition-colors ${
                    tab === t.key
                      ? "bg-white text-[var(--color-accent-700)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)] border-[0.5px] border-[var(--color-ink-100)]"
                      : "text-[var(--color-ink-600)] hover:bg-white/60"
                  }`}
                >
                  <AppIcon name={t.icon} size={18} />
                  {t.label}
                  {"docType" in t && (
                    <span className="ml-auto text-[11px] text-[var(--color-ink-400)] tnum">
                      {allDocs.filter((d) => d.type === t.docType).length || ""}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        {/* Tab content */}
        <div className="flex-1 min-w-0 w-full">
          {tab === "overview" && (
            <>
              <div className="card p-4 grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
                <div>
                  <div className="text-[11px] font-medium text-[var(--color-ink-400)]">Source</div>
                  <div className="text-[13px] mt-0.5">
                    {normalizeSource(c.source) ?? "—"}
                    {c.sourceDetail && <span className="text-[var(--color-ink-500)]"> · {c.sourceDetail}</span>}
                  </div>
                  {campaignRow && (
                    <Link href={`/marketing/campaigns/${campaignRow.id}`} className="text-[11.5px] text-[var(--color-accent-700)] hover:underline">
                      {campaignRow.name}
                    </Link>
                  )}
                </div>
                <div>
                  <div className="text-[11px] font-medium text-[var(--color-ink-400)]">Assigned to</div>
                  <div className="text-[13px] mt-0.5">{assignedMember?.name || "Unassigned"}</div>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-[var(--color-ink-400)]">Next follow-up</div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className={`text-[13px] ${c.nextFollowUpAt && c.nextFollowUpAt <= today ? "text-[var(--color-bad)] font-medium" : ""}`}>
                      {c.nextFollowUpAt || "—"}
                    </span>
                    {c.nextFollowUpAt && (
                      <form action={markFollowedUp}>
                        <button className="text-[11px] font-medium text-[var(--color-accent-600)] hover:underline">
                          Mark followed up
                        </button>
                      </form>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-[var(--color-ink-400)]">Marketing messages</div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className={`text-[13px] ${consentKey === "opted_out" ? "text-[var(--color-bad)] font-medium" : ""}`}>
                      {CONSENT[consentKey]}
                    </span>
                    <form action={setConsent}>
                      <input type="hidden" name="consent" value={consentKey === "opted_out" ? "granted" : "opted_out"} />
                      <button className="text-[11px] font-medium text-[var(--color-accent-600)] hover:underline">
                        {consentKey === "opted_out" ? "Opt back in" : "Opt out"}
                      </button>
                    </form>
                  </div>
                  {c.marketingConsentAt && (
                    <div className="text-[11px] text-[var(--color-ink-400)]">since {c.marketingConsentAt.slice(0, 10)}</div>
                  )}
                </div>
              </div>

              {showFinancials && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <StatCard label="They owe you" cents={owedToYou} tone={owedToYou > 0 ? "warn" : "neutral"} />
                  <StatCard label="You owe them" cents={youOwe} />
                  <StatCard label="Lifetime sales" cents={lifetime} tone="good" />
                </div>
              )}

              {showFinancials && canManageOpeningBalance && (
                <div className="mt-4">
                  <ContactOpeningBalanceCard
                    contactId={cid}
                    displayName={c.displayName}
                    isPayable={isPayableContact}
                    openingBalanceCents={c.openingBalanceCents}
                    openingBalanceDate={c.openingBalanceDate}
                    bankAccounts={moneyAccounts}
                  />
                </div>
              )}

              {showFinancials && (
                <>
                  <h2 className="text-[15px] font-semibold mt-6 mb-3">Recent documents</h2>
                  {allDocs.length === 0 ? (
                    <div className="card px-5 py-8 text-center text-[13px] text-[var(--color-ink-400)]">Nothing yet.</div>
                  ) : (
                    <TableCard>
                      <thead className="hairline-b">
                        <tr><Th>Date</Th><Th>Doc</Th><Th>Status</Th><Th right>Total</Th></tr>
                      </thead>
                      <tbody>
                        {allDocs.slice(0, 10).map((d) => (
                          <tr key={d.id} className="hairline-t">
                            <Td className="text-[var(--color-ink-400)]">{d.date}</Td>
                            <Td>
                              <Link href={docHref(d.type, d.id)} className="font-medium hover:text-[var(--color-accent-600)]">
                                {d.number}
                              </Link>
                            </Td>
                            <Td><StatusPill status={d.status} overdue={(d.status === "open" || d.status === "partial") && !!d.dueDate && d.dueDate < today} docType={d.type} /></Td>
                            <Td right>{fmtKES(d.totalCents)}</Td>
                          </tr>
                        ))}
                      </tbody>
                    </TableCard>
                  )}
                </>
              )}
            </>
          )}

          {tab === "invoices" && <DocTable type="invoice" newHref="/sales/invoices/new" newLabel={`+ Invoice ${c.displayName.split(" ")[0]}`} />}
          {tab === "quotes" && <DocTable type="quote" newHref="/sales/quotes/new" newLabel="+ New quote" />}
          {tab === "credit_notes" && <DocTable type="credit_note" newHref="/sales/credit-notes/new" newLabel="+ New credit note" />}
          {tab === "bills" && <DocTable type="bill" newHref="/purchases/bills/new" newLabel="+ New bill" />}

          {tab === "deals" && (
            <>
              <div className="flex justify-end mb-3">
                <PrimaryLink href="/pipeline">Open Deals →</PrimaryLink>
              </div>
              {dealRows.length === 0 && handDeals.length === 0 ? (
                <div className="card px-5 py-10 text-center text-[13px] text-[var(--color-ink-400)]">
                  No quotes sent to {c.displayName} yet.
                  {canQuote && isCustomer && (
                    <>
                      {" "}
                      <Link href={`/sales/quotes/new?contact=${cid}`} className="font-medium text-[var(--color-accent-600)] hover:underline">
                        Create a quote →
                      </Link>
                    </>
                  )}
                </div>
              ) : (
                <>
                  {dealRows.length > 0 && (
                    <TableCard>
                      <thead className="hairline-b">
                        <tr><Th>Date</Th><Th>Quote</Th><Th>Stage</Th>{showDealAmounts && <Th right>Value</Th>}</tr>
                      </thead>
                      <tbody>
                        {dealRows.map((r) => (
                          <tr key={r.id} className="hairline-t hover:bg-[var(--color-ink-50)]/60">
                            <Td className="text-[var(--color-ink-400)]">{r.date}</Td>
                            <Td>
                              <Link href={`/sales/quotes/${r.id}`} className="font-medium hover:text-[var(--color-accent-600)]">
                                {r.number}
                              </Link>
                            </Td>
                            <Td><StatusPill status={r.pill} label={r.label} docType="quote" /></Td>
                            {showDealAmounts && <Td right>{fmtKES(r.cents)}</Td>}
                          </tr>
                        ))}
                      </tbody>
                    </TableCard>
                  )}
                  {handDeals.length > 0 && (
                    <div className={dealRows.length > 0 ? "mt-6" : ""}>
                      <div className="text-[12px] font-medium text-[var(--color-ink-400)] mb-2">Deals added by hand</div>
                      <TableCard>
                        <thead className="hairline-b"><tr><Th>Deal</Th><Th>Stage</Th>{showDealAmounts && <Th right>Value</Th>}</tr></thead>
                        <tbody>
                          {handDeals.map((d) => (
                            <tr key={d.id} className="hairline-t">
                              <Td className="font-medium">{d.title}</Td>
                              <Td><StatusPill status={d.stage} /></Td>
                              {showDealAmounts && <Td right>{fmtKES(d.amountCents)}</Td>}
                            </tr>
                          ))}
                        </tbody>
                      </TableCard>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {tab === "profitability" && (
            <>
              <ReportFilters preset={period.preset} from={period.from} to={period.to} />
              <CustomerProfitabilityReport
                data={await withOrg(() => customerProfitability(cid, period.from, period.to))}
                period={`${period.from} → ${period.to}`}
              />
            </>
          )}

          {tab === "spend" && (
            <>
              <ReportFilters preset={period.preset} from={period.from} to={period.to} />
              <VendorSpendReport
                data={await withOrg(() => vendorSpend(cid, period.from, period.to))}
                period={`${period.from} → ${period.to}`}
              />
            </>
          )}

          {tab === "statement" && (
            <StatementTab
              contact={c}
              docs={statementDocs}
              pays={statementPayments}
              openingBalanceCents={statementOpening?.cents}
              openingBalanceDate={statementOpening?.date}
            />
          )}

          {tab === "notes" && (
            <>
              <form action={note} className="card p-3 mb-3">
                <div className="flex gap-2">
                  <select name="kind" className="rounded-md border border-[var(--color-ink-200)] px-2 py-1.5 text-[12.5px] bg-white">
                    <option value="note">Note</option>
                    <option value="call">Call</option>
                    <option value="email">Email</option>
                    <option value="meeting">Meeting</option>
                  </select>
                  <input
                    name="content"
                    placeholder="Log a note, call, meeting…"
                    className="flex-1 min-w-0 rounded-md border border-[var(--color-ink-200)] px-3 py-1.5 text-[13px] outline-none focus:border-[var(--color-accent-500)]"
                  />
                  <button className="rounded-md bg-[var(--color-accent-500)] text-white text-[12.5px] font-medium px-3">Add</button>
                </div>
              </form>
              <div className="space-y-2">
                {acts.map((a) => (
                  <div key={a.id} className="card px-4 py-3">
                    <div className="text-[11px] text-[var(--color-ink-400)] capitalize">{a.kind} · {a.date}</div>
                    <div className="text-[13px] mt-0.5">{a.content}</div>
                  </div>
                ))}
                {acts.length === 0 && (
                  <div className="text-[12.5px] text-[var(--color-ink-400)] px-1">
                    No activity yet — keep notes on calls and follow-ups here.
                  </div>
                )}
              </div>
            </>
          )}

          {tab === "portal" && (
            <ClientPortalTab 
              contactId={cid} 
              portalUser={portalUser ? { email: portalUser.email, isActive: portalUser.isActive } : null} 
              orgSlug={o.portalSlug || o.id.toString()} 
            />
          )}
        </div>
      </div>
    </>
  );
}
