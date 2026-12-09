import type { Metadata } from "next";
import { SiteShell } from "@/components/site/SiteShell";
import { RevealOnScroll } from "@/components/site/site-motion";
import { AlsoGrid, DeviceShot, Feature, PageEnd, PageHero } from "@/components/site/blocks";
import s from "@/components/site/site.module.css";

const TITLE = "CRM for Kenyan businesses: customers, deals, who owes you · Zeno";
const DESCRIPTION =
  "Every customer with what they owe, their invoices, follow-ups and statement. Deals from lead to invoice, aging by bucket, and bulk SMS to customer groups.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/features/crm" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/features/crm" },
};

export default function CrmPage() {
  return (
    <SiteShell>
      <RevealOnScroll />
      <PageHero
        eyebrow="CRM"
        title={
          <>
            Every customer, and <span className={s.accent}>what</span> they owe.
          </>
        }
        lead="Your customers and suppliers in one list, with the balance next to each name. No separate sales app to keep in sync."
        shot="/site/mac-contacts.webp"
        alt="Customers & Vendors: each customer with their phone number and how much they owe"
      />

      <Feature
        eyebrow="One page per customer"
        title="Open a name. See the whole relationship."
        body="What they owe you, what you owe them, lifetime sales and every quote and invoice, on one page."
        checks={[
          ["Follow-ups.", "Set the next follow-up and who it's assigned to."],
          ["Notes and activity.", "Calls, meetings and what was said."],
          ["Statements.", "A statement of account for any customer, any period."],
        ]}
        visual={<DeviceShot kind="mac" src="/site/mac-contact.webp" alt="Upendo Sacco's page: they owe KSh 90,000, lifetime sales KSh 180,000, and their recent invoices" />}
      />

      <Feature
        flip
        tinted
        eyebrow="Who owes you"
        title="Know who to call first."
        body="The aging report shows who owes, how much and how late. Oldest first, on your laptop or your phone."
        checks={[
          ["By bucket.", "Not due, 1–30, 31–60, 61–90, 90+ days."],
          ["Chase it.", "Open the invoice and send the M-Pesa prompt."],
          ["Debtors report.", "Every open balance in one export."],
        ]}
        visual={
          <div className={s.pair}>
            <DeviceShot kind="mac" src="/site/mac-aging.webp" alt="Aging report: money owed to Kamau Print & Brand by bucket, oldest first" />
            <div className={s.pairPhone}>
              <DeviceShot kind="phone" src="/site/iphone-aging.webp" alt="The same aging report on an iPhone" sizes="(min-width: 1024px) 180px, 28vw" />
            </div>
          </div>
        }
      />

      <AlsoGrid
        note="All included with CRM."
        title="Also in CRM"
        items={[
          ["Deals", "Track each opportunity from lead to quote to won, then invoice it from the accepted quote."],
          ["Bulk SMS campaigns", "Send one message to everyone in a customer group."],
          ["Customer groups", "Group customers by type, area or anything you like."],
          ["Customer portal", "Customers open their invoices, receipts and statement themselves."],
          ["Import from Excel", "Bring your customer list in from a CSV."],
          ["Profitability", "See what each customer is worth to you."],
        ]}
      />

      <PageEnd title="See who owes a real print shop." />
    </SiteShell>
  );
}
