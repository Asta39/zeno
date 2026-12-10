/** What each pricing package includes, for the comparison table on
 *  /pricing. Grouped by the module that unlocks it in the app: keep this in
 *  step with the `module` tags on the sidebar items (src/components/Sidebar.tsx),
 *  which decide what a company actually sees. "all" means every plan. */
export type PlanModule = "all" | "CRM" | "Accounting" | "Payroll";

export interface PlanFeatureGroup {
  module: PlanModule;
  title: string;
  note: string;
  rows: [string, string?][];
}

export const PLAN_FEATURES: PlanFeatureGroup[] = [
  {
    module: "all",
    title: "In every plan",
    note: "Comes with whichever modules you pick.",
    rows: [
      ["30-day free trial of every module", "No card."],
      ["Home dashboard", "Money owed, cash and what needs doing today."],
      ["Staff & roles", "Choose what each person can see and do."],
      ["Leave requests"],
      ["Expense claims", "Staff claim back what they spent."],
      ["Team announcements"],
      ["Customer portal", "Customers see their invoices and statement."],
      ["M-Pesa connection", "Your own paybill or till, through Daraja or Kopo Kopo."],
      ["Audit log", "Every change, who made it and when."],
      ["Setup and onboarding help"],
    ],
  },
  {
    module: "CRM",
    title: "CRM",
    note: "Customers, sales and getting paid.",
    rows: [
      ["Customers & vendors", "Groups, follow-ups and a full history per contact."],
      ["Deals pipeline"],
      ["Bulk SMS campaigns"],
      ["Quotes", "VAT on every line, inclusive or on top."],
      ["Quote and invoice templates"],
      ["Invoices", "Deposits and balances, sent as a PDF by WhatsApp or email."],
      ["M-Pesa prompt from the invoice", "The customer enters their PIN; the invoice marks itself paid."],
      ["Payments received and receipts"],
      ["Credit notes", "Full or partial, linked to the invoice."],
      ["Items & stock", "Products, warehouses and stock transfers."],
    ],
  },
  {
    module: "Accounting",
    title: "Accounting",
    note: "Spending, banking, tax and the books.",
    rows: [
      ["Expenses and bills"],
      ["Purchase orders"],
      ["Supplier payment runs", "Pay several bills in one go."],
      ["Bank & M-Pesa accounts", "Import statements and reconcile line by line."],
      ["Chart of accounts and journals"],
      ["General ledger and trial balance"],
      ["Profit & Loss, Balance Sheet, Cash Flow", "Any period, any location. Export to CSV or PDF."],
      ["Aged receivables and debtors"],
      ["VAT 3 return prep and withholding tax report"],
      ["Locations and cost centres"],
      ["Fixed assets and depreciation"],
      ["Business loans", "With their repayment schedule."],
      ["Recurring templates"],
      ["Period lock", "Close a month so nobody changes it by mistake."],
      ["Analytics"],
    ],
  },
  {
    module: "Payroll",
    title: "Payroll",
    note: "Pay your team, the KRA way.",
    rows: [
      ["Payroll runs", "PAYE, NSSF, SHIF and the Housing Levy worked out per person."],
      ["Employees", "KRA PIN, NSSF and SHIF numbers on file."],
      ["Payslips as PDF"],
      ["Allowances, deductions and tax rules"],
      ["Staff loans", "Repaid from each payroll run."],
      ["Salary advances"],
    ],
  },
];
