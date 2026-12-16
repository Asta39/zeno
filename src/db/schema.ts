import {
  pgTable,
  text,
  integer,
  bigint,
  boolean,
  doublePrecision,
  serial,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * All money is stored as integer cents (KES). Quantities are doubles.
 * Every posted document links to a journal entry — the ledger is the truth.
 */

const money = (name: string) => bigint(name, { mode: "number" });

export const org = pgTable("org", {
  id: serial("id").primaryKey(),
  /** Supabase auth.users UUID — one org per user. */
  userId: text("user_id").unique(),
  name: text("name").notNull().default(""),
  /** Public customer-portal slug: zeno.com/p/<slug> */
  portalSlug: text("portal_slug").unique(),
  kraPin: text("kra_pin"),
  vatRegistered: boolean("vat_registered").notNull().default(true),
  address: text("address"),
  phone: text("phone"),
  email: text("email"),
  /** Business website — shown as a clickable link on invoice/quote/bill etc.
   *  PDFs so a customer reading a printed/emailed document can tap through
   *  to it, same idea as the logo/brand color but for the website itself. */
  website: text("website"),
  logoUrl: text("logo_url"),
  /** Marketing email: the company's own sending domain, verified in Resend.
   *  Marketing email is only sent once status is "verified". */
  emailDomain: text("email_domain"),
  emailDomainId: text("email_domain_id"),
  emailDomainStatus: text("email_domain_status"), // not_started | pending | verified | failed | partially_verified | partially_failed
  emailDomainRecords: text("email_domain_records"), // JSON of the DNS records Resend asks for
  emailFromName: text("email_from_name"),
  emailFromLocal: text("email_from_local"), // the part before @, e.g. "hello"
  emailReplyTo: text("email_reply_to"),
  /** Link-in-bio page at /p/<slug>/join. */
  bioEnabled: boolean("bio_enabled").notNull().default(false),
  bioHeadline: text("bio_headline"),
  bioText: text("bio_text"),
  bioFormId: integer("bio_form_id"),
  brandColor: text("brand_color").notNull().default("#0f766e"),
  invoicePrefix: text("invoice_prefix").notNull().default("INV-"),
  invoiceTemplate: text("invoice_template").notNull().default("default"),
  quoteTemplate: text("quote_template").notNull().default("default"),
  nextInvoiceNo: integer("next_invoice_no").notNull().default(1),
  nextQuoteNo: integer("next_quote_no").notNull().default(1),
  nextCreditNoteNo: integer("next_credit_note_no").notNull().default(1),
  nextPoNo: integer("next_po_no").notNull().default(1),
  nextPaymentNo: integer("next_payment_no").notNull().default(1),
  cuSerial: text("cu_serial"), // eTIMS control unit serial (simulated in v1)
  customDocumentColumnName: text("custom_document_column_name"),
  documentFooterText: text("document_footer_text"),
  paymentInfoText: text("payment_info_text"),
  termsText: text("terms_text"),
  dataSegregation: boolean("data_segregation").notNull().default(false),
  /** Staff home dashboard "Collected this year" stat card — admin-controlled, org-wide. */
  showCollectedThisYearCard: boolean("show_collected_this_year_card").notNull().default(true),
  /** Invoice & quote overview's yearly money breakdown (outstanding/past due/paid
   *  totals for the year) — separate from showBreakdown's own-vs-org-wide gate,
   *  lets an admin hide these totals from staff even when they can otherwise
   *  see org-wide data. */
  showInvoiceCollectionTotals: boolean("show_invoice_collection_totals").notNull().default(true),
  /** Manufacturing / Bill of Materials — off by default, most orgs resell
   *  items as-is rather than building products from components. Gates the
   *  BOM tab on the item form. */
  bomEnabled: boolean("bom_enabled").notNull().default(false),
  /** Refuse to post a sale when a tracked component (direct or via a kit's
   *  BOM) doesn't have enough stock on hand, instead of silently going
   *  negative at the last known cost. Off by default — some orgs sell ahead
   *  of stock intentionally and true up later. */
  blockInsufficientStock: boolean("block_insufficient_stock").notNull().default(false),
  /** Books lock: journal entries dated on/before this date are rejected. */
  lockDate: text("lock_date"),
  /** When on, completing a bank/M-Pesa reconciliation checks whether every
   *  active bank/M-Pesa account is now reconciled through the same month
   *  and, if so, auto-advances lockDate to that month's end. Opt-in and
   *  forward-only — never moves lockDate earlier on its own. */
  autoLockOnReconciliation: boolean("auto_lock_on_reconciliation").notNull().default(false),
  /** When on, posting a bill requires an accountant/admin to approve it first. */
  requireBillApproval: boolean("require_bill_approval").notNull().default(false),
  /** Optional per-accountant cap for spend approvals; null means accountants can approve any amount. */
  accountantApprovalLimitCents: money("accountant_approval_limit_cents"),
  /** Optional SMS destination for spend approvals; falls back to the org phone when blank. */
  approvalRequestPhone: text("approval_request_phone"),
  /** Optional SMS destination texted a payout confirmation every time a bill
   *  or expense claim is actually paid out via gateway (by anyone — admin or
   *  accountant) — so the accountant can independently verify money moved
   *  without phoning whoever paid it. Separate from approvalRequestPhone,
   *  which is for approval requests, not payout confirmations. */
  accountantNotifyPhone: text("accountant_notify_phone"),
  /** Off (default) = anyone with invoices access can edit an issued invoice
   *  (matches the behavior before this toggle existed... except editing was
   *  actually hard-blocked entirely before this — see the fix that shipped
   *  alongside this). On = only the roles in issuedInvoiceEditRoles (plus
   *  the owner, always) can. */
  restrictIssuedInvoiceEdit: boolean("restrict_issued_invoice_edit").notNull().default(false),
  /** JSON array of role strings, e.g. ["admin","accountant"]. Only consulted
   *  when restrictIssuedInvoiceEdit is on. */
  issuedInvoiceEditRoles: text("issued_invoice_edit_roles"),
  /** When on, staff see a clock-in/out card on their dashboard. */
  timeTrackingEnabled: boolean("time_tracking_enabled").notNull().default(false),
  /** When on, every item must belong to an admin-managed item group. */
  itemGroupsEnabled: boolean("item_groups_enabled").notNull().default(false),
  /** When on, every customer must belong to an admin-managed customer group.
   *  Defaults true — this was the unconditional, always-on behavior before
   *  this toggle existed, so existing orgs see no change unless they opt out. */
  customerGroupsEnabled: boolean("customer_groups_enabled").notNull().default(true),
  /** Max an accountant (not admin/owner) can pay out on an expense claim via
   *  gateway without admin approval first. 0 or null = unlimited — mirrors
   *  the bill-approval limit's shape but with 0-means-unlimited semantics,
   *  matching how this specific setting was specced. */
  expenseClaimPayoutLimitCents: money("expense_claim_payout_limit_cents"),
  /** Which connected gateway (mpesa_daraja | kopokopo) to use for automatic
   *  expense-claim payouts — orgs with more than one connected gateway can't
   *  have that picked implicitly ("first enabled"); null falls back to that
   *  first-enabled behavior for orgs that only have one anyway. */
  expenseClaimPayoutGatewayId: text("expense_claim_payout_gateway_id"),
  /** Which connected gateway actually settles this org's M-Pesa till —
   *  some orgs receive M-Pesa money through Kopo Kopo rather than a direct
   *  Daraja integration. Account routing itself doesn't need this (webhook.ts
   *  already posts any gateway's settlement into the bankAccounts row with
   *  kind='mpesa' regardless of which gateway confirmed it); this exists so
   *  the UI can label that account "(via Kopo Kopo)" instead of implying
   *  it's Safaricom Daraja specifically. Null = no non-Daraja gateway noted. */
  mpesaTillGatewayId: text("mpesa_till_gateway_id"),
  /** Default gateway pre-selected when paying a bill/vendor out via gateway —
   *  same "which of my connected gateways should this smoothly default to"
   *  pattern as expenseClaimPayoutGatewayId, just for vendor bill payouts.
   *  Null falls back to whichever connected gateway sorts first. */
  billPayoutGatewayId: text("bill_payout_gateway_id"),
  /** Shown once, right after onboarding — the "Welcome to your trial"
   *  screen. Null = not shown yet; set the moment they continue past it
   *  (whether or not they picked a module preference), so it never shows
   *  again. */
  trialWelcomeSeenAt: text("trial_welcome_seen_at"),
  /** Which modules the org said they want going forward, captured on the
   *  welcome screen — "crm" | "crm_accounting" | "crm_payroll" | "all".
   *  Informational only (every active org still gets full access — see
   *  billing.ts) so the sales/support team knows what to configure or
   *  follow up about when the trial ends. Null = not stated. */
  modulePreference: text("module_preference"),
  /** Which modules this org has actually paid for and should see — toggled
   *  by the admin on the org detail page after recording a module payment.
   *  UI visibility only (Sidebar.tsx): the underlying ledger/payroll keeps
   *  posting and calculating in the background regardless of these flags —
   *  nothing is deleted or functionally disabled, a disabled module's
   *  sidebar links just don't render. Default true on all three so every
   *  existing org (pre-dating this feature) keeps seeing everything unless
   *  an admin deliberately restricts a new org. */
  crmEnabled: boolean("crm_enabled").notNull().default(true),
  accountingEnabled: boolean("accounting_enabled").notNull().default(true),
  payrollEnabled: boolean("payroll_enabled").notNull().default(true),
});

export const accounts = pgTable("accounts", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  code: text("code").notNull(),
  name: text("name").notNull(),
  // asset | liability | equity | income | expense
  type: text("type").notNull(),
  subtype: text("subtype").notNull().default("other"),
  description: text("description"),
  isSystem: boolean("is_system").notNull().default(false),
  archived: boolean("archived").notNull().default(false),
  /** Optional parent for chart-of-accounts hierarchy (self-reference). */
  parentAccountId: integer("parent_account_id"),
}, (t) => ({
  orgIdx: index("idx_accounts_org").on(t.orgId),
  orgCodeUnique: uniqueIndex("idx_accounts_org_code").on(t.orgId, t.code),
  parentIdx: index("idx_accounts_parent").on(t.parentAccountId),
}));

export const contacts = pgTable("contacts", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  kind: text("kind").notNull(), // customer | vendor | both
  displayName: text("display_name").notNull(),
  companyName: text("company_name"),
  email: text("email"),
  phone: text("phone"),
  kraPin: text("kra_pin"), // buyer PIN for eTIMS input-VAT claims
  address: text("address"),
  city: text("city"),
  notes: text("notes"),
  isWithholdingAgent: boolean("is_withholding_agent").notNull().default(false),
  /** Vendor's default payout details — optional. Autofills the payout
   *  destination fields on new bills/POs for this vendor so it doesn't have
   *  to be retyped every time; still editable per-document. */
  payoutDestinationType: text("payout_destination_type"), // phone | till | paybill
  payoutDestination: text("payout_destination"),
  payoutAccountNumber: text("payout_account_number"),
  /** Admin-defined customer segment. Required for new customers via the form;
   *  nullable so legacy/imported contacts stay valid as "Ungrouped". */
  groupId: integer("group_id"),
  archived: boolean("archived").notNull().default(false),
  /** Balance brought forward from a previous system, as of a chosen date —
   *  posts a real journal entry (DR/CR Accounts Receivable or Payable
   *  against "Opening Balance Adjustments", never revenue/expense) so the
   *  balance sheet and this contact's statement are correct without
   *  fabricating a backdated invoice/bill history. Mirrors the bank-account
   *  opening-balance pattern in _setMoneyAccountOpeningBalance. */
  openingBalanceCents: money("opening_balance_cents").notNull().default(0),
  openingBalanceDate: text("opening_balance_date"),
  openingBalanceEntryId: integer("opening_balance_entry_id"),
  /** Free-text lead source ("referral", "walk-in", "Instagram") — not an
   *  enum, matches how activities.kind is already free-text by convention.
   *  Assigned staff member owns the relationship; next follow-up date drives
   *  the "Follow up due" worklist on the contacts list — both non-financial,
   *  built for roles (Marketer) that create/nurture contacts but see none
   *  of their money. */
  source: text("source"),
  /** Free-text detail behind the source: which creator, which event, who
   *  referred them. The source itself is one of LEAD_SOURCES (src/lib/marketing.ts). */
  sourceDetail: text("source_detail"),
  /** First-touch marketing campaign that brought this contact in. */
  marketingCampaignId: integer("marketing_campaign_id"),
  /** Direct-marketing consent (Kenya Data Protection Act):
   *  unknown | granted | opted_out. Opted-out contacts are skipped by every bulk send. */
  marketingConsent: text("marketing_consent").notNull().default("unknown"),
  marketingConsentAt: text("marketing_consent_at"),
  /** Tracked link that brought this contact in (lead form submissions). */
  firstLinkId: integer("first_link_id"),
  nextFollowUpAt: text("next_follow_up_at"),
  assignedMemberId: integer("assigned_member_id"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgKindIdx: index("idx_contacts_org").on(t.orgId, t.kind),
  groupIdx: index("idx_contacts_group").on(t.orgId, t.groupId),
  followUpIdx: index("idx_contacts_follow_up").on(t.orgId, t.nextFollowUpAt),
}));

/** Admin-created customer segments — tag customers to slice reports by segment. */
export const customerGroups = pgTable("customer_groups", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  /** Optional parent for nested subgroups (e.g. "Nairobi Office" -> "Wholesale"). Self-reference, same pattern as accounts.parentAccountId. */
  parentGroupId: integer("parent_group_id"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgNameUnique: uniqueIndex("idx_customer_groups_org_name").on(t.orgId, t.name),
  parentIdx: index("idx_customer_groups_parent").on(t.parentGroupId),
}));

/**
 * Customer ↔ group membership. A customer can belong to several groups (e.g.
 * Wholesale + NGO), so this is a join table rather than a column on contacts.
 * contacts.groupId is retained for back-compat but memberships are the truth.
 */
export const contactGroupMemberships = pgTable("contact_group_memberships", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  contactId: integer("contact_id").notNull(),
  groupId: integer("group_id").notNull(),
}, (t) => ({
  pairUnique: uniqueIndex("idx_contact_group_unique").on(t.contactId, t.groupId),
  groupIdx: index("idx_contact_group_by_group").on(t.orgId, t.groupId),
}));

export const activities = pgTable("activities", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  contactId: integer("contact_id").notNull(),
  kind: text("kind").notNull(), // note | call | email | meeting
  content: text("content").notNull(),
  date: text("date").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgContactIdx: index("idx_activities_org").on(t.orgId, t.contactId),
}));

export const subscriptions = pgTable("subscriptions", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  // trial | active | suspended — trial-expired is derived (today > trialEndsAt),
  // not stored; suspended is an explicit admin hard-stop. See src/lib/billing.ts.
  billingStatus: text("billing_status").notNull().default("trial"),
  /** What billingStatus was before an admin suspended (locked) the org —
   *  "trial" or "active" — so reinstating puts it back where it was instead
   *  of turning a locked trial into a free paid account. Null when not suspended. */
  suspendedFrom: text("suspended_from"),
  trialEndsAt: text("trial_ends_at").notNull(), // ISO date, createdAt + TRIAL_DAYS (src/lib/billing.ts)
  activatedAt: text("activated_at"), // ISO date — set when admin activates post-trial; null = never activated
  monthlyFeeCents: money("monthly_fee_cents").notNull().default(0), // admin-editable per-org maintenance fee
  nextMaintenanceDueAt: text("next_maintenance_due_at"), // ISO date
  /** id of the auto-created Contact for this org inside PLATFORM_ORG_ID's own
   *  org (see src/lib/platform-invoicing.ts) — null until this org has been
   *  linked. Both this and linkedRecurringTemplateId double as the dedupe
   *  key: contacts has no natural unique constraint to match against. */
  linkedContactId: integer("linked_contact_id"),
  /** id of the auto-created recurring maintenance-fee invoice template for
   *  this org inside PLATFORM_ORG_ID's own org. Null = not linked. */
  linkedRecurringTemplateId: integer("linked_recurring_template_id"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgUnique: uniqueIndex("idx_subscriptions_org").on(t.orgId),
}));

export const deals = pgTable("deals", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  contactId: integer("contact_id").notNull(),
  title: text("title").notNull(),
  amountCents: money("amount_cents").notNull().default(0),
  // lead | qualified | proposal | negotiation | won | lost
  stage: text("stage").notNull().default("lead"),
  expectedClose: text("expected_close"),
  notes: text("notes"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const items = pgTable("items", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  kind: text("kind").notNull(), // service | goods
  itemGroupId: integer("item_group_id"),
  name: text("name").notNull(),
  sku: text("sku"),
  unit: text("unit").notNull().default("unit"),
  description: text("description"),
  salePriceCents: money("sale_price_cents").notNull().default(0),
  purchaseCostCents: money("purchase_cost_cents").notNull().default(0),
  // eTIMS tax classes: B16 (16%), C0 (zero-rated), A_EXEMPT, D_NONVAT
  taxClass: text("tax_class").notNull().default("B16"),
  salesAccountId: integer("sales_account_id"),
  purchaseAccountId: integer("purchase_account_id"),
  trackInventory: boolean("track_inventory").notNull().default(false),
  /** How this item's qty is entered, when it's not just a plain count —
   *  "length" (a single number, e.g. meters off a roll) or "area" (width ×
   *  height entered separately, multiplied into one qty). Null = plain
   *  count, the default for most items. Purely a data-entry convenience:
   *  the stored qty/unit is identical either way, this only changes which
   *  input(s) the UI shows when entering it (opening stock, BOM lines,
   *  invoice/bill lines). */
  measurementType: text("measurement_type"), // null | length | area
  reorderLevel: doublePrecision("reorder_level").notNull().default(0),
  archived: boolean("archived").notNull().default(false),
}, (t) => ({
  orgIdx: index("idx_items_org").on(t.orgId),
  groupIdx: index("idx_items_group").on(t.orgId, t.itemGroupId),
}));

/** Bill of Materials — what tracked-inventory components a finished/kit item
 *  is made from, and how much of each one unit of sale consumes. A parent
 *  item with rows here is a "kit": it carries no stock of its own — selling
 *  it consumes its components' FIFO stock instead (see consumeForSale in
 *  posting.ts). qtyPerUnit is the material actually in the product;
 *  wasteQtyPerUnit is unusable offcut/scrap consumed alongside it (e.g. a
 *  sticker roll's trimmed edge) — physically consumed the same way, but
 *  posted to a separate Production Waste expense account so it's visible
 *  instead of silently inflating the product's own cost. */
export const itemBoms = pgTable("item_boms", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  parentItemId: integer("parent_item_id").notNull(),
  componentItemId: integer("component_item_id").notNull(),
  qtyPerUnit: doublePrecision("qty_per_unit").notNull().default(1),
  wasteQtyPerUnit: doublePrecision("waste_qty_per_unit").notNull().default(0),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgParentIdx: index("idx_item_boms_org_parent").on(t.orgId, t.parentItemId),
}));

/** Admin-created item segments — can be enforced org-wide for inventory hygiene and reporting. */
export const itemGroups = pgTable("item_groups", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  /** Optional parent for nested subgroups. Self-reference, same pattern as accounts.parentAccountId. */
  parentGroupId: integer("parent_group_id"),
  /** goods | service | both — restricts which item kind can be assigned to this group. Default 'both' keeps every pre-existing group usable exactly as before. */
  appliesTo: text("applies_to").notNull().default("both"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgNameUnique: uniqueIndex("idx_item_groups_org_name").on(t.orgId, t.name),
  parentIdx: index("idx_item_groups_parent").on(t.parentGroupId),
}));

/**
 * Item "kinds" (goods, service, and any admin-defined custom types) — every
 * org is seeded with the two system types on creation; admins can add more
 * (e.g. "unprocessed") and set per-type whether an item group is mandatory.
 * items.kind stores this table's `name`, not a foreign key — same
 * plain-column self-reference convention used for accounts.parentAccountId.
 */
export const itemTypes = pgTable("item_types", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  isGroupMandatory: boolean("is_group_mandatory").notNull().default(true),
  /** System types (goods, service) can't be renamed or deleted. */
  isSystem: boolean("is_system").notNull().default(false),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgNameUnique: uniqueIndex("idx_item_types_org_name").on(t.orgId, t.name),
}));

/** FIFO cost lots. Purchases append lots; sales consume remainingQty oldest-first. */
export const stockLots = pgTable("stock_lots", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  itemId: integer("item_id").notNull(),
  warehouseId: integer("warehouse_id").notNull(),
  date: text("date").notNull(),
  qty: doublePrecision("qty").notNull(),
  remainingQty: doublePrecision("remaining_qty").notNull(),
  unitCostCents: money("unit_cost_cents").notNull(),
  sourceType: text("source_type").notNull(), // bill | opening | adjustment | transfer
  sourceId: integer("source_id"),
}, (t) => ({
  orgItemIdx: index("idx_stock_lots_org").on(t.orgId, t.itemId),
  orgWarehouseIdx: index("idx_stock_lots_warehouse").on(t.orgId, t.warehouseId),
}));

export const warehouses = pgTable("warehouses", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  archived: boolean("archived").notNull().default(false),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgIdx: index("idx_warehouses_org").on(t.orgId),
}));

/** Move stock between warehouses at the same weighted-average cost — no GL impact, inventory stays the same asset. */
export const stockTransfers = pgTable("stock_transfers", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  itemId: integer("item_id").notNull(),
  fromWarehouseId: integer("from_warehouse_id").notNull(),
  toWarehouseId: integer("to_warehouse_id").notNull(),
  qty: doublePrecision("qty").notNull(),
  unitCostCents: money("unit_cost_cents").notNull(),
  date: text("date").notNull(),
  note: text("note"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgIdx: index("idx_stock_transfers_org").on(t.orgId),
}));

/**
 * Unified transactional documents.
 * type: quote | invoice | credit_note | bill | purchase_order | expense
 * status: draft | open | partial | paid | accepted | declined | closed | void
 */
export const documents = pgTable("documents", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  type: text("type").notNull(),
  number: text("number").notNull(),
  contactId: integer("contact_id"),
  date: text("date").notNull(),
  dueDate: text("due_date"),
  status: text("status").notNull().default("draft"),
  /** Quotes only: when it was accepted, declined or converted. Null for
   *  open quotes and for quotes decided before this column existed. */
  decidedAt: text("decided_at"),
  isTemplate: boolean("is_template").notNull().default(false),
  taxInclusive: boolean("tax_inclusive").notNull().default(false),
  notes: text("notes"),
  subtotalCents: money("subtotal_cents").notNull().default(0),
  taxCents: money("tax_cents").notNull().default(0),
  totalCents: money("total_cents").notNull().default(0),
  /** Discount on the whole document, on top of per-line discounts: "percent"
   *  (discountValue = 0–100) or "fixed" (discountValue = cents), in the
   *  document's pricing terms. Already spread into each line's net/VAT, so
   *  the ledger and VAT returns need nothing extra; discountCents is the
   *  amount it came to, kept for display. */
  /** Display currency (KES default). For a foreign one, lines also keep the
   *  typed foreign price (documentLines.fxUnitPriceCents) and every KES
   *  column holds the converted amount at fxRate (KSh per 1 unit) — only KES
   *  is ever posted, so the books stay in shillings. */
  currency: text("currency").notNull().default("KES"),
  fxRate: doublePrecision("fx_rate").notNull().default(1),
  discountType: text("discount_type"),
  discountValue: doublePrecision("discount_value").notNull().default(0),
  discountCents: money("discount_cents").notNull().default(0),
  paidCents: money("paid_cents").notNull().default(0),
  /** Sum of credit notes applied against this invoice — kept separate from paidCents
   * (real cash received) so cash-collected reports don't get inflated by non-cash credits. */
  creditedCents: money("credited_cents").notNull().default(0),
  sourceDocId: integer("source_doc_id"), // quote → invoice lineage
  journalEntryId: integer("journal_entry_id"),
  // eTIMS fields (populated on invoice issue by the TaxDevice)
  cuInvoiceNumber: text("cu_invoice_number"),
  cuSerial: text("cu_serial"),
  qrUrl: text("qr_url"),
  // expense-specific: paid-from bank account
  paidFromBankAccountId: integer("paid_from_bank_account_id"),
  /** Bills only, captured at creation so an admin approving remotely (SMS
   *  link, no login) can pay it out immediately without knowing the vendor's
   *  payout details themselves. Required at bill-creation time in the UI. */
  payoutDestination: text("payout_destination"),
  payoutDestinationType: text("payout_destination_type"), // phone | till | paybill
  payoutAccountNumber: text("payout_account_number"), // paybill account number only
  /**
   * Cost attribution for expenses/bills: which customer the cost was incurred
   * for, and the invoice it was rebilled on (if any). Distinct from contactId,
   * which is the vendor you paid — this is the customer you spent it for, so
   * job/customer profitability can be reported.
   */
  customerContactId: integer("customer_contact_id"),
  relatedInvoiceId: integer("related_invoice_id"),
  isBillable: boolean("is_billable").notNull().default(false),
  // set when a bill approval is rejected, shown back to the submitter
  approvalNote: text("approval_note"),
  // Snapshot of who created the document — survives staff renames/removal, shown on the PDF as "Sales Agent".
  createdByName: text("created_by_name"),
  createdByRole: text("created_by_role"),
  /** Member who created it (null = the org owner, or a document from before this column). Year in Books counts "customers you served" from it. */
  createdByMemberId: integer("created_by_member_id"),
  /** Marketing attribution: the campaign this sale or spend belongs to, and
   *  the promo code a customer used. Non-financial tags, editable after issue. */
  marketingCampaignId: integer("marketing_campaign_id"),
  promoCodeId: integer("promo_code_id"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgTypeStatusIdx: index("idx_documents_org").on(t.orgId, t.type, t.status),
  contactIdx: index("idx_documents_contact").on(t.contactId),
}));

export const documentLines = pgTable("document_lines", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  documentId: integer("document_id").notNull(),
  itemId: integer("item_id"),
  description: text("description").notNull(),
  qty: doublePrecision("qty").notNull().default(1),
  unitPriceCents: money("unit_price_cents").notNull().default(0),
  /** Foreign-currency documents only: the unit price as typed, in that currency's cents. */
  fxUnitPriceCents: money("fx_unit_price_cents"),
  discountPct: doublePrecision("discount_pct").notNull().default(0),
  taxClass: text("tax_class").notNull().default("B16"),
  taxRateBp: integer("tax_rate_bp").notNull().default(1600), // basis points ×100 = 16.00%
  netCents: money("net_cents").notNull().default(0),
  taxCents: money("tax_cents").notNull().default(0),
  grossCents: money("gross_cents").notNull().default(0),
  accountId: integer("account_id"), // income/expense account override
  cogsCents: money("cogs_cents").notNull().default(0), // FIFO cost consumed (audit)
  position: integer("position").notNull().default(0),
  /** Section heading row — description holds the heading text, everything
   *  else stays zero. Purely presentational: contributes nothing to totals/
   *  VAT (computeDocument sums qty×price, which is 0 here), never has an
   *  itemId/accountId, and posting.ts skips it like any other zero-amount
   *  line — no changes needed there. */
  isHeading: boolean("is_heading").notNull().default(false),
  customColumnValue: text("custom_column_value"),
  costCenterId: integer("cost_center_id"), // optional dimension tag, flows into the posted journal line
  warehouseId: integer("warehouse_id"), // stock location for tracked items; null = org's default warehouse
  /** Purchase-order lines only: running total already billed via convertPoToBill, enabling partial receipt/billing. */
  billedQty: doublePrecision("billed_qty").notNull().default(0),
  /** Sold item's Bill of Materials FIFO consumption, JSON-encoded:
   *  [{componentItemId, usedQty, usedCostCents, wasteQty, wasteCostCents}, ...].
   *  Null for a normal (non-kit) line. Lets voidDocument restore the exact
   *  component lots/costs consumed instead of the wrong thing (there's no
   *  stock on the kit item itself to restore — the real consumption happened
   *  on its components). */
  bomConsumptionJson: text("bom_consumption_json"),
}, (t) => ({
  orgDocIdx: index("idx_document_lines_org").on(t.orgId, t.documentId),
}));

export const documentAssignments = pgTable("document_assignments", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  documentId: integer("doc_id").notNull().references(() => documents.id),
  memberId: integer("member_id").notNull(), // can't reference members easily if it's below, we'll just store integer
  assignedById: integer("assigned_by_id"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgDocIdx: index("idx_document_assignments_org").on(t.orgId, t.documentId),
}));

export const payments = pgTable("payments", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  number: text("number").notNull(),
  direction: text("direction").notNull(), // in (customer) | out (vendor)
  contactId: integer("contact_id"),
  documentId: integer("document_id"), // invoice or bill being settled
  date: text("date").notNull(),
  amountCents: money("amount_cents").notNull(), // gross amount applied to the document
  whtCents: money("wht_cents").notNull().default(0), // withheld income tax portion
  method: text("method").notNull().default("mpesa"), // mpesa | pochi | bank | cash | card | cheque
  bankAccountId: integer("bank_account_id"),
  reference: text("reference"),
  journalEntryId: integer("journal_entry_id"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgDocIdx: index("idx_payments_org").on(t.orgId, t.documentId),
}));

export const bankAccounts = pgTable("bank_accounts", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  kind: text("kind").notNull(), // bank | mpesa | cash | card
  accountId: integer("account_id").notNull(), // linked COA asset account
  openingBalanceCents: money("opening_balance_cents").notNull().default(0),
  openingBalanceDate: text("opening_balance_date"),
  openingBalanceEntryId: integer("opening_balance_entry_id"),
  archived: boolean("archived").notNull().default(false),
}, (t) => ({
  orgIdx: index("idx_bank_accounts_org").on(t.orgId),
}));

export const bankTransactions = pgTable("bank_transactions", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  bankAccountId: integer("bank_account_id").notNull(),
  date: text("date").notNull(),
  description: text("description").notNull(),
  amountCents: money("amount_cents").notNull(), // signed: + money in
  status: text("status").notNull().default("uncategorized"), // uncategorized | categorized | reconciled
  categoryAccountId: integer("category_account_id"),
  journalEntryId: integer("journal_entry_id"),
  externalRef: text("external_ref"), // e.g. M-Pesa receipt code — used to dedupe imports
  reconciliationId: integer("reconciliation_id"), // set when ticked in a completed reconciliation
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgCategoryIdx: index("idx_bank_txns_org").on(t.orgId, t.categoryAccountId),
}));

/** Append-only ledger. Only src/lib/posting.ts writes here. */
export const journalEntries = pgTable("journal_entries", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  date: text("date").notNull(),
  memo: text("memo"),
  sourceType: text("source_type").notNull(), // invoice | bill | payment | expense | manual | ...
  sourceId: integer("source_id"),
  reversalOfId: integer("reversal_of_id"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgIdx: index("idx_journal_entries_org").on(t.orgId),
}));

export const journalLines = pgTable("journal_lines", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  entryId: integer("entry_id").notNull(),
  accountId: integer("account_id").notNull(),
  debitCents: money("debit_cents").notNull().default(0),
  creditCents: money("credit_cents").notNull().default(0),
  contactId: integer("contact_id"),
  memo: text("memo"),
  costCenterId: integer("cost_center_id"), // optional dimension: department / project / location
}, (t) => ({
  orgEntryAccountIdx: index("idx_journal_lines_org").on(t.orgId, t.entryId, t.accountId),
  costCenterIdx: index("idx_journal_lines_cost_center").on(t.orgId, t.costCenterId),
}));

/* ---------------- Team, permissions, dashboard ---------------- */

/** Staff accounts. Org owner (org.userId) is implicit admin. */
export const members = pgTable("members", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  userId: text("user_id").notNull().unique(), // Supabase auth uuid
  email: text("email").notNull(),
  name: text("name").notNull().default(""),
  // admin | accountant | sales | hr | inventory | staff | marketer | <custom>
  role: text("role").notNull().default("staff"),
  active: boolean("active").notNull().default(true),
  /** Links this login to its payroll employee record — needed for
   *  self-service features (e.g. "my" salary advance requests/history)
   *  where the app has to know which employee the logged-in user is.
   *  Null until an admin sets it on the Staff & Roles page; nothing else
   *  in payroll depends on this link today. */
  employeeId: integer("employee_id"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgIdx: index("idx_members_org").on(t.orgId),
}));

/** Per-role module visibility, editable by admin. Missing row = role default. */
export const rolePermissions = pgTable("role_permissions", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  role: text("role").notNull(),
  permKey: text("perm_key").notNull(), // module key, e.g. "invoices"
  allowed: boolean("allowed").notNull().default(true),
});

export const todos = pgTable("todos", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  title: text("title").notNull(),
  done: boolean("done").notNull().default(false),
  dueDate: text("due_date"),
  createdAt: text("created_at").notNull(),
});

export const events = pgTable("events", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  title: text("title").notNull(),
  date: text("date").notNull(), // YYYY-MM-DD
  color: text("color").notNull().default("#0f766e"),
  /** Who added it — a role without "financials" (Marketer) only sees events
   *  they created themselves on the Home calendar, since anyone else's tend
   *  to be financial reminders (VAT filing, bill payments). Null = added
   *  before this column existed. */
  createdByMemberId: integer("created_by_member_id"),
  createdAt: text("created_at").notNull(),
});

/**
 * In-house team announcements posted by an admin within one org, readable by
 * whichever roles have the "announcements" permission. Distinct from the
 * platform-wide `announcements` table above (super-admin banner across every tenant).
 */
export const teamAnnouncements = pgTable("team_announcements", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  title: text("title").notNull(),
  body: text("body").notNull(),
  pinned: boolean("pinned").notNull().default(false),
  color: text("color").notNull().default("blue"), // banner color: blue | red | amber | green | purple | teal | pink | slate
  createdByName: text("created_by_name").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgIdx: index("idx_team_announcements_org").on(t.orgId),
}));

export const notifications = pgTable("notifications", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  memberId: integer("member_id").references(() => members.id),
  title: text("title").notNull(),
  body: text("body").notNull(),
  link: text("link"),
  isRead: boolean("is_read").notNull().default(false),
  createdAt: text("created_at").notNull(),
});

/**
 * Learned bank categorization rules: "descriptions containing <keyword> →
 * book to <account>". Saved automatically when a user categorizes a
 * transaction, then applied to future imports. Editable by the user.
 */
export const categorizationRules = pgTable("categorization_rules", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  keyword: text("keyword").notNull(), // lowercase substring to match on description
  direction: text("direction").notNull().default("out"), // in | out
  categoryAccountId: integer("category_account_id").notNull(),
  hits: integer("hits").notNull().default(1),
  createdAt: text("created_at").notNull(),
});

/* ---------------- Phase A: reconciliation & recurring ---------------- */

/**
 * A bank reconciliation session: tick imported/entered transactions until the
 * cumulative reconciled total equals the real statement balance, then complete.
 */
export const bankReconciliations = pgTable("bank_reconciliations", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  bankAccountId: integer("bank_account_id").notNull(),
  statementDate: text("statement_date").notNull(),
  statementBalanceCents: money("statement_balance_cents").notNull(),
  status: text("status").notNull().default("in_progress"), // in_progress | completed | cancelled
  completedAt: text("completed_at"),
  createdAt: text("created_at").notNull(),
});

export const mpesaTransactions = pgTable("mpesa_transactions", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  receiptNumber: text("receipt_number").notNull(),
  date: text("date").notNull(),
  amountCents: money("amount_cents").notNull(),
  phoneNumber: text("phone_number").notNull(),
  customerName: text("customer_name").notNull(),
  status: text("status").notNull().default("unmatched"), // unmatched | matched
  matchedPaymentId: integer("matched_payment_id"), // links to payments.id
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgReceiptIdx: uniqueIndex("idx_mpesa_transactions_receipt").on(t.orgId, t.receiptNumber),
}));

export const recurringTemplates = pgTable("recurring_templates", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  docType: text("doc_type").notNull(), // invoice | bill | expense
  contactId: integer("contact_id"),
  frequency: text("frequency").notNull(), // weekly | monthly | quarterly | yearly
  nextRunDate: text("next_run_date").notNull(),
  autoIssue: boolean("auto_issue").notNull().default(false), // skip draft state
  taxInclusive: boolean("tax_inclusive").notNull().default(false),
  linesJson: text("lines_json").notNull(), // serialized Array<DocLineInput>
  active: boolean("active").notNull().default(true),
  lastRunAt: text("last_run_at"),
  dueInDays: integer("due_in_days").notNull().default(30),
  /** When true, dueInDays is ignored and the generated document's due date
   *  is set to the last day of the month after the one it's generated in —
   *  a genuine "due at month-end" rule, not a day-count that only
   *  coincidentally lands there. */
  dueEndOfMonth: boolean("due_end_of_month").notNull().default(false),
  paidFromBankAccountId: integer("paid_from_bank_account_id"),
  notes: text("notes"),
  /** Staff member who owns this template — generated documents are assigned to them
   * (so they stay visible under data segregation) and only they get the run notification. */
  assignedMemberId: integer("assigned_member_id"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgNextRunIdx: index("idx_recurring_org_next").on(t.orgId, t.active, t.nextRunDate),
}));

/**
 * Prepaid expense schedules: a cost paid up front (rent, an annual
 * subscription, insurance) held in a current-asset account and moved to its
 * expense account month by month by the daily job. months = 0 is a deposit:
 * the payment is held and never expensed. Monthly postings are journal
 * entries with sourceType "prepaid_amortization" and sourceId = this id.
 */
export const prepaidSchedules = pgTable("prepaid_schedules", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  totalCents: money("total_cents").notNull(),
  paidDate: text("paid_date").notNull(),
  /** Null = the payment was already booked elsewhere; only the schedule runs. */
  paidFromBankAccountId: integer("paid_from_bank_account_id"),
  paymentJournalEntryId: integer("payment_journal_entry_id"),
  prepaidAccountId: integer("prepaid_account_id").notNull(),
  expenseAccountId: integer("expense_account_id").notNull(),
  startMonth: text("start_month").notNull(), // YYYY-MM, first month expensed
  months: integer("months").notNull(),
  status: text("status").notNull().default("active"), // active | completed
  createdAt: text("created_at").notNull(),
});

export const fixedAssets = pgTable("fixed_assets", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  assetAccountId: integer("asset_account_id").notNull(),
  depreciationAccountId: integer("depreciation_account_id").notNull(),
  expenseAccountId: integer("expense_account_id").notNull(),
  purchaseDate: text("purchase_date").notNull(),
  purchaseCostCents: money("purchase_cost_cents").notNull(),
  salvageValueCents: money("salvage_value_cents").notNull().default(0),
  usefulLifeMonths: integer("useful_life_months").notNull(),
  depreciationMethod: text("depreciation_method").notNull().default("straight_line"),
  status: text("status").notNull().default("active"), // active | disposed
  /** Set when the purchase itself was recorded here (DR asset · CR bank) —
   *  null means the asset was registered without posting a purchase entry,
   *  e.g. because it was already recorded via a bill elsewhere and this
   *  registration exists purely to track depreciation. */
  paidFromBankAccountId: integer("paid_from_bank_account_id"),
  purchaseJournalEntryId: integer("purchase_journal_entry_id"),
  /** How the asset left the register — sale | scrap | trade — set on
   *  disposal so the register/audit trail records why, not just that it
   *  happened. Null while still active. */
  disposalType: text("disposal_type"),
  createdAt: text("created_at").notNull(),
});

export const employees = pgTable("employees", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  kraPin: text("kra_pin"),
  nssfNumber: text("nssf_number"),
  shifNumber: text("shif_number"),
  basicSalaryCents: money("basic_salary_cents").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: text("created_at").notNull(),
});

export const payrollRuns = pgTable("payroll_runs", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  month: text("month").notNull(), // e.g. "2024-05"
  status: text("status").notNull().default("draft"), // draft | posting | posted
  journalEntryId: integer("journal_entry_id"), // once posted
  /** The Net Salary Payable liability account picked on the ledger-posting
   *  form — remembered so the later "pay salaries" step knows exactly which
   *  liability to clear, since it's operator-chosen per run, not fixed. */
  payablesAccountId: integer("payables_account_id"),
  /** Set once the net pay total has actually been paid out from a bank
   *  account — posting to the ledger only accrues the liability, it never
   *  touches cash on its own (same accrue-then-pay split bills/expense
   *  claims already use). Null = not yet paid. */
  paidFromBankAccountId: integer("paid_from_bank_account_id"),
  paidJournalEntryId: integer("paid_journal_entry_id"),
  paidAt: text("paid_at"),
  /** The Tax & Statutory Liabilities account picked on the ledger-posting
   *  form — like payablesAccountId, remembered so the later "remit tax"
   *  step knows exactly which liability to clear. Previously this value
   *  was only ever used transiently at post time and never saved, so there
   *  was no way to record actually paying PAYE/NSSF/SHIF/AHL over to KRA —
   *  the liability just accrued forever with no way to clear it against a
   *  real bank account. */
  taxLiabilitiesAccountId: integer("tax_liabilities_account_id"),
  taxPaidFromBankAccountId: integer("tax_paid_from_bank_account_id"),
  taxPaidJournalEntryId: integer("tax_paid_journal_entry_id"),
  taxPaidAt: text("tax_paid_at"),
  createdAt: text("created_at").notNull(),
});

export const payslips = pgTable("payslips", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  payrollRunId: integer("payroll_run_id").notNull().references(() => payrollRuns.id),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  grossPayCents: money("gross_pay_cents").notNull(),
  nssfCents: money("nssf_cents").notNull(),
  shifCents: money("shif_cents").notNull(),
  housingLevyCents: money("housing_levy_cents").notNull(),
  payeCents: money("paye_cents").notNull(),
  netPayCents: money("net_pay_cents").notNull(),
});

export const statutoryRules = pgTable("statutory_rules", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  type: text("type").notNull(), // PAYE, SHIF, NSSF_1, NSSF_2, AHL, RELIEF
  effectiveFrom: text("effective_from").notNull(), // YYYY-MM-DD
  effectiveTo: text("effective_to"), // YYYY-MM-DD or null
  calculationType: text("calculation_type").notNull(), // banded, flat_percent, capped, flat_amount
  parametersJson: text("parameters_json").notNull(), // serialized parameters
  createdAt: text("created_at").notNull(),
});

export const payrollRunLineItems = pgTable("payroll_run_line_items", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  payrollRunId: integer("payroll_run_id").notNull().references(() => payrollRuns.id),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  type: text("type").notNull(), // gross_pay, deduction, addition, net_pay
  subType: text("sub_type"), // PAYE, SHIF, NSSF, AHL, loan, adjustment
  amountCents: money("amount_cents").notNull(), // absolute value
  isDeduction: boolean("is_deduction").notNull().default(false),
  statutoryRuleId: integer("statutory_rule_id").references(() => statutoryRules.id),
});

/** Days each employee worked in a payroll run (half days allowed). Basic pay
 *  is pro-rated by daysWorked ÷ workingDays; editable while the run is a
 *  draft, defaulting to the month's working days less unpaid leave. */
export const payrollRunAttendance = pgTable("payroll_run_attendance", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  payrollRunId: integer("payroll_run_id").notNull().references(() => payrollRuns.id),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  daysWorked: doublePrecision("days_worked").notNull(),
  workingDays: integer("working_days").notNull(),
}, (t) => ({
  runEmployeeIdx: uniqueIndex("uq_payroll_run_attendance").on(t.payrollRunId, t.employeeId),
}));

export const customRoles = pgTable("custom_roles", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgNameIdx: uniqueIndex("idx_custom_roles_org_name").on(t.orgId, t.name),
}));

export const payrollAdjustments = pgTable("payroll_adjustments", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  correctingRunId: integer("correcting_run_id").references(() => payrollRuns.id), 
  originalRunId: integer("original_run_id").references(() => payrollRuns.id), 
  amountCents: money("amount_cents").notNull(),
  isTaxable: boolean("is_taxable").notNull().default(true),
  isDeduction: boolean("is_deduction").notNull().default(false),
  reason: text("reason").notNull(),
  createdAt: text("created_at").notNull(),
});

export const loanLedger = pgTable("loan_ledger", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  principalCents: money("principal_cents").notNull(),
  balanceCents: money("balance_cents").notNull(),
  installmentCents: money("installment_cents").notNull(),
  type: text("type").notNull().default("amortizing"), // amortizing, recurring_fixed
  /** loan | advance — same repayment/deduction mechanism either way (payroll
   *  just pulls every active row), this only separates which tab
   *  (Loans vs Salary Advances) a row shows up on. */
  kind: text("kind").notNull().default("loan"),
  status: text("status").notNull().default("active"), // active, paid, paused
  /** Disbursement — DR Accounts Receivable (1200) · CR this bank/cash
   *  account. Recovery already credited AR on every payroll deduction (see
   *  payroll/runs/actions.ts) with no corresponding debit ever posted here,
   *  which meant recovering a staff loan quietly drove AR negative forever.
   *  Null when a loan predates this (or was deliberately not disbursed
   *  through the org's own books — e.g. a pre-existing balance). */
  disbursedFromBankAccountId: integer("disbursed_from_bank_account_id"),
  disbursementJournalEntryId: integer("disbursement_journal_entry_id"),
  createdAt: text("created_at").notNull(),
});

/**
 * A staff member's request for a salary advance — separate from loanLedger
 * because it has its own request/review lifecycle before any money moves.
 * Once approved, a loanLedger row (kind: "advance") is created to actually
 * disburse and recover it through payroll — this table just tracks the ask.
 */
export const salaryAdvanceRequests = pgTable("salary_advance_requests", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  /** Who submitted it — null when an accountant/admin created it directly
   *  for a staff member rather than the staff member requesting it. */
  requestedByMemberId: integer("requested_by_member_id"),
  amountCents: money("amount_cents").notNull(),
  reason: text("reason"),
  status: text("status").notNull().default("pending"), // pending | approved | rejected
  reviewedByName: text("reviewed_by_name"),
  reviewNote: text("review_note"),
  /** Set once approved and disbursed — the actual loanLedger row this
   *  request turned into. */
  loanLedgerId: integer("loan_ledger_id"),
  createdAt: text("created_at").notNull(),
  reviewedAt: text("reviewed_at"),
});

export const loanInstallments = pgTable("loan_installments", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  loanId: integer("loan_id").notNull().references(() => loanLedger.id),
  payrollRunId: integer("payroll_run_id").notNull().references(() => payrollRuns.id),
  amountCents: money("amount_cents").notNull(),
  createdAt: text("created_at").notNull(),
});

/**
 * A direct cash repayment against a staff loan, made outside payroll (e.g.
 * the employee hands over cash, or pays via M-Pesa) — separate from
 * loanInstallments, which is strictly payroll-deduction-driven and requires
 * a payrollRunId. Posts DR the bank/cash account · CR Accounts Receivable
 * (1200), the exact reverse of issueStaffLoan's disbursement entry.
 */
export const loanManualRepayments = pgTable("loan_manual_repayments", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  loanId: integer("loan_id").notNull().references(() => loanLedger.id),
  amountCents: money("amount_cents").notNull(),
  bankAccountId: integer("bank_account_id").notNull(),
  journalEntryId: integer("journal_entry_id").notNull(),
  date: text("date").notNull(),
  createdAt: text("created_at").notNull(),
});

/**
 * Money the business itself has borrowed from an outside lender — bank,
 * SACCO, M-Pesa loan product, asset financier, director. The liability
 * lives on liabilityAccountId (Loans Payable 2400 by default); the
 * outstanding balance is principalCents minus the principal part of every
 * repayment. receiptJournalEntryId is null when the loan was already in the
 * books (opening balance / manual journal) when it was registered here, so
 * registering it doesn't double the liability.
 */
export const externalLoans = pgTable("external_loans", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  lender: text("lender").notNull(),
  reference: text("reference"),
  liabilityAccountId: integer("liability_account_id").notNull(),
  /** Default expense account for the interest part of repayments. */
  interestAccountId: integer("interest_account_id"),
  principalCents: money("principal_cents").notNull(),
  startDate: text("start_date").notNull(),
  receivedIntoBankAccountId: integer("received_into_bank_account_id"),
  receiptJournalEntryId: integer("receipt_journal_entry_id"),
  interestRateBp: integer("interest_rate_bp"), // informational, e.g. 1400 = 14% p.a.
  /** Total interest over the loan's term. It's added to the loan account up
   *  front (DR Unexpired Loan Interest 2410 · CR loan account), so the
   *  outstanding balance includes it, then expensed 1/termMonths each
   *  month-end via externalLoanInterestSchedule. */
  interestTotalCents: money("interest_total_cents").notNull().default(0),
  termMonths: integer("term_months"),
  interestSetupEntryId: integer("interest_setup_entry_id"),
  notes: text("notes"),
  status: text("status").notNull().default("active"), // active | closed
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgIdx: index("idx_external_loans_org").on(t.orgId),
}));

/** One month of a loan's interest, expensed at periodEnd (DR interest
 *  expense · CR Unexpired Loan Interest). journalEntryId is null until the
 *  daily cron (or loan setup, for months already past) posts it. */
export const externalLoanInterestSchedule = pgTable("external_loan_interest_schedule", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  loanId: integer("loan_id").notNull().references(() => externalLoans.id),
  periodEnd: text("period_end").notNull(),
  amountCents: money("amount_cents").notNull(),
  journalEntryId: integer("journal_entry_id"),
  postedAt: text("posted_at"),
}, (t) => ({
  loanPeriodIdx: uniqueIndex("uq_external_loan_interest_period").on(t.loanId, t.periodEnd),
  dueIdx: index("idx_external_loan_interest_due").on(t.periodEnd),
}));

/** A payment against an externalLoans row: DR the loan account · CR the
 *  bank/M-Pesa account it was paid from. It reduces the outstanding balance
 *  (principal + interest); interest is expensed separately on the schedule.
 *  (The table's legacy interest_cents / interest_account_id columns, from a
 *  first version that split each payment, are unused and default to 0/null.) */
export const externalLoanRepayments = pgTable("external_loan_repayments", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  loanId: integer("loan_id").notNull().references(() => externalLoans.id),
  date: text("date").notNull(),
  amountCents: money("principal_cents").notNull().default(0),
  bankAccountId: integer("bank_account_id").notNull(),
  reference: text("reference"),
  journalEntryId: integer("journal_entry_id").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  loanIdx: index("idx_external_loan_repayments_loan").on(t.orgId, t.loanId),
}));

export const leaveRecords = pgTable("leave_records", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  month: text("month").notNull(), // e.g. "2024-05"
  unpaidDaysCount: integer("unpaid_days_count").notNull().default(0),
  createdAt: text("created_at").notNull(),
});

export const paymentGateways = pgTable("payment_gateways", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  gatewayId: text("gateway_id").notNull(), // mpesa_daraja, kopokopo
  enabled: boolean("enabled").notNull().default(false),
  environment: text("environment").notNull().default("sandbox"), // sandbox | production
  configJson: text("config_json"), // encrypted json string
  webhookSecret: text("webhook_secret"), // random token embedded in callback URLs
  c2bRegisteredAt: text("c2b_registered_at"), // when paybill C2B URLs were registered with Safaricom
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at"),
}, (t) => ({
  orgGatewayIdx: index("idx_payment_gateways_org").on(t.orgId, t.gatewayId),
}));

/**
 * Provider-side payout recipients, cached by destination.
 *
 * Kopo Kopo rejects creating a recipient that already exists for a phone
 * number — with a generic "Pay recipient could not be created" — and offers no
 * endpoint to look one up. So the reference has to be remembered on first
 * creation, or that destination becomes permanently unpayable.
 */
export const payoutRecipients = pgTable("payout_recipients", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  gatewayId: text("gateway_id").notNull(),
  destination: text("destination").notNull(), // normalized phone/till
  providerRef: text("provider_ref").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  lookupIdx: uniqueIndex("idx_payout_recipients_lookup").on(t.orgId, t.gatewayId, t.destination),
}));

export const paymentEvents = pgTable("payment_events", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  gatewayId: text("gateway_id").notNull(),
  providerRef: text("provider_ref").notNull(),
  amountCents: money("amount_cents").notNull(),
  payerPhone: text("payer_phone"),
  payerName: text("payer_name"),
  accountRef: text("account_ref"),
  direction: text("direction").notNull().default("in"), // in (customer payment) | out (payout)
  status: text("status").notNull().default("received"), // pending | received | matched | unmatched | applied | failed | amount_mismatch
  matchedDocumentId: integer("matched_document_id"), // if matched to invoice
  matchedExpenseClaimId: integer("matched_expense_claim_id"), // if matched to a staff expense claim payout
  paymentId: integer("payment_id"), // if applied (points to customer_payments)
  rawJson: text("raw_json"), // JSON payload from provider
  createdAt: text("created_at").notNull(),
}, (t) => ({
  gatewayRefUnique: uniqueIndex("idx_payment_events_gateway_ref").on(t.gatewayId, t.providerRef),
}));

export const receiptTokens = pgTable("receipt_tokens", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  paymentId: integer("payment_id").notNull().references(() => payments.id),
  token: text("token").notNull(),
  revoked: boolean("revoked").notNull().default(false),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  tokenUnique: uniqueIndex("idx_receipt_tokens_token").on(t.token),
  paymentUnique: uniqueIndex("idx_receipt_tokens_payment").on(t.paymentId),
}));

export const smsSettings = pgTable("sms_settings", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  provider: text("provider").notNull().default("advanta"),
  enabled: boolean("enabled").notNull().default(false),
  configJson: text("config_json"), // encrypted: apiKey, partnerId, senderId
  /** What one SMS part costs this org, in cents. Null when not set. */
  pricePerSmsCents: money("price_per_sms_cents"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at"),
}, (t) => ({
  orgUnique: uniqueIndex("idx_sms_settings_org").on(t.orgId),
}));

export const smsLog = pgTable("sms_log", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  paymentId: integer("payment_id"), // set for receipt SMS — dedupe key
  phone: text("phone").notNull(),
  message: text("message").notNull(),
  status: text("status").notNull(), // sent | failed
  providerRef: text("provider_ref"),
  error: text("error"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  paymentUnique: uniqueIndex("idx_sms_log_payment").on(t.paymentId),
}));

/** Bulk SMS to a customer group — turns the existing single-recipient
 *  sendSms() (src/lib/sms/index.ts) and existing customerGroups into a
 *  real marketing tool. Draft-only until sendCampaignAction runs it. */
export const campaigns = pgTable("campaigns", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  /** Set only when audienceType is "group". */
  groupId: integer("group_id"),
  /** all | group | segment | open_quote */
  audienceType: text("audience_type").notNull().default("group"),
  /** The group or segment id (as text) for audienceType group or segment. */
  audienceKey: text("audience_key"),
  /** Promo code merged into {promo_code}, if any. */
  promoCodeId: integer("promo_code_id"),
  /** Price per SMS part snapshotted when the send starts, in cents. */
  pricePerSmsCents: money("price_per_sms_cents"),
  message: text("message").notNull(),
  status: text("status").notNull().default("draft"), // draft | sending | sent | failed
  createdByMemberId: integer("created_by_member_id"),
  createdAt: text("created_at").notNull(),
  sentAt: text("sent_at"),
  recipientCount: integer("recipient_count").notNull().default(0),
  successCount: integer("success_count").notNull().default(0),
  failureCount: integer("failure_count").notNull().default(0),
  /** The marketing campaign this SMS blast is part of (optional). */
  marketingCampaignId: integer("marketing_campaign_id"),
  /** How many contacts in the group were skipped because they opted out. */
  optedOutCount: integer("opted_out_count").notNull().default(0),
}, (t) => ({
  orgIdx: index("idx_campaigns_org").on(t.orgId),
}));

/** A marketing campaign: the umbrella that spend (bills, expenses), leads
 *  (contacts), sales (invoices), promo codes and SMS blasts are tagged with,
 *  so its cost and the revenue it brought come straight from the books.
 *  Distinct from `campaigns`, which are individual bulk-SMS sends. */
export const marketingCampaigns = pgTable("marketing_campaigns", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  /** Main channel, one of LEAD_SOURCES. */
  channel: text("channel"),
  goal: text("goal"),
  startDate: text("start_date"),
  endDate: text("end_date"),
  budgetCents: money("budget_cents").notNull().default(0),
  status: text("status").notNull().default("active"), // planned | active | done
  notes: text("notes"),
  createdByMemberId: integer("created_by_member_id"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgIdx: index("idx_marketing_campaigns_org").on(t.orgId),
}));

/** Promo codes given out through a campaign, creator or partner. Using one
 *  on an invoice credits that sale to the code (and its campaign). */
export const promoCodes = pgTable("promo_codes", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  code: text("code").notNull(), // stored upper-case
  marketingCampaignId: integer("marketing_campaign_id"),
  /** Creator, partner or referrer the code belongs to, if any. */
  partner: text("partner"),
  discountType: text("discount_type"), // percent | fixed | null (tracking only)
  discountValue: doublePrecision("discount_value").notNull().default(0), // percent, or cents
  active: boolean("active").notNull().default(true),
  validFrom: text("valid_from"),
  validTo: text("valid_to"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgCodeUnique: uniqueIndex("idx_promo_codes_org_code").on(t.orgId, t.code),
}));

/** Per-recipient send record — mirrors sms_log's shape so a failed send is
 *  diagnosable per contact instead of only visible as an aggregate count. */
export const campaignRecipients = pgTable("campaign_recipients", {
  id: serial("id").primaryKey(),
  campaignId: integer("campaign_id").notNull().references(() => campaigns.id),
  contactId: integer("contact_id").notNull(),
  /** Contact name at send time, for {first_name} and the results list. */
  contactName: text("contact_name"),
  phone: text("phone").notNull(),
  status: text("status").notNull().default("pending"), // pending | sending | sent | failed | unknown
  sentAt: text("sent_at"),
  error: text("error"),
}, (t) => ({
  campaignIdx: index("idx_campaign_recipients_campaign").on(t.campaignId),
  campaignContactUnique: uniqueIndex("idx_campaign_recipients_unique").on(t.campaignId, t.contactId),
}));

export const portalOtps = pgTable("portal_otps", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  phone: text("phone").notNull(), // normalized 254XXXXXXXXX
  codeHash: text("code_hash").notNull(), // sha256(code + token pepper)
  attempts: integer("attempts").notNull().default(0),
  consumed: boolean("consumed").notNull().default(false),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgPhoneIdx: index("idx_portal_otps_org_phone").on(t.orgId, t.phone),
}));

export const reminderLog = pgTable("reminder_log", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  documentId: integer("document_id").notNull().references(() => documents.id),
  kind: text("kind").notNull(), // overdue_1 | overdue_7 | overdue_14
  sentAt: text("sent_at").notNull(),
}, (t) => ({
  docKindUnique: uniqueIndex("idx_reminder_log_doc_kind").on(t.documentId, t.kind),
}));

export const approvalRequestTokens = pgTable("approval_request_tokens", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  documentId: integer("document_id").notNull().references(() => documents.id),
  token: text("token").notNull(),
  channel: text("channel").notNull().default("sms"),
  recipient: text("recipient"),
  decision: text("decision"), // approved | rejected
  note: text("note"),
  actedAt: text("acted_at"),
  revoked: boolean("revoked").notNull().default(false),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  tokenUnique: uniqueIndex("idx_approval_request_tokens_token").on(t.token),
  orgDocIdx: index("idx_approval_request_tokens_doc").on(t.orgId, t.documentId),
}));

/**
 * A separate table (not approvalRequestTokens — that FKs documentId to
 * `documents`, which expense claims aren't) for expense-claim gateway
 * payouts that exceed an accountant's payout limit. The full payout
 * request (destination/amount/gateway) is captured here at request time
 * so the admin's approve action can execute exactly what was asked for,
 * without trusting anything re-submitted from the click.
 */
export const expenseClaimPayoutApprovals = pgTable("expense_claim_payout_approvals", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  claimId: integer("claim_id").notNull().references(() => expenseClaims.id),
  token: text("token").notNull(),
  requestedByName: text("requested_by_name").notNull(),
  destination: text("destination").notNull(),
  destinationType: text("destination_type").notNull(),
  accountNumber: text("account_number"),
  amountCents: money("amount_cents").notNull(),
  gatewayId: text("gateway_id").notNull(),
  recipient: text("recipient"),
  decision: text("decision"), // approved | rejected
  note: text("note"),
  actedAt: text("acted_at"),
  revoked: boolean("revoked").notNull().default(false),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  tokenUnique: uniqueIndex("idx_expclaim_payout_approvals_token").on(t.token),
  claimIdx: index("idx_expclaim_payout_approvals_claim").on(t.orgId, t.claimId),
}));

export const portalSessions = pgTable("portal_sessions", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  phone: text("phone").notNull(),
  token: text("token").notNull(),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  tokenUnique: uniqueIndex("idx_portal_sessions_token").on(t.token),
}));

export const portalUsers = pgTable("portal_users", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  contactId: integer("contact_id").notNull().references(() => contacts.id),
  email: text("email").notNull(),
  passwordHash: text("password_hash").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgContactIdx: index("idx_portal_users_org_contact").on(t.orgId, t.contactId),
  emailUnique: uniqueIndex("idx_portal_users_email").on(t.orgId, t.email),
}));

export const knowledgeArticles = pgTable("knowledge_articles", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  title: text("title").notNull(),
  content: text("content").notNull(),
  published: boolean("published").notNull().default(false),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgIdx: index("idx_knowledge_articles_org").on(t.orgId),
}));

/** Platform super admins — global, not org-scoped. Env SUPER_ADMIN_EMAILS remains the bootstrap fallback. */
export const superAdmins = pgTable("super_admins", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  addedBy: text("added_by"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  emailUnique: uniqueIndex("idx_super_admins_email").on(t.email),
}));

/** Audit trail of super admin actions (impersonation, plan changes, admin management). */
export const adminAuditLog = pgTable("admin_audit_log", {
  id: serial("id").primaryKey(),
  actorEmail: text("actor_email").notNull(),
  action: text("action").notNull(), // impersonate_start | impersonate_stop | plan_change | paid_until_extend | super_admin_add | super_admin_remove
  targetType: text("target_type"), // org | super_admin
  targetId: text("target_id"),
  detail: text("detail"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  createdIdx: index("idx_admin_audit_created").on(t.createdAt),
}));

/** Per-org business action trail — who did what, when, on which record. Admin-only, org-isolated. */
export const orgAuditLog = pgTable("org_audit_log", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  actorMemberId: integer("actor_member_id"), // null when the actor is the org owner
  actorName: text("actor_name").notNull(),
  actorRole: text("actor_role").notNull(), // owner | admin | accountant | sales | ...
  action: text("action").notNull(), // create | update | delete | issue | void | approve | reject | login-affecting change, etc.
  module: text("module").notNull(), // contacts | invoices | quotes | bills | payments | staff | settings | ...
  recordId: integer("record_id"),
  recordLabel: text("record_label"), // human label snapshotted at write time, e.g. "INV-0042" — survives the record later being renamed/deleted
  detail: text("detail"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgCreatedIdx: index("idx_org_audit_org_created").on(t.orgId, t.createdAt),
  orgModuleIdx: index("idx_org_audit_org_module").on(t.orgId, t.module),
}));

/** AI assistant chat — history scoped to the Nairobi calendar day; old days are kept (not deleted) but not surfaced by default. */
export const aiMessages = pgTable("ai_messages", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  memberId: integer("member_id"), // null when the actor is the org owner
  role: text("role").notNull(), // user | assistant
  content: text("content").notNull(),
  toolCalls: text("tool_calls"), // JSON: [{tool, args, result | pendingAction}], null for plain text turns
  nairobiDate: text("nairobi_date").notNull(), // YYYY-MM-DD in Africa/Nairobi — what "today" filtering keys on
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgMemberDateIdx: index("idx_ai_messages_org_member_date").on(t.orgId, t.memberId, t.nairobiDate),
}));

/** Platform-wide announcements shown as a banner in every tenant's app. */
/**
 * Platform-wide configuration, singleton — always exactly one row (id 1).
 * Previously these lived as hardcoded constants in src/lib/billing.ts
 * (TRIAL_DAYS, PER_STAFF_MONTHLY_FEE_CENTS) or an env var
 * (PLATFORM_ORG_ID) — a super admin can now edit them without a deploy.
 */
export const platformSettings = pgTable("platform_settings", {
  id: integer("id").primaryKey(),
  trialDays: integer("trial_days").notNull().default(30),
  perStaffMonthlyFeeCents: integer("per_staff_monthly_fee_cents").notNull().default(100_000),
  /** Which org auto-invoices every other active client for their maintenance
   *  fee — see src/lib/platform-invoicing.ts. Null = feature off. */
  platformOrgId: integer("platform_org_id"),
  updatedAt: text("updated_at").notNull(),
  updatedByEmail: text("updated_by_email"),
});

export const announcements = pgTable("announcements", {
  id: serial("id").primaryKey(),
  message: text("message").notNull(),
  tone: text("tone").notNull().default("info"), // info | warn
  active: boolean("active").notNull().default(true),
  createdBy: text("created_by"),
  createdAt: text("created_at").notNull(),
});

/** Execution history for scheduled jobs (recurring documents, due-date alerts). */
export const cronRuns = pgTable("cron_runs", {
  id: serial("id").primaryKey(),
  job: text("job").notNull(), // recurring | due-dates
  status: text("status").notNull(), // success | error
  detail: text("detail"),
  durationMs: integer("duration_ms"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  jobCreatedIdx: index("idx_cron_runs_job_created").on(t.job, t.createdAt),
}));

/** Per-org boolean feature overrides — grants a plan-gated feature regardless of plan (beta/pilot tool). */
export const featureFlags = pgTable("feature_flags", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  flag: text("flag").notNull(), // gateways | sms | payouts | portal | recurring | payroll
  createdBy: text("created_by"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgFlagUnique: uniqueIndex("idx_feature_flags_org_flag").on(t.orgId, t.flag),
}));

/** Zeno's own subscription payments, collected via IntaSend STK push. */
export const billingPayments = pgTable("billing_payments", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  // setup_fee | maintenance | module_fee — which kind of platform payment this is.
  kind: text("kind").notNull().default("maintenance"),
  /** module_fee rows only — which module this payment unlocked: "crm" |
   *  "accounting" | "payroll". Null for setup_fee/maintenance rows. */
  moduleKey: text("module_key"),
  plan: text("plan"), // unused since the tiered-plan model was removed; kept for historical rows
  cycle: text("cycle"), // unused since the tiered-plan model was removed; kept for historical rows
  amountCents: money("amount_cents").notNull(),
  /** "mpesa" (STK push, requires phone) or "card" (hosted checkout, requires email). */
  method: text("method").notNull().default("mpesa"),
  phone: text("phone"),
  email: text("email"),
  /** IntaSend invoice_id — used to poll status and match webhooks. */
  invoiceId: text("invoice_id"),
  state: text("state").notNull().default("PENDING"), // PENDING | PROCESSING | COMPLETE | FAILED | applied
  failedReason: text("failed_reason"),
  /** Free-text note — used for manually-recorded payments (setup fee, or
   *  maintenance paid outside the app) to capture how/why, distinct from
   *  failedReason which is specifically about a failed attempt. */
  note: text("note"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at"),
}, (t) => ({
  orgIdx: index("idx_billing_payments_org").on(t.orgId),
  invoiceUnique: uniqueIndex("idx_billing_payments_invoice").on(t.invoiceId),
}));

/** Staff-submitted expense claims for reimbursement — separate from vendor bills/expenses. */
export const expenseClaims = pgTable("expense_claims", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  memberId: integer("member_id"), // submitter — null if the owner themselves submitted
  submittedByName: text("submitted_by_name").notNull(),
  date: text("date").notNull(),
  categoryAccountId: integer("category_account_id").notNull(), // expense account to debit
  description: text("description").notNull(),
  amountCents: money("amount_cents").notNull(),
  receiptUrl: text("receipt_url"),
  /** Where the claimant wants to be reimbursed (M-Pesa number, most often)
   *  — collected at submission time so whoever pays it out via gateway
   *  isn't left guessing/asking separately; pre-fills but doesn't lock the
   *  destination field on the payout form. */
  payoutPhone: text("payout_phone"),
  status: text("status").notNull().default("pending"), // pending | approved | rejected | paid
  reviewedByName: text("reviewed_by_name"),
  reviewNote: text("review_note"),
  journalEntryId: integer("journal_entry_id"), // set on approval (DR expense · CR payable)
  paidJournalEntryId: integer("paid_journal_entry_id"), // set on payout (DR payable · CR bank)
  bankAccountId: integer("bank_account_id"), // set once paid
  createdAt: text("created_at").notNull(),
  reviewedAt: text("reviewed_at"),
  paidAt: text("paid_at"),
}, (t) => ({
  orgStatusIdx: index("idx_expense_claims_org_status").on(t.orgId, t.status),
}));

/** Staff leave requests (annual, sick, unpaid, etc). */
export const leaveRequests = pgTable("leave_requests", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  memberId: integer("member_id"), // requester — null if the owner themselves requested
  requestedByName: text("requested_by_name").notNull(),
  leaveType: text("leave_type").notNull(), // annual | sick | unpaid | maternity | paternity | compassionate | other
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("pending"), // pending | approved | rejected
  reviewedByName: text("reviewed_by_name"),
  adminNote: text("admin_note"),
  createdAt: text("created_at").notNull(),
  reviewedAt: text("reviewed_at"),
}, (t) => ({
  orgStatusIdx: index("idx_leave_requests_org_status").on(t.orgId, t.status),
}));

/** Staff clock in/out shifts. */
export const timeShifts = pgTable("time_shifts", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  memberId: integer("member_id"), // null = the org owner clocked in
  personName: text("person_name").notNull(),
  clockInAt: text("clock_in_at").notNull(), // ISO timestamp
  clockOutAt: text("clock_out_at"), // ISO timestamp, null while active
  durationSeconds: integer("duration_seconds"), // set on clock-out
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgOpenIdx: index("idx_time_shifts_org_open").on(t.orgId, t.clockOutAt),
  orgMemberIdx: index("idx_time_shifts_org_member").on(t.orgId, t.memberId),
}));

/** Reporting dimension: department / project / location tag on journal lines. */
export const costCenters = pgTable("cost_centers", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  code: text("code"),
  active: boolean("active").notNull().default(true),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgIdx: index("idx_cost_centers_org").on(t.orgId),
}));

/** Batch vendor payment run — select open bills, pay them together from one bank account. */
export const paymentRuns = pgTable("payment_runs", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  date: text("date").notNull(),
  bankAccountId: integer("bank_account_id").notNull(),
  method: text("method").notNull().default("bank"), // mpesa | bank | cash | card | cheque
  status: text("status").notNull().default("draft"), // draft | posting | posted
  totalCents: money("total_cents").notNull().default(0),
  createdAt: text("created_at").notNull(),
  postedAt: text("posted_at"),
}, (t) => ({
  orgIdx: index("idx_payment_runs_org").on(t.orgId),
}));

export const paymentRunItems = pgTable("payment_run_items", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  runId: integer("run_id").notNull().references(() => paymentRuns.id),
  billId: integer("bill_id").notNull(),
  amountCents: money("amount_cents").notNull(),
  paymentId: integer("payment_id"), // set once posted (points at the `payments` row created)
  status: text("status").notNull().default("pending"), // pending | paid | failed
  failReason: text("fail_reason"),
}, (t) => ({
  orgRunIdx: index("idx_payment_run_items_run").on(t.orgId, t.runId),
}));

/** A named budget for a fiscal year — one set of monthly targets per account. */
export const budgets = pgTable("budgets", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  fiscalYear: text("fiscal_year").notNull(), // e.g. "2026"
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgIdx: index("idx_budgets_org").on(t.orgId),
}));

export const budgetLines = pgTable("budget_lines", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  budgetId: integer("budget_id").notNull().references(() => budgets.id),
  accountId: integer("account_id").notNull(),
  month: text("month").notNull(), // "2026-01"
  amountCents: money("amount_cents").notNull().default(0),
}, (t) => ({
  orgBudgetIdx: index("idx_budget_lines_budget").on(t.orgId, t.budgetId),
  budgetAccountMonthUnique: uniqueIndex("idx_budget_lines_unique").on(t.budgetId, t.accountId, t.month),
}));

/** One row per (org, named integrity check) — the ledger-integrity cron
 *  upserts these every run so the super admin sees drift across every org's
 *  books without having to manually audit each one, the way the expense-
 *  claim account bug and its own broken reconciliation tool both had to be
 *  found by hand this session. resolvedAt is cleared whenever the check
 *  fails again and set the moment a run no longer reproduces it — so the
 *  admin screen only ever shows what's currently wrong, not history noise. */
export const ledgerIntegrityFindings = pgTable("ledger_integrity_findings", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  checkKey: text("check_key").notNull(),
  severity: text("severity").notNull().default("error"), // error | warning
  message: text("message").notNull(),
  detail: text("detail"),
  firstSeenAt: text("first_seen_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
  resolvedAt: text("resolved_at"),
}, (t) => ({
  orgCheckUnique: uniqueIndex("idx_ledger_integrity_org_check").on(t.orgId, t.checkKey),
  unresolvedIdx: index("idx_ledger_integrity_unresolved").on(t.resolvedAt),
}));

/** Freeform internal notes a super admin leaves against an org — "spoke to
 *  owner, paying Friday" — append-only, same shape as the contacts/deals
 *  `activities` pattern but platform-side. */
export const orgAdminNotes = pgTable("org_admin_notes", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  authorEmail: text("author_email").notNull(),
  content: text("content").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgIdx: index("idx_org_admin_notes_org").on(t.orgId),
}));

/** Discrete churn events — logged once per org per kind (unique index makes
 *  re-detection a no-op, not a duplicate), so a trend chart reads real
 *  history instead of a fabricated snapshot. */
export const adminChurnEvents = pgTable("admin_churn_events", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  kind: text("kind").notNull(), // suspended | trial_lapsed
  occurredAt: text("occurred_at").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgKindUnique: uniqueIndex("idx_admin_churn_events_org_kind").on(t.orgId, t.kind),
}));

/** Aggregate-only memory for the public marketing-site AI assistant
 *  (src/lib/ai/marketing-chat-memory.ts). Deliberately has NO orgId, no
 *  visitor/session id, no IP, and no raw message text — just a coarse
 *  topic tag and a timestamp, so the assistant can notice "visitors often
 *  ask about X" over time without ever building a profile of anyone. Not
 *  referenced by, or a foreign key to, any tenant table. */
export const marketingChatTopics = pgTable("marketing_chat_topics", {
  id: serial("id").primaryKey(),
  topic: text("topic").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  topicIdx: index("idx_marketing_chat_topics_topic").on(t.topic),
  createdIdx: index("idx_marketing_chat_topics_created").on(t.createdAt),
}));

/** A prospective customer's one-time-purchase request from the public
 *  pricing section — collected before any account exists, so it has no
 *  orgId. An admin follows up for payment, then manually activates the
 *  org the normal way once paid. */
export const purchaseRequests = pgTable("purchase_requests", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  email: text("email").notNull(),
  packageKey: text("package_key").notNull(), // crm | crm_accounting | crm_accounting_payroll | crm_payroll
  packageLabel: text("package_label").notNull(),
  amountCents: money("amount_cents").notNull(),
  status: text("status").notNull().default("pending"), // pending | contacted | activated
  createdAt: text("created_at").notNull(),
}, (t) => ({
  statusIdx: index("idx_purchase_requests_status").on(t.status),
  createdIdx: index("idx_purchase_requests_created").on(t.createdAt),
}));

/** Year in Books: cached yearly recaps. One row per org recap and per person.
 *  kind "org" uses subject "org"; kind "personal" uses the member id, or
 *  "owner" for the org owner (who has no member row). The recap is JSON. */
export const yearReviews = pgTable("year_reviews", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  kind: text("kind").notNull(), // org | personal
  subject: text("subject").notNull(),
  year: integer("year").notNull(),
  recap: text("recap").notNull(),
  computedAt: text("computed_at").notNull(),
}, (t) => ({
  orgKindSubjectYearUnique: uniqueIndex("idx_year_reviews_unique").on(t.orgId, t.kind, t.subject, t.year),
}));

// ── Marketing Phase 2: social workspace ─────────────────────────────────────

/** A brand profile on a social platform (one row per handle). */
export const socialAccounts = pgTable("social_accounts", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  platform: text("platform").notNull(), // SOCIAL_PLATFORMS key
  handle: text("handle").notNull(),
  url: text("url"),
  ownerMemberId: integer("owner_member_id"),
  goal: text("goal"),
  archived: boolean("archived").notNull().default(false),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgIdx: index("idx_social_accounts_org").on(t.orgId),
}));

/** Follower count for an account on a date (one per day). */
export const socialFollowerCounts = pgTable("social_follower_counts", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  accountId: integer("account_id").notNull(),
  date: text("date").notNull(),
  followers: integer("followers").notNull(),
}, (t) => ({
  accountDateUnique: uniqueIndex("idx_social_follower_counts_unique").on(t.accountId, t.date),
}));

/** The org's content themes, so the calendar can show the monthly mix. */
export const contentPillars = pgTable("content_pillars", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  color: text("color").notNull().default("#6366f1"),
  description: text("description"),
  archived: boolean("archived").notNull().default(false),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgIdx: index("idx_content_pillars_org").on(t.orgId),
}));

/** One planned or published post on one social account, with its results. */
export const socialPosts = pgTable("social_posts", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  accountId: integer("account_id"),
  title: text("title").notNull(),
  format: text("format"), // POST_FORMATS key
  pillarId: integer("pillar_id"),
  caption: text("caption"),
  link: text("link"),
  assetIds: text("asset_ids"), // JSON array of marketing_assets ids
  marketingCampaignId: integer("marketing_campaign_id"),
  status: text("status").notNull().default("idea"), // idea | drafting | in_review | approved | scheduled | posted
  assigneeMemberId: integer("assignee_member_id"),
  /** Planned publish date (and optional HH:MM). */
  planDate: text("plan_date"),
  planTime: text("plan_time"),
  /** When it actually went out: ISO date-time (local, no zone). */
  postedAt: text("posted_at"),
  postUrl: text("post_url"),
  paid: boolean("paid").notNull().default(false),
  reviewNote: text("review_note"),
  approvedByMemberId: integer("approved_by_member_id"),
  approvedAt: text("approved_at"),
  createdByMemberId: integer("created_by_member_id"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  // Results, typed in or imported from a platform export.
  reach: integer("reach"),
  impressions: integer("impressions"),
  views: integer("views"),
  likes: integer("likes"),
  comments: integer("comments"),
  shares: integer("shares"),
  saves: integer("saves"),
  profileVisits: integer("profile_visits"),
  linkClicks: integer("link_clicks"),
  messages: integer("messages"),
  leads: integer("leads"),
  metricsUpdatedAt: text("metrics_updated_at"),
}, (t) => ({
  orgDateIdx: index("idx_social_posts_org_date").on(t.orgId, t.planDate),
}));

/** Brand assets: uploaded files, or saved text (captions, hashtag sets, colours). */
export const marketingAssets = pgTable("marketing_assets", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  kind: text("kind").notNull(), // ASSET_KINDS key
  name: text("name").notNull(),
  url: text("url"),
  storagePath: text("storage_path"),
  textValue: text("text_value"),
  mime: text("mime"),
  bytes: integer("bytes"),
  createdByMemberId: integer("created_by_member_id"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgIdx: index("idx_marketing_assets_org").on(t.orgId),
}));

// ── Marketing Phase 2: lead capture ─────────────────────────────────────────

/** Short link (/l/<code>) that counts clicks and carries source and campaign. */
export const trackedLinks = pgTable("tracked_links", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  code: text("code").notNull(),
  label: text("label").notNull(),
  destination: text("destination").notNull(),
  source: text("source"), // LEAD_SOURCES
  medium: text("medium"), // LINK_MEDIUMS key
  marketingCampaignId: integer("marketing_campaign_id"),
  socialPostId: integer("social_post_id"),
  active: boolean("active").notNull().default(true),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  codeUnique: uniqueIndex("idx_tracked_links_code").on(t.code),
  orgIdx: index("idx_tracked_links_org").on(t.orgId),
}));

export const trackedLinkClicks = pgTable("tracked_link_clicks", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  linkId: integer("link_id").notNull(),
  at: text("at").notNull(),
  device: text("device"), // mobile | desktop
  referrer: text("referrer"), // host only
}, (t) => ({
  orgLinkIdx: index("idx_tracked_link_clicks_org").on(t.orgId, t.linkId),
}));

/** Public sign-up form at /p/<slug>/f/<form slug>. */
export const leadForms = pgTable("lead_forms", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  slug: text("slug").notNull(),
  title: text("title").notNull(),
  intro: text("intro"),
  askEmail: boolean("ask_email").notNull().default(true),
  requireEmail: boolean("require_email").notNull().default(false),
  askCompany: boolean("ask_company").notNull().default(false),
  askMessage: boolean("ask_message").notNull().default(true),
  askSource: boolean("ask_source").notNull().default(true),
  consentText: text("consent_text"),
  thankYou: text("thank_you"),
  marketingCampaignId: integer("marketing_campaign_id"),
  assignMemberId: integer("assign_member_id"),
  active: boolean("active").notNull().default(true),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgSlugUnique: uniqueIndex("idx_lead_forms_org_slug").on(t.orgId, t.slug),
}));

export const leadFormSubmissions = pgTable("lead_form_submissions", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  formId: integer("form_id").notNull(),
  contactId: integer("contact_id").notNull(),
  linkId: integer("link_id"),
  newContact: boolean("new_contact").notNull(),
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  utmCampaign: text("utm_campaign"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgFormIdx: index("idx_lead_form_submissions_org").on(t.orgId, t.formId),
}));

/** Buttons on the link-in-bio page; each points at a tracked link. */
export const bioLinks = pgTable("bio_links", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  trackedLinkId: integer("tracked_link_id").notNull(),
  label: text("label").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
}, (t) => ({
  orgIdx: index("idx_bio_links_org").on(t.orgId),
}));

// ── Marketing Phase 2: email and follow-up sequences ────────────────────────

export const emailCampaigns = pgTable("email_campaigns", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  subject: text("subject").notNull(),
  /** Second subject line for an A/B test; recipients are split in half. */
  subjectB: text("subject_b"),
  body: text("body").notNull(),
  audienceType: text("audience_type").notNull(), // all | group | segment
  audienceKey: text("audience_key"),
  marketingCampaignId: integer("marketing_campaign_id"),
  promoCodeId: integer("promo_code_id"),
  status: text("status").notNull().default("draft"), // draft | sending | sent
  recipients: integer("recipients").notNull().default(0),
  sentCount: integer("sent_count").notNull().default(0),
  failedCount: integer("failed_count").notNull().default(0),
  sentAt: text("sent_at"),
  createdByMemberId: integer("created_by_member_id"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgIdx: index("idx_email_campaigns_org").on(t.orgId),
}));

/** Automatic follow-ups: a trigger enrols contacts, then steps go out by day. */
export const marketingSequences = pgTable("marketing_sequences", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  name: text("name").notNull(),
  trigger: text("trigger").notNull(), // SEQUENCE_TRIGGERS key
  active: boolean("active").notNull().default(false),
  activatedAt: text("activated_at"),
  marketingCampaignId: integer("marketing_campaign_id"),
  /** Fills {promo_code} in this sequence's messages. */
  promoCodeId: integer("promo_code_id"),
  createdAt: text("created_at").notNull(),
}, (t) => ({
  orgIdx: index("idx_marketing_sequences_org").on(t.orgId),
}));

export const sequenceSteps = pgTable("sequence_steps", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  sequenceId: integer("sequence_id").notNull(),
  stepOrder: integer("step_order").notNull(),
  delayDays: integer("delay_days").notNull().default(0),
  channel: text("channel").notNull(), // email | sms
  subject: text("subject"),
  body: text("body").notNull(),
}, (t) => ({
  seqIdx: index("idx_sequence_steps_seq").on(t.sequenceId),
}));

export const sequenceEnrollments = pgTable("sequence_enrollments", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  sequenceId: integer("sequence_id").notNull(),
  contactId: integer("contact_id").notNull(),
  enrolledAt: text("enrolled_at").notNull(),
  nextStep: integer("next_step").notNull().default(0), // index into the ordered steps
  nextDue: text("next_due"), // date
  status: text("status").notNull().default("active"), // active | done | stopped
  /** The quote this enrolment follows up ("A quote is sent" trigger); null otherwise. */
  quoteId: integer("quote_id"),
}, (t) => ({
  /** One enrolment per contact per sequence, or per quote for quote-sent sequences. */
  seqContactQuoteUnique: uniqueIndex("idx_sequence_enrollments_unique_v2").on(
    t.sequenceId,
    t.contactId,
    sql`coalesce(${t.quoteId}, 0)`,
  ),
  orgDueIdx: index("idx_sequence_enrollments_due").on(t.orgId, t.status, t.nextDue),
}));

/** Every marketing email or SMS sent to one contact (campaigns and sequences). */
export const marketingSends = pgTable("marketing_sends", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => org.id),
  channel: text("channel").notNull(), // email | sms
  emailCampaignId: integer("email_campaign_id"),
  smsCampaignId: integer("sms_campaign_id"),
  sequenceStepId: integer("sequence_step_id"),
  quoteId: integer("quote_id"), // a quote follow-up send
  contactId: integer("contact_id").notNull(),
  toAddress: text("to_address").notNull(),
  variant: text("variant"), // A | B
  status: text("status").notNull(), // sent | failed
  providerId: text("provider_id"),
  error: text("error"),
  sentAt: text("sent_at").notNull(),
}, (t) => ({
  orgCampaignIdx: index("idx_marketing_sends_campaign").on(t.orgId, t.emailCampaignId),
  orgSmsCampaignIdx: index("idx_marketing_sends_sms_campaign").on(t.orgId, t.smsCampaignId),
  orgContactIdx: index("idx_marketing_sends_contact").on(t.orgId, t.contactId),
}));
