import type { Metadata } from "next";
import { SiteShell } from "@/components/site/SiteShell";
import { RevealOnScroll } from "@/components/site/site-motion";
import { AlsoGrid, DeviceShot, Feature, PageEnd, PageHero } from "@/components/site/blocks";
import s from "@/components/site/site.module.css";

const TITLE = "Accounting for Kenyan businesses: invoices, M-Pesa, VAT · Zeno";
const DESCRIPTION =
  "Quotes and invoices with VAT, M-Pesa prompts from the invoice, payments matched to your statement, expenses, and P&L, VAT3 and WHT reports. Built for Kenya.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/features/accounting" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/features/accounting" },
};

export default function AccountingPage() {
  return (
    <SiteShell>
      <RevealOnScroll />
      <PageHero
        eyebrow="Accounting"
        title={
          <>
            Books that <span className={s.accent}>keep</span> themselves.
          </>
        }
        lead="Every plan quotes, invoices and collects by M-Pesa. Accounting turns that into books: bank matching, spending, VAT and reports, on their own."
        shot="/site/mac-pnl.webp"
        alt="Profit & Loss for November 2026: income KSh 2,492,715, costs KSh 410,404, net profit KSh 2,082,311"
      />

      <Feature
        eyebrow="Quotes & invoices · with CRM, in every plan"
        title="From quote to invoice in one click."
        body="Price the job with VAT on every line, send the PDF on WhatsApp, and turn it into an invoice when they say yes."
        checks={[
          ["VAT worked out.", "16%, inclusive or on top, per line."],
          ["Deposits and balances.", "Part payments sit on the invoice; the balance due is always right."],
          ["Templates.", "Your layout and terms on every quote and invoice."],
        ]}
        visual={<DeviceShot kind="mac" src="/site/mac-quote.webp" alt="Quote QT-0380 for Upendo Sacco: 500 A3 wall calendars, KSh 90,000 with VAT" />}
      />

      <Feature
        flip
        tinted
        eyebrow="Get paid · with CRM, in every plan"
        title="Send the M-Pesa prompt from the invoice."
        body="Their phone asks for the PIN. When they pay, the invoice is marked paid and the receipt goes out."
        checks={[
          ["Your own paybill or till.", "M-Pesa Daraja or Kopo Kopo, connected during your trial."],
          ["Receipts by SMS and email.", "With a link they can open any time."],
          ["Customer portal.", "Customers see their invoices and statement in one place."],
        ]}
        visual={<DeviceShot kind="mac" src="/site/mac-stk.webp" alt="Invoice INV-0413 with the M-Pesa STK prompt form: customer phone and KSh 45,000" />}
      />

      <Feature
        eyebrow="Bank & M-Pesa"
        title="Payments find their invoice."
        body="Import your M-Pesa or bank statement and Zeno matches each line to the invoice or bill it belongs to."
        checks={[
          ["Every money account.", "Till, paybill, bank and petty cash, each with its balance."],
          ["Reconcile in minutes.", "See what matched and what still needs a home."],
          ["Money in, money out.", "By month, against last month."],
        ]}
        visual={<DeviceShot kind="mac" src="/site/mac-banking.webp" alt="Bank & M-Pesa: cash on hand, money in and out, and each money account" />}
      />

      <Feature
        flip
        eyebrow="Spending"
        title="Every shilling out, sorted."
        body="Record expenses as you pay them, or enter supplier bills and pay them later. Each one lands in the right category."
        checks={[
          ["Bills and purchase orders.", "Order, receive the bill, pay it, all linked."],
          ["Payment runs.", "Pay several suppliers in one go."],
          ["Know your biggest cost.", "Spend this month, the monthly average and the top category."],
        ]}
        visual={<DeviceShot kind="mac" src="/site/mac-expenses.webp" alt="Expenses: KSh 104,933 spent this month, the monthly average and a list of paid expenses" />}
      />

      <AlsoGrid
        note="All included with Accounting."
        title="Also in Accounting"
        items={[
          ["Profit & Loss, Balance Sheet, Cash Flow", "Run any period, any location. Export to CSV or PDF."],
          ["VAT3 and WHT", "An iTax VAT3 prefill and a withholding tax report each month."],
          ["Trial balance and general ledger", "For your accountant, with journals they can post."],
          ["Recurring templates", "Rent, retainers and regular bills go out on schedule."],
          ["Locations and cost centres", "See profit by branch or department."],
          ["Fixed assets", "Track what you own and its depreciation."],
          ["Loans and budgets", "Business loans with their schedule; budgets against actuals."],
          ["Period lock", "Close a month so nobody changes it by mistake."],
        ]}
      />

      <PageEnd title="See the books of a real print shop." />
    </SiteShell>
  );
}
