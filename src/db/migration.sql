-- Zeno — Postgres schema (Supabase)
-- Money columns are BIGINT integer cents. Idempotent.

CREATE TABLE IF NOT EXISTS org (
  id SERIAL PRIMARY KEY,
  user_id TEXT UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  kra_pin TEXT,
  vat_registered BOOLEAN NOT NULL DEFAULT TRUE,
  address TEXT, phone TEXT, email TEXT,
  logo_url TEXT,
  invoice_prefix TEXT NOT NULL DEFAULT 'INV-',
  next_invoice_no INTEGER NOT NULL DEFAULT 1,
  next_quote_no INTEGER NOT NULL DEFAULT 1,
  invoice_template TEXT NOT NULL DEFAULT 'default',
  quote_template TEXT NOT NULL DEFAULT 'default',
  next_credit_note_no INTEGER NOT NULL DEFAULT 1,
  next_po_no INTEGER NOT NULL DEFAULT 1,
  next_payment_no INTEGER NOT NULL DEFAULT 1,
  cu_serial TEXT
);
-- Add auth columns to existing installs (idempotent)
ALTER TABLE org ADD COLUMN IF NOT EXISTS user_id TEXT UNIQUE;
ALTER TABLE org ADD COLUMN IF NOT EXISTS logo_url TEXT;
ALTER TABLE org ADD COLUMN IF NOT EXISTS brand_color TEXT NOT NULL DEFAULT '#0f766e';
ALTER TABLE org ALTER COLUMN name SET DEFAULT '';


CREATE TABLE IF NOT EXISTS accounts (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  subtype TEXT NOT NULL DEFAULT 'other',
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  archived BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS contacts (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  display_name TEXT NOT NULL,
  company_name TEXT, email TEXT, phone TEXT, kra_pin TEXT,
  address TEXT, city TEXT, notes TEXT,
  is_withholding_agent BOOLEAN NOT NULL DEFAULT FALSE,
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activities (
  id SERIAL PRIMARY KEY,
  contact_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  content TEXT NOT NULL,
  date TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS deals (
  id SERIAL PRIMARY KEY,
  contact_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  amount_cents BIGINT NOT NULL DEFAULT 0,
  stage TEXT NOT NULL DEFAULT 'lead',
  expected_close TEXT, notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS items (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  item_group_id INTEGER,
  name TEXT NOT NULL,
  sku TEXT, unit TEXT NOT NULL DEFAULT 'unit', description TEXT,
  sale_price_cents BIGINT NOT NULL DEFAULT 0,
  purchase_cost_cents BIGINT NOT NULL DEFAULT 0,
  tax_class TEXT NOT NULL DEFAULT 'B16',
  sales_account_id INTEGER, purchase_account_id INTEGER,
  track_inventory BOOLEAN NOT NULL DEFAULT FALSE,
  reorder_level DOUBLE PRECISION NOT NULL DEFAULT 0,
  archived BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS stock_lots (
  id SERIAL PRIMARY KEY,
  item_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  qty DOUBLE PRECISION NOT NULL,
  remaining_qty DOUBLE PRECISION NOT NULL,
  unit_cost_cents BIGINT NOT NULL,
  source_type TEXT NOT NULL,
  source_id INTEGER
);

CREATE TABLE IF NOT EXISTS documents (
  id SERIAL PRIMARY KEY,
  type TEXT NOT NULL,
  number TEXT NOT NULL,
  contact_id INTEGER,
  date TEXT NOT NULL,
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  is_template BOOLEAN NOT NULL DEFAULT FALSE,
  tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  subtotal_cents BIGINT NOT NULL DEFAULT 0,
  tax_cents BIGINT NOT NULL DEFAULT 0,
  total_cents BIGINT NOT NULL DEFAULT 0,
  paid_cents BIGINT NOT NULL DEFAULT 0,
  source_doc_id INTEGER,
  journal_entry_id INTEGER,
  cu_invoice_number TEXT, cu_serial TEXT, qr_url TEXT,
  paid_from_bank_account_id INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS document_lines (
  id SERIAL PRIMARY KEY,
  document_id INTEGER NOT NULL,
  item_id INTEGER,
  description TEXT NOT NULL,
  qty DOUBLE PRECISION NOT NULL DEFAULT 1,
  unit_price_cents BIGINT NOT NULL DEFAULT 0,
  discount_pct DOUBLE PRECISION NOT NULL DEFAULT 0,
  tax_class TEXT NOT NULL DEFAULT 'B16',
  tax_rate_bp INTEGER NOT NULL DEFAULT 1600,
  net_cents BIGINT NOT NULL DEFAULT 0,
  tax_cents BIGINT NOT NULL DEFAULT 0,
  gross_cents BIGINT NOT NULL DEFAULT 0,
  account_id INTEGER,
  cogs_cents BIGINT NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  number TEXT NOT NULL,
  direction TEXT NOT NULL,
  contact_id INTEGER,
  document_id INTEGER,
  date TEXT NOT NULL,
  amount_cents BIGINT NOT NULL,
  wht_cents BIGINT NOT NULL DEFAULT 0,
  method TEXT NOT NULL DEFAULT 'mpesa',
  bank_account_id INTEGER,
  reference TEXT,
  journal_entry_id INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bank_accounts (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  account_id INTEGER NOT NULL,
  opening_balance_cents BIGINT NOT NULL DEFAULT 0,
  opening_balance_date TEXT,
  opening_balance_entry_id INTEGER,
  archived BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS bank_transactions (
  id SERIAL PRIMARY KEY,
  bank_account_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  description TEXT NOT NULL,
  amount_cents BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'uncategorized',
  category_account_id INTEGER,
  journal_entry_id INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id SERIAL PRIMARY KEY,
  date TEXT NOT NULL,
  memo TEXT,
  source_type TEXT NOT NULL,
  source_id INTEGER,
  reversal_of_id INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS journal_lines (
  id SERIAL PRIMARY KEY,
  entry_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  debit_cents BIGINT NOT NULL DEFAULT 0,
  credit_cents BIGINT NOT NULL DEFAULT 0,
  contact_id INTEGER,
  memo TEXT
);

CREATE INDEX IF NOT EXISTS idx_doclines_doc ON document_lines(document_id);
CREATE INDEX IF NOT EXISTS idx_jlines_entry ON journal_lines(entry_id);
CREATE INDEX IF NOT EXISTS idx_jlines_account ON journal_lines(account_id);
CREATE INDEX IF NOT EXISTS idx_docs_type ON documents(type, status);
CREATE INDEX IF NOT EXISTS idx_lots_item ON stock_lots(item_id, date);

-- Multi-tenancy additions
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS org_id INTEGER;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS org_id INTEGER;
ALTER TABLE deals ADD COLUMN IF NOT EXISTS org_id INTEGER;
ALTER TABLE items ADD COLUMN IF NOT EXISTS org_id INTEGER;
ALTER TABLE items ADD COLUMN IF NOT EXISTS item_group_id INTEGER;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS org_id INTEGER;
ALTER TABLE document_lines ADD COLUMN IF NOT EXISTS org_id INTEGER;
ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS org_id INTEGER;
ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS opening_balance_cents BIGINT NOT NULL DEFAULT 0;
ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS opening_balance_date TEXT;
ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS opening_balance_entry_id INTEGER;
ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS org_id INTEGER;
ALTER TABLE journal_entries ADD COLUMN IF NOT EXISTS org_id INTEGER;
ALTER TABLE journal_lines ADD COLUMN IF NOT EXISTS org_id INTEGER;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS org_id INTEGER;
ALTER TABLE activities ADD COLUMN IF NOT EXISTS org_id INTEGER;

ALTER TABLE stock_lots ADD COLUMN IF NOT EXISTS org_id INTEGER NOT NULL DEFAULT 1 REFERENCES org(id);

CREATE TABLE IF NOT EXISTS members (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  user_id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'staff',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS role_permissions (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  role TEXT NOT NULL,
  perm_key TEXT NOT NULL,
  allowed BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE(org_id, role, perm_key)
);
CREATE TABLE IF NOT EXISTS todos (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  title TEXT NOT NULL,
  done BOOLEAN NOT NULL DEFAULT FALSE,
  due_date TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#0f766e',
  created_at TEXT NOT NULL
);

ALTER TABLE org ADD COLUMN IF NOT EXISTS custom_document_column_name TEXT;
ALTER TABLE org ADD COLUMN IF NOT EXISTS document_footer_text TEXT;

CREATE TABLE IF NOT EXISTS document_assignments (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  doc_id INTEGER NOT NULL REFERENCES documents(id),
  member_id INTEGER NOT NULL REFERENCES members(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  member_id INTEGER NOT NULL REFERENCES members(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL
);

ALTER TABLE document_lines ADD COLUMN IF NOT EXISTS custom_column_value TEXT;
ALTER TABLE document_assignments ADD COLUMN IF NOT EXISTS assigned_by_id INTEGER;
ALTER TABLE notifications ALTER COLUMN member_id DROP NOT NULL;

ALTER TABLE documents ADD COLUMN IF NOT EXISTS approval_note TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS created_by_name TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS created_by_role TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS credited_cents BIGINT NOT NULL DEFAULT 0;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS customer_contact_id INTEGER;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS related_invoice_id INTEGER;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS is_billable BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE document_lines ADD COLUMN IF NOT EXISTS cost_center_id INTEGER;
ALTER TABLE document_lines ADD COLUMN IF NOT EXISTS warehouse_id INTEGER;
ALTER TABLE document_lines ADD COLUMN IF NOT EXISTS billed_qty DOUBLE PRECISION NOT NULL DEFAULT 0;

ALTER TABLE org ADD COLUMN IF NOT EXISTS data_segregation BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE org ADD COLUMN IF NOT EXISTS item_groups_enabled BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS item_groups (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_item_groups_org_name ON item_groups(org_id, name);
CREATE INDEX IF NOT EXISTS idx_items_group ON items(org_id, item_group_id);

ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS external_ref TEXT;

CREATE TABLE IF NOT EXISTS categorization_rules (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  keyword TEXT NOT NULL,
  direction TEXT NOT NULL DEFAULT 'out',
  category_account_id INTEGER NOT NULL,
  hits INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_catrules_org ON categorization_rules(org_id, direction);

ALTER TABLE documents ADD COLUMN IF NOT EXISTS is_template BOOLEAN NOT NULL DEFAULT false;

-- PERFORMANCE INDEXES (ADDED FOR OPTIMIZATION)
CREATE INDEX IF NOT EXISTS idx_accounts_org ON accounts(org_id);
CREATE INDEX IF NOT EXISTS idx_contacts_org ON contacts(org_id, kind);
CREATE INDEX IF NOT EXISTS idx_items_org ON items(org_id);
CREATE INDEX IF NOT EXISTS idx_documents_org ON documents(org_id, type, status);
CREATE INDEX IF NOT EXISTS idx_documents_contact ON documents(contact_id);
CREATE INDEX IF NOT EXISTS idx_document_lines_org ON document_lines(org_id, document_id);
CREATE INDEX IF NOT EXISTS idx_document_assignments_org ON document_assignments(org_id, doc_id);
CREATE INDEX IF NOT EXISTS idx_bank_accounts_org ON bank_accounts(org_id);
CREATE INDEX IF NOT EXISTS idx_bank_txns_org ON bank_transactions(org_id, category_account_id);
CREATE INDEX IF NOT EXISTS idx_journal_entries_org ON journal_entries(org_id);
CREATE INDEX IF NOT EXISTS idx_journal_lines_org ON journal_lines(org_id, entry_id, account_id);
CREATE INDEX IF NOT EXISTS idx_payments_org ON payments(org_id, document_id);
CREATE INDEX IF NOT EXISTS idx_activities_org ON activities(org_id, contact_id);
CREATE INDEX IF NOT EXISTS idx_stock_lots_org ON stock_lots(org_id, item_id);
CREATE INDEX IF NOT EXISTS idx_members_org ON members(org_id);

-- Phase A: reconciliation, recurring, books lock
ALTER TABLE org ADD COLUMN IF NOT EXISTS lock_date TEXT;
ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS reconciliation_id INTEGER;

CREATE TABLE IF NOT EXISTS bank_reconciliations (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  bank_account_id INTEGER NOT NULL,
  statement_date TEXT NOT NULL,
  statement_balance_cents BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_progress',
  completed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bank_recs_org ON bank_reconciliations(org_id, bank_account_id);

CREATE TABLE IF NOT EXISTS recurring_templates (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  name TEXT NOT NULL,
  doc_type TEXT NOT NULL,
  contact_id INTEGER,
  paid_from_bank_account_id INTEGER,
  frequency TEXT NOT NULL DEFAULT 'monthly',
  next_run_date TEXT NOT NULL,
  due_in_days INTEGER NOT NULL DEFAULT 30,
  tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE,
  auto_issue BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  lines_json TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  last_run_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recurring_org ON recurring_templates(org_id, active, next_run_date);

CREATE TABLE IF NOT EXISTS fixed_assets (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  name TEXT NOT NULL,
  asset_account_id INTEGER NOT NULL,
  depreciation_account_id INTEGER NOT NULL,
  expense_account_id INTEGER NOT NULL,
  purchase_date TEXT NOT NULL,
  purchase_cost_cents BIGINT NOT NULL,
  salvage_value_cents BIGINT NOT NULL DEFAULT 0,
  useful_life_months INTEGER NOT NULL,
  depreciation_method TEXT NOT NULL DEFAULT 'straight_line',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS employees (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  name TEXT NOT NULL,
  kra_pin TEXT,
  nssf_number TEXT,
  shif_number TEXT,
  basic_salary_cents BIGINT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payroll_runs (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  month TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  journal_entry_id INTEGER,
  created_at TEXT NOT NULL
);

DROP TABLE IF EXISTS payslips;

CREATE TABLE IF NOT EXISTS statutory_rules (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  type TEXT NOT NULL,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  calculation_type TEXT NOT NULL,
  parameters_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payroll_run_line_items (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  payroll_run_id INTEGER NOT NULL REFERENCES payroll_runs(id),
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  type TEXT NOT NULL,
  sub_type TEXT,
  amount_cents BIGINT NOT NULL,
  is_deduction BOOLEAN NOT NULL DEFAULT FALSE,
  statutory_rule_id INTEGER REFERENCES statutory_rules(id)
);

CREATE TABLE IF NOT EXISTS payroll_adjustments (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  correcting_run_id INTEGER REFERENCES payroll_runs(id),
  original_run_id INTEGER REFERENCES payroll_runs(id),
  amount_cents BIGINT NOT NULL,
  is_taxable BOOLEAN NOT NULL DEFAULT TRUE,
  is_deduction BOOLEAN NOT NULL DEFAULT FALSE,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS loan_ledger (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  principal_cents BIGINT NOT NULL,
  balance_cents BIGINT NOT NULL,
  installment_cents BIGINT NOT NULL,
  type TEXT NOT NULL DEFAULT 'amortizing',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS loan_installments (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  loan_id INTEGER NOT NULL REFERENCES loan_ledger(id),
  payroll_run_id INTEGER NOT NULL REFERENCES payroll_runs(id),
  amount_cents BIGINT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS leave_records (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  month TEXT NOT NULL,
  unpaid_days_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

ALTER TABLE recurring_templates ADD COLUMN IF NOT EXISTS due_in_days INTEGER NOT NULL DEFAULT 30;
ALTER TABLE recurring_templates ADD COLUMN IF NOT EXISTS paid_from_bank_account_id INTEGER;
ALTER TABLE recurring_templates ADD COLUMN IF NOT EXISTS notes TEXT;

CREATE TABLE IF NOT EXISTS custom_roles (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(org_id, name)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_custom_roles_org_name ON custom_roles(org_id, name);

CREATE TABLE IF NOT EXISTS payment_gateways (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  gateway_id TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  environment TEXT NOT NULL DEFAULT 'sandbox',
  config_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_payment_gateways_org ON payment_gateways(org_id, gateway_id);

CREATE TABLE IF NOT EXISTS payment_events (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  gateway_id TEXT NOT NULL,
  provider_ref TEXT NOT NULL,
  amount_cents BIGINT NOT NULL,
  payer_phone TEXT,
  payer_name TEXT,
  account_ref TEXT,
  status TEXT NOT NULL DEFAULT 'received',
  matched_document_id INTEGER,
  raw_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payment_events_org_ref ON payment_events(org_id, provider_ref);
ALTER TABLE payment_gateways ADD COLUMN IF NOT EXISTS webhook_secret TEXT;
ALTER TABLE payment_gateways ADD COLUMN IF NOT EXISTS c2b_registered_at TEXT;
ALTER TABLE payment_events ADD COLUMN IF NOT EXISTS payment_id INTEGER;
ALTER TABLE payment_events ADD COLUMN IF NOT EXISTS direction TEXT NOT NULL DEFAULT 'in';
CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_events_gateway_ref ON payment_events(gateway_id, provider_ref);

CREATE TABLE IF NOT EXISTS receipt_tokens (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  payment_id INTEGER NOT NULL REFERENCES payments(id),
  token TEXT NOT NULL,
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_receipt_tokens_token ON receipt_tokens(token);
CREATE UNIQUE INDEX IF NOT EXISTS idx_receipt_tokens_payment ON receipt_tokens(payment_id);

CREATE TABLE IF NOT EXISTS sms_settings (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  provider TEXT NOT NULL DEFAULT 'advanta',
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  config_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sms_settings_org ON sms_settings(org_id);

CREATE TABLE IF NOT EXISTS sms_log (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  payment_id INTEGER,
  phone TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL,
  provider_ref TEXT,
  error TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sms_log_payment ON sms_log(payment_id);

ALTER TABLE org ADD COLUMN IF NOT EXISTS portal_slug TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_org_portal_slug ON org(portal_slug);

CREATE TABLE IF NOT EXISTS portal_otps (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  phone TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_portal_otps_org_phone ON portal_otps(org_id, phone);

CREATE TABLE IF NOT EXISTS reminder_log (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  document_id INTEGER NOT NULL REFERENCES documents(id),
  kind TEXT NOT NULL,
  sent_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_reminder_log_doc_kind ON reminder_log(document_id, kind);

ALTER TABLE org ADD COLUMN IF NOT EXISTS accountant_approval_limit_cents BIGINT;
ALTER TABLE org ADD COLUMN IF NOT EXISTS approval_request_phone TEXT;

CREATE TABLE IF NOT EXISTS approval_request_tokens (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  document_id INTEGER NOT NULL REFERENCES documents(id),
  token TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'sms',
  recipient TEXT,
  decision TEXT,
  note TEXT,
  acted_at TEXT,
  revoked BOOLEAN NOT NULL DEFAULT false,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_approval_request_tokens_token ON approval_request_tokens(token);
CREATE INDEX IF NOT EXISTS idx_approval_request_tokens_doc ON approval_request_tokens(org_id, document_id);

CREATE TABLE IF NOT EXISTS portal_sessions (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  phone TEXT NOT NULL,
  token TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_portal_sessions_token ON portal_sessions(token);

CREATE TABLE IF NOT EXISTS subscriptions (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  plan TEXT NOT NULL DEFAULT 'free',
  status TEXT NOT NULL DEFAULT 'active',
  paid_until TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_org ON subscriptions(org_id);

CREATE TABLE IF NOT EXISTS portal_users (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  contact_id INTEGER NOT NULL REFERENCES contacts(id),
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_portal_users_org_contact ON portal_users(org_id, contact_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_portal_users_email ON portal_users(org_id, email);

CREATE TABLE IF NOT EXISTS knowledge_articles (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  published BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_knowledge_articles_org ON knowledge_articles(org_id);

CREATE TABLE IF NOT EXISTS org_audit_log (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  actor_member_id INTEGER,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  module TEXT NOT NULL,
  record_id INTEGER,
  record_label TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_org_audit_org_created ON org_audit_log(org_id, created_at);
CREATE INDEX IF NOT EXISTS idx_org_audit_org_module ON org_audit_log(org_id, module);

-- Inventory Adjustments (5100) split out of cost_of_goods_sold into its own
-- subtype — a large found-stock adjustment nets as a credit that was
-- distorting COGS/gross-profit and, when lumped into operating expenses,
-- making a genuine expense entry look like it reduced the Expense total.
UPDATE accounts SET subtype = 'inventory_adjustment' WHERE code = '5100' AND subtype = 'cost_of_goods_sold';

CREATE TABLE IF NOT EXISTS ai_messages (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  member_id INTEGER,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  tool_calls TEXT,
  nairobi_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_messages_org_member_date ON ai_messages(org_id, member_id, nairobi_date);

CREATE TABLE IF NOT EXISTS item_types (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  name TEXT NOT NULL,
  is_group_mandatory BOOLEAN NOT NULL DEFAULT TRUE,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_item_types_org_name ON item_types(org_id, name);

-- Customer/item group subgroups + toggle for customer groups + product/service split.
ALTER TABLE org ADD COLUMN IF NOT EXISTS customer_groups_enabled BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE customer_groups ADD COLUMN IF NOT EXISTS parent_group_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_customer_groups_parent ON customer_groups(parent_group_id);

ALTER TABLE item_groups ADD COLUMN IF NOT EXISTS parent_group_id INTEGER;
ALTER TABLE item_groups ADD COLUMN IF NOT EXISTS applies_to TEXT NOT NULL DEFAULT 'both';
CREATE INDEX IF NOT EXISTS idx_item_groups_parent ON item_groups(parent_group_id);

-- items.item_group_id had no FK — archived items could carry a dangling
-- reference to an already-deleted group. Null those out before adding the
-- constraint, then enforce integrity at the DB level going forward.
UPDATE items SET item_group_id = NULL
  WHERE item_group_id IS NOT NULL AND item_group_id NOT IN (SELECT id FROM item_groups);

DO $$ BEGIN
  ALTER TABLE items ADD CONSTRAINT items_item_group_id_fkey
    FOREIGN KEY (item_group_id) REFERENCES item_groups(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE customer_groups ADD CONSTRAINT customer_groups_parent_group_id_fkey
    FOREIGN KEY (parent_group_id) REFERENCES customer_groups(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE item_groups ADD CONSTRAINT item_groups_parent_group_id_fkey
    FOREIGN KEY (parent_group_id) REFERENCES item_groups(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE contact_group_memberships ADD CONSTRAINT contact_group_memberships_group_id_fkey
    FOREIGN KEY (group_id) REFERENCES customer_groups(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE payment_events ADD COLUMN IF NOT EXISTS matched_expense_claim_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_payment_events_expense_claim ON payment_events(matched_expense_claim_id);

-- Realtime: enable RLS + org-scoped SELECT policies on tables with live
-- client subscriptions, and add them to the realtime publication. RLS is
-- the actual security boundary here — the client-side .eq('org_id', ...)
-- filter passed to postgres_changes is a convenience, not a guarantee; a
-- client that drops the filter must still only receive rows visible to it.
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS notifications_org_read ON notifications;
CREATE POLICY notifications_org_read ON notifications FOR SELECT
  USING (
    org_id IN (SELECT id FROM org WHERE user_id = auth.uid()::text)
    OR member_id IN (SELECT id FROM members WHERE user_id = auth.uid()::text)
  );

ALTER TABLE expense_claims ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS expense_claims_org_read ON expense_claims;
CREATE POLICY expense_claims_org_read ON expense_claims FOR SELECT
  USING (
    org_id IN (SELECT id FROM org WHERE user_id = auth.uid()::text)
    OR org_id IN (SELECT org_id FROM members WHERE user_id = auth.uid()::text AND active = true)
  );

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE notifications;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE expense_claims;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS leave_requests (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  member_id INTEGER,
  requested_by_name TEXT NOT NULL,
  leave_type TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by_name TEXT,
  admin_note TEXT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_leave_requests_org_status ON leave_requests(org_id, status);

ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS documents_org_read ON documents;
CREATE POLICY documents_org_read ON documents FOR SELECT
  USING (
    org_id IN (SELECT id FROM org WHERE user_id = auth.uid()::text)
    OR org_id IN (SELECT org_id FROM members WHERE user_id = auth.uid()::text AND active = true)
  );
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE documents;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE leave_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS leave_requests_org_read ON leave_requests;
CREATE POLICY leave_requests_org_read ON leave_requests FOR SELECT
  USING (
    org_id IN (SELECT id FROM org WHERE user_id = auth.uid()::text)
    OR org_id IN (SELECT org_id FROM members WHERE user_id = auth.uid()::text AND active = true)
  );
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE leave_requests;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS item_types (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  name TEXT NOT NULL,
  is_group_mandatory BOOLEAN NOT NULL DEFAULT TRUE,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_item_types_org_name ON item_types(org_id, name);

ALTER TABLE org ADD COLUMN IF NOT EXISTS expense_claim_payout_limit_cents BIGINT;

CREATE TABLE IF NOT EXISTS expense_claim_payout_approvals (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  claim_id INTEGER NOT NULL REFERENCES expense_claims(id),
  token TEXT NOT NULL,
  requested_by_name TEXT NOT NULL,
  destination TEXT NOT NULL,
  destination_type TEXT NOT NULL,
  account_number TEXT,
  amount_cents BIGINT NOT NULL,
  gateway_id TEXT NOT NULL,
  recipient TEXT,
  decision TEXT,
  note TEXT,
  acted_at TEXT,
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_expclaim_payout_approvals_token ON expense_claim_payout_approvals(token);
CREATE INDEX IF NOT EXISTS idx_expclaim_payout_approvals_claim ON expense_claim_payout_approvals(org_id, claim_id);

ALTER TABLE expense_claims ADD COLUMN IF NOT EXISTS payout_phone TEXT;

ALTER TABLE org ADD COLUMN IF NOT EXISTS expense_claim_payout_gateway_id TEXT;

ALTER TABLE org ADD COLUMN IF NOT EXISTS mpesa_till_gateway_id TEXT;

ALTER TABLE org ADD COLUMN IF NOT EXISTS bill_payout_gateway_id TEXT;

ALTER TABLE documents ADD COLUMN IF NOT EXISTS payout_destination TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS payout_destination_type TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS payout_account_number TEXT;

ALTER TABLE org ADD COLUMN IF NOT EXISTS accountant_notify_phone TEXT;

ALTER TABLE org ADD COLUMN IF NOT EXISTS restrict_issued_invoice_edit BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE org ADD COLUMN IF NOT EXISTS issued_invoice_edit_roles TEXT;

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS payout_destination_type TEXT;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS payout_destination TEXT;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS payout_account_number TEXT;

CREATE TABLE IF NOT EXISTS ledger_integrity_findings (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  check_key TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'error',
  message TEXT NOT NULL,
  detail TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_integrity_org_check ON ledger_integrity_findings(org_id, check_key);
CREATE INDEX IF NOT EXISTS idx_ledger_integrity_unresolved ON ledger_integrity_findings(resolved_at);

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS opening_balance_cents BIGINT NOT NULL DEFAULT 0;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS opening_balance_date TEXT;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS opening_balance_entry_id INTEGER;

ALTER TABLE team_announcements ADD COLUMN IF NOT EXISTS color TEXT NOT NULL DEFAULT 'blue';

ALTER TABLE org ADD COLUMN IF NOT EXISTS show_collected_this_year_card BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE org ADD COLUMN IF NOT EXISTS show_invoice_collection_totals BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE document_lines ADD COLUMN IF NOT EXISTS is_heading BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE document_lines ADD COLUMN IF NOT EXISTS bom_consumption_json TEXT;

CREATE TABLE IF NOT EXISTS item_boms (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  parent_item_id INTEGER NOT NULL,
  component_item_id INTEGER NOT NULL,
  qty_per_unit DOUBLE PRECISION NOT NULL DEFAULT 1,
  waste_qty_per_unit DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_item_boms_org_parent ON item_boms(org_id, parent_item_id);

ALTER TABLE org ADD COLUMN IF NOT EXISTS bom_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE org ADD COLUMN IF NOT EXISTS block_insufficient_stock BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE items ADD COLUMN IF NOT EXISTS measurement_type TEXT;

ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS paid_from_bank_account_id INTEGER;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS purchase_journal_entry_id INTEGER;

ALTER TABLE loan_ledger ADD COLUMN IF NOT EXISTS disbursed_from_bank_account_id INTEGER;
ALTER TABLE loan_ledger ADD COLUMN IF NOT EXISTS disbursement_journal_entry_id INTEGER;

ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS disposal_type TEXT;

ALTER TABLE org ADD COLUMN IF NOT EXISTS website TEXT;

-- Replace tiered-plan billing with trial -> one-time fee + admin-set maintenance fee.
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS billing_status TEXT NOT NULL DEFAULT 'trial';
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS trial_ends_at TEXT;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS activated_at TEXT;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS monthly_fee_cents BIGINT NOT NULL DEFAULT 0;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS next_maintenance_due_at TEXT;
-- Existing rows predate the trial system — treat them as already active (they were
-- paying on the old plan model) rather than resetting them into a fresh trial.
UPDATE subscriptions SET billing_status = 'active', activated_at = created_at, trial_ends_at = created_at
  WHERE trial_ends_at IS NULL;
ALTER TABLE subscriptions ALTER COLUMN trial_ends_at SET NOT NULL;

ALTER TABLE billing_payments ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'maintenance';
ALTER TABLE billing_payments ADD COLUMN IF NOT EXISTS note TEXT;
ALTER TABLE billing_payments ALTER COLUMN plan DROP NOT NULL;
ALTER TABLE billing_payments ALTER COLUMN cycle DROP NOT NULL;

ALTER TABLE loan_ledger ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'loan';
ALTER TABLE members ADD COLUMN IF NOT EXISTS employee_id INTEGER;

-- paid_until/plan/status are legacy plan-tier columns, dropped from the
-- Drizzle schema by the billing rewrite above but never relaxed on the live
-- table — seedOrgDefaults()'s subscriptions insert (which only sets the new
-- columns) has been violating this NOT NULL on every new org signup since.
ALTER TABLE subscriptions ALTER COLUMN paid_until DROP NOT NULL;
ALTER TABLE subscriptions ALTER COLUMN plan DROP NOT NULL;
ALTER TABLE subscriptions ALTER COLUMN status DROP NOT NULL;

CREATE TABLE IF NOT EXISTS salary_advance_requests (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  requested_by_member_id INTEGER,
  amount_cents BIGINT NOT NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by_name TEXT,
  review_note TEXT,
  loan_ledger_id INTEGER,
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);

ALTER TABLE org ADD COLUMN IF NOT EXISTS trial_welcome_seen_at TEXT;
ALTER TABLE org ADD COLUMN IF NOT EXISTS module_preference TEXT;

-- Per-module UI visibility (sidebar only — the ledger/payroll engines keep
-- running regardless). Default true so every org existing before this
-- feature keeps seeing everything until an admin deliberately restricts one.
ALTER TABLE org ADD COLUMN IF NOT EXISTS crm_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE org ADD COLUMN IF NOT EXISTS accounting_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE org ADD COLUMN IF NOT EXISTS payroll_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE billing_payments ADD COLUMN IF NOT EXISTS module_key TEXT;

-- "Post to Ledger" only ever accrued the Net Salary Payable liability — it
-- never asked which bank account the actual salary cash came from, so that
-- liability sat unpaid on the books forever. payablesAccountId remembers
-- which liability account a run posted to (operator-chosen, not fixed) so
-- the new "pay salaries" step knows what to clear.
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS payables_account_id INTEGER;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS paid_from_bank_account_id INTEGER;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS paid_journal_entry_id INTEGER;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS paid_at TEXT;

-- Genuine "due at month-end" rule for recurring templates, instead of a
-- flat day-count that only coincidentally lands on the last day of a month.
ALTER TABLE recurring_templates ADD COLUMN IF NOT EXISTS due_end_of_month BOOLEAN NOT NULL DEFAULT FALSE;

-- Links a client org's subscription to an auto-generated Contact + recurring
-- maintenance-fee invoice template inside the platform operator's own org
-- (PLATFORM_ORG_ID) — see src/lib/platform-invoicing.ts.
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS linked_contact_id INTEGER;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS linked_recurring_template_id INTEGER;

-- Marketer role: lead source, next-follow-up date, and an assigned staff
-- member on each contact — non-financial CRM fields for a role that
-- creates/nurtures contacts but sees none of their money.
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS next_follow_up_at TEXT;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS assigned_member_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_contacts_follow_up ON contacts (org_id, next_follow_up_at);

-- Campaigns: bulk SMS to a customer group, reusing sendSms() and the
-- existing customer_groups/contact_group_memberships tables.
CREATE TABLE IF NOT EXISTS campaigns (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  name TEXT NOT NULL,
  group_id INTEGER NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_by_member_id INTEGER,
  created_at TEXT NOT NULL,
  sent_at TEXT,
  recipient_count INTEGER NOT NULL DEFAULT 0,
  success_count INTEGER NOT NULL DEFAULT 0,
  failure_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_campaigns_org ON campaigns (org_id);

CREATE TABLE IF NOT EXISTS campaign_recipients (
  id SERIAL PRIMARY KEY,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id),
  contact_id INTEGER NOT NULL,
  phone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  sent_at TEXT,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_campaign_recipients_campaign ON campaign_recipients (campaign_id);

-- A role without "financials" only sees their own calendar events on Home —
-- everyone else's tend to be financial reminders (VAT filing, bill payments).
ALTER TABLE events ADD COLUMN IF NOT EXISTS created_by_member_id INTEGER;

-- Platform-wide config, singleton row — a super admin can now edit trial
-- length, per-seat fee, and the platform-operator org id from Settings
-- instead of a code deploy or an env var. Seeded with today's real values
-- (TRIAL_DAYS=30, PER_STAFF_MONTHLY_FEE_CENTS=100000, PLATFORM_ORG_ID=30)
-- so this migration changes nothing about current behavior on its own.
CREATE TABLE IF NOT EXISTS platform_settings (
  id INTEGER PRIMARY KEY,
  trial_days INTEGER NOT NULL DEFAULT 30,
  per_staff_monthly_fee_cents INTEGER NOT NULL DEFAULT 100000,
  platform_org_id INTEGER,
  updated_at TEXT NOT NULL,
  updated_by_email TEXT
);
INSERT INTO platform_settings (id, trial_days, per_staff_monthly_fee_cents, platform_org_id, updated_at)
VALUES (1, 30, 100000, 30, now()::text)
ON CONFLICT (id) DO NOTHING;

-- Internal notes a super admin leaves against an org.
CREATE TABLE IF NOT EXISTS org_admin_notes (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  author_email TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_org_admin_notes_org ON org_admin_notes (org_id);

-- Discrete churn events (suspended / trial lapsed) for a real trend chart,
-- not a snapshot. Unique per (org, kind) so re-detection is a no-op.
CREATE TABLE IF NOT EXISTS admin_churn_events (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  kind TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_churn_events_org_kind ON admin_churn_events (org_id, kind);

-- Aggregate-only memory for the public marketing-site AI assistant. No
-- org_id, no visitor/session id, no raw message text — just a coarse
-- topic tag and a timestamp.
CREATE TABLE IF NOT EXISTS marketing_chat_topics (
  id SERIAL PRIMARY KEY,
  topic TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_marketing_chat_topics_topic ON marketing_chat_topics (topic);
CREATE INDEX IF NOT EXISTS idx_marketing_chat_topics_created ON marketing_chat_topics (created_at);

-- One-time-purchase requests from the public pricing section, collected
-- before any org exists (no org_id). Admin follows up and activates
-- manually once paid.
CREATE TABLE IF NOT EXISTS purchase_requests (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  package_key TEXT NOT NULL,
  package_label TEXT NOT NULL,
  amount_cents BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_purchase_requests_status ON purchase_requests (status);
CREATE INDEX IF NOT EXISTS idx_purchase_requests_created ON purchase_requests (created_at);

-- Persist the Tax & Statutory Liabilities account chosen when posting a
-- payroll run (previously used only transiently), plus who/when it was
-- actually remitted to KRA/NSSF/SHIF — mirrors the existing paidFromBankAccountId
-- / paidJournalEntryId / paidAt columns used for the net-pay side.
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS tax_liabilities_account_id INTEGER;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS tax_paid_from_bank_account_id INTEGER;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS tax_paid_journal_entry_id INTEGER;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS tax_paid_at TEXT;

-- A direct cash repayment against a staff loan, made outside payroll.
CREATE TABLE IF NOT EXISTS loan_manual_repayments (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  loan_id INTEGER NOT NULL REFERENCES loan_ledger(id),
  amount_cents BIGINT NOT NULL,
  bank_account_id INTEGER NOT NULL,
  journal_entry_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_loan_manual_repayments_loan ON loan_manual_repayments (loan_id);

-- Opt-in: auto-advance the books lock once every active bank/M-Pesa account
-- is reconciled through the same month.
ALTER TABLE org ADD COLUMN IF NOT EXISTS auto_lock_on_reconciliation BOOLEAN NOT NULL DEFAULT false;

-- Business borrowings from outside lenders (bank, SACCO, M-Pesa loan, asset
-- financier, director) and their principal/interest repayments.
CREATE TABLE IF NOT EXISTS external_loans (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  lender TEXT NOT NULL,
  reference TEXT,
  liability_account_id INTEGER NOT NULL,
  interest_account_id INTEGER,
  principal_cents BIGINT NOT NULL,
  start_date TEXT NOT NULL,
  received_into_bank_account_id INTEGER,
  receipt_journal_entry_id INTEGER,
  interest_rate_bp INTEGER,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_external_loans_org ON external_loans (org_id);

CREATE TABLE IF NOT EXISTS external_loan_repayments (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  loan_id INTEGER NOT NULL REFERENCES external_loans(id),
  date TEXT NOT NULL,
  principal_cents BIGINT NOT NULL DEFAULT 0,
  interest_cents BIGINT NOT NULL DEFAULT 0,
  interest_account_id INTEGER,
  bank_account_id INTEGER NOT NULL,
  reference TEXT,
  journal_entry_id INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_external_loan_repayments_loan ON external_loan_repayments (org_id, loan_id);

-- Business loans: interest is part of the outstanding balance and spread
-- evenly over the term (monthly schedule, posted by the daily cron).
ALTER TABLE external_loans ADD COLUMN IF NOT EXISTS interest_total_cents BIGINT NOT NULL DEFAULT 0;
ALTER TABLE external_loans ADD COLUMN IF NOT EXISTS term_months INTEGER;
ALTER TABLE external_loans ADD COLUMN IF NOT EXISTS interest_setup_entry_id INTEGER;
CREATE TABLE IF NOT EXISTS external_loan_interest_schedule (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  loan_id INTEGER NOT NULL REFERENCES external_loans(id),
  period_end TEXT NOT NULL,
  amount_cents BIGINT NOT NULL,
  journal_entry_id INTEGER,
  posted_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_external_loan_interest_period ON external_loan_interest_schedule (loan_id, period_end);
CREATE INDEX IF NOT EXISTS idx_external_loan_interest_due ON external_loan_interest_schedule (period_end);


-- Whole-document discount (percent or fixed), on top of per-line discounts.
ALTER TABLE documents ADD COLUMN IF NOT EXISTS discount_type TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS discount_value DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS discount_cents BIGINT NOT NULL DEFAULT 0;

-- Days worked per employee per payroll run (pro-rates basic pay).
CREATE TABLE IF NOT EXISTS payroll_run_attendance (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  payroll_run_id INTEGER NOT NULL REFERENCES payroll_runs(id),
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  days_worked DOUBLE PRECISION NOT NULL,
  working_days INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payroll_run_attendance ON payroll_run_attendance (payroll_run_id, employee_id);
ALTER TABLE payroll_run_attendance ENABLE ROW LEVEL SECURITY;

-- What an org's billing status was before an admin suspended it (trial | active).
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS suspended_from TEXT;

-- Display currency on sales documents; KES stays the booking currency.
ALTER TABLE documents ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'KES';
ALTER TABLE documents ADD COLUMN IF NOT EXISTS fx_rate DOUBLE PRECISION NOT NULL DEFAULT 1;
ALTER TABLE document_lines ADD COLUMN IF NOT EXISTS fx_unit_price_cents BIGINT;

-- Year in Books: who created a document, by member (null = owner or older rows).
ALTER TABLE documents ADD COLUMN IF NOT EXISTS created_by_member_id INTEGER;

-- Year in Books: cached yearly recaps (org-wide and per person).
CREATE TABLE IF NOT EXISTS year_reviews (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  kind TEXT NOT NULL,
  subject TEXT NOT NULL,
  year INTEGER NOT NULL,
  recap TEXT NOT NULL,
  computed_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_year_reviews_unique ON year_reviews (org_id, kind, subject, year);
ALTER TABLE year_reviews ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_org_audit_log_actor ON org_audit_log (org_id, actor_member_id, created_at);

-- Prepaid expense schedules: paid up front, expensed monthly by the daily job.
CREATE TABLE IF NOT EXISTS prepaid_schedules (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  name TEXT NOT NULL,
  total_cents BIGINT NOT NULL,
  paid_date TEXT NOT NULL,
  paid_from_bank_account_id INTEGER,
  payment_journal_entry_id INTEGER,
  prepaid_account_id INTEGER NOT NULL,
  expense_account_id INTEGER NOT NULL,
  start_month TEXT NOT NULL,
  months INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_prepaid_schedules_org ON prepaid_schedules (org_id, status);
ALTER TABLE prepaid_schedules ENABLE ROW LEVEL SECURITY;

-- Marketing Phase 1: lead source detail, first-touch campaign and marketing consent on contacts.
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS source_detail TEXT;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS marketing_campaign_id INTEGER;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS marketing_consent TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS marketing_consent_at TEXT;
-- Campaign and promo-code tags on invoices, bills and expenses.
ALTER TABLE documents ADD COLUMN IF NOT EXISTS marketing_campaign_id INTEGER;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS promo_code_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_documents_marketing_campaign ON documents (org_id, marketing_campaign_id) WHERE marketing_campaign_id IS NOT NULL;
-- SMS blasts belong to a marketing campaign; count opted-out contacts skipped.
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS marketing_campaign_id INTEGER;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS opted_out_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS marketing_campaigns (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  name TEXT NOT NULL,
  channel TEXT,
  goal TEXT,
  start_date TEXT,
  end_date TEXT,
  budget_cents BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  notes TEXT,
  created_by_member_id INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_marketing_campaigns_org ON marketing_campaigns (org_id);
ALTER TABLE marketing_campaigns ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS promo_codes (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  code TEXT NOT NULL,
  marketing_campaign_id INTEGER,
  partner TEXT,
  discount_type TEXT,
  discount_value DOUBLE PRECISION NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  valid_from TEXT,
  valid_to TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_promo_codes_org_code ON promo_codes (org_id, code);
ALTER TABLE promo_codes ENABLE ROW LEVEL SECURITY;

-- Marketing Phase 2: sending domain and link-in-bio on org; first tracked link on contacts.
ALTER TABLE org ADD COLUMN IF NOT EXISTS email_domain TEXT;
ALTER TABLE org ADD COLUMN IF NOT EXISTS email_domain_id TEXT;
ALTER TABLE org ADD COLUMN IF NOT EXISTS email_domain_status TEXT;
ALTER TABLE org ADD COLUMN IF NOT EXISTS email_domain_records TEXT;
ALTER TABLE org ADD COLUMN IF NOT EXISTS email_from_name TEXT;
ALTER TABLE org ADD COLUMN IF NOT EXISTS email_from_local TEXT;
ALTER TABLE org ADD COLUMN IF NOT EXISTS email_reply_to TEXT;
ALTER TABLE org ADD COLUMN IF NOT EXISTS bio_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE org ADD COLUMN IF NOT EXISTS bio_headline TEXT;
ALTER TABLE org ADD COLUMN IF NOT EXISTS bio_text TEXT;
ALTER TABLE org ADD COLUMN IF NOT EXISTS bio_form_id INTEGER;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS first_link_id INTEGER;

CREATE TABLE IF NOT EXISTS social_accounts (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  platform TEXT NOT NULL,
  handle TEXT NOT NULL,
  url TEXT,
  owner_member_id INTEGER,
  goal TEXT,
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_social_accounts_org ON social_accounts (org_id);
ALTER TABLE social_accounts ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS social_follower_counts (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  account_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  followers INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_social_follower_counts_unique ON social_follower_counts (account_id, date);
ALTER TABLE social_follower_counts ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS content_pillars (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#6366f1',
  description TEXT,
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_content_pillars_org ON content_pillars (org_id);
ALTER TABLE content_pillars ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS social_posts (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  account_id INTEGER,
  title TEXT NOT NULL,
  format TEXT,
  pillar_id INTEGER,
  caption TEXT,
  link TEXT,
  asset_ids TEXT,
  marketing_campaign_id INTEGER,
  status TEXT NOT NULL DEFAULT 'idea',
  assignee_member_id INTEGER,
  plan_date TEXT,
  plan_time TEXT,
  posted_at TEXT,
  post_url TEXT,
  paid BOOLEAN NOT NULL DEFAULT FALSE,
  review_note TEXT,
  approved_by_member_id INTEGER,
  approved_at TEXT,
  created_by_member_id INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  reach INTEGER,
  impressions INTEGER,
  views INTEGER,
  likes INTEGER,
  comments INTEGER,
  shares INTEGER,
  saves INTEGER,
  profile_visits INTEGER,
  link_clicks INTEGER,
  messages INTEGER,
  leads INTEGER,
  metrics_updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_social_posts_org_date ON social_posts (org_id, plan_date);
ALTER TABLE social_posts ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS marketing_assets (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  url TEXT,
  storage_path TEXT,
  text_value TEXT,
  mime TEXT,
  bytes INTEGER,
  created_by_member_id INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_marketing_assets_org ON marketing_assets (org_id);
ALTER TABLE marketing_assets ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS tracked_links (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  code TEXT NOT NULL,
  label TEXT NOT NULL,
  destination TEXT NOT NULL,
  source TEXT,
  medium TEXT,
  marketing_campaign_id INTEGER,
  social_post_id INTEGER,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tracked_links_code ON tracked_links (code);
CREATE INDEX IF NOT EXISTS idx_tracked_links_org ON tracked_links (org_id);
ALTER TABLE tracked_links ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS tracked_link_clicks (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  link_id INTEGER NOT NULL,
  at TEXT NOT NULL,
  device TEXT,
  referrer TEXT
);
CREATE INDEX IF NOT EXISTS idx_tracked_link_clicks_org ON tracked_link_clicks (org_id, link_id);
ALTER TABLE tracked_link_clicks ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS lead_forms (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  intro TEXT,
  ask_email BOOLEAN NOT NULL DEFAULT TRUE,
  require_email BOOLEAN NOT NULL DEFAULT FALSE,
  ask_company BOOLEAN NOT NULL DEFAULT FALSE,
  ask_message BOOLEAN NOT NULL DEFAULT TRUE,
  ask_source BOOLEAN NOT NULL DEFAULT TRUE,
  consent_text TEXT,
  thank_you TEXT,
  marketing_campaign_id INTEGER,
  assign_member_id INTEGER,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_forms_org_slug ON lead_forms (org_id, slug);
ALTER TABLE lead_forms ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS lead_form_submissions (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  form_id INTEGER NOT NULL,
  contact_id INTEGER NOT NULL,
  link_id INTEGER,
  new_contact BOOLEAN NOT NULL,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lead_form_submissions_org ON lead_form_submissions (org_id, form_id);
ALTER TABLE lead_form_submissions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS bio_links (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  tracked_link_id INTEGER NOT NULL,
  label TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS idx_bio_links_org ON bio_links (org_id);
ALTER TABLE bio_links ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS email_campaigns (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  name TEXT NOT NULL,
  subject TEXT NOT NULL,
  subject_b TEXT,
  body TEXT NOT NULL,
  audience_type TEXT NOT NULL,
  audience_key TEXT,
  marketing_campaign_id INTEGER,
  promo_code_id INTEGER,
  status TEXT NOT NULL DEFAULT 'draft',
  recipients INTEGER NOT NULL DEFAULT 0,
  sent_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT,
  created_by_member_id INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_campaigns_org ON email_campaigns (org_id);
ALTER TABLE email_campaigns ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS marketing_sequences (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  name TEXT NOT NULL,
  trigger TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT FALSE,
  activated_at TEXT,
  marketing_campaign_id INTEGER,
  promo_code_id INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_marketing_sequences_org ON marketing_sequences (org_id);
ALTER TABLE marketing_sequences ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS sequence_steps (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  sequence_id INTEGER NOT NULL,
  step_order INTEGER NOT NULL,
  delay_days INTEGER NOT NULL DEFAULT 0,
  channel TEXT NOT NULL,
  subject TEXT,
  body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sequence_steps_seq ON sequence_steps (sequence_id);
ALTER TABLE sequence_steps ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS sequence_enrollments (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  sequence_id INTEGER NOT NULL,
  contact_id INTEGER NOT NULL,
  enrolled_at TEXT NOT NULL,
  next_step INTEGER NOT NULL DEFAULT 0,
  next_due TEXT,
  status TEXT NOT NULL DEFAULT 'active'
);
-- Unique enrolment index: idx_sequence_enrollments_unique_v2, created further down (per quote).
CREATE INDEX IF NOT EXISTS idx_sequence_enrollments_due ON sequence_enrollments (org_id, status, next_due);
ALTER TABLE sequence_enrollments ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS marketing_sends (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES org(id),
  channel TEXT NOT NULL,
  email_campaign_id INTEGER,
  sequence_step_id INTEGER,
  contact_id INTEGER NOT NULL,
  to_address TEXT NOT NULL,
  variant TEXT,
  status TEXT NOT NULL,
  provider_id TEXT,
  error TEXT,
  sent_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_marketing_sends_campaign ON marketing_sends (org_id, email_campaign_id);
CREATE INDEX IF NOT EXISTS idx_marketing_sends_contact ON marketing_sends (org_id, contact_id);
ALTER TABLE marketing_sends ENABLE ROW LEVEL SECURITY;

-- Deals from quotes: when a quote was decided; SMS campaign and quote follow-up sends in the send log.
ALTER TABLE documents ADD COLUMN IF NOT EXISTS decided_at TEXT;
ALTER TABLE marketing_sends ADD COLUMN IF NOT EXISTS sms_campaign_id INTEGER;
ALTER TABLE marketing_sends ADD COLUMN IF NOT EXISTS quote_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_marketing_sends_sms_campaign ON marketing_sends (org_id, sms_campaign_id);

-- SMS in Marketing: audiences beyond a group, promo codes, a price snapshot,
-- resumable batched sends (one recipient row per contact) and per-quote follow-ups.
ALTER TABLE campaigns ALTER COLUMN group_id DROP NOT NULL;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS audience_type TEXT NOT NULL DEFAULT 'group';
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS audience_key TEXT;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS promo_code_id INTEGER;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS price_per_sms_cents BIGINT;
ALTER TABLE campaign_recipients ADD COLUMN IF NOT EXISTS contact_name TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_campaign_recipients_unique ON campaign_recipients (campaign_id, contact_id);
ALTER TABLE sms_settings ADD COLUMN IF NOT EXISTS price_per_sms_cents BIGINT;
ALTER TABLE sequence_enrollments ADD COLUMN IF NOT EXISTS quote_id INTEGER;
DROP INDEX IF EXISTS idx_sequence_enrollments_unique;
CREATE UNIQUE INDEX IF NOT EXISTS idx_sequence_enrollments_unique_v2 ON sequence_enrollments (sequence_id, contact_id, COALESCE(quote_id, 0));
