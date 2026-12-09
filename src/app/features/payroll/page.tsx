import type { Metadata } from "next";
import { SiteShell } from "@/components/site/SiteShell";
import { RevealOnScroll } from "@/components/site/site-motion";
import { AlsoGrid, DeviceShot, Feature, PageEnd, PageHero } from "@/components/site/blocks";
import s from "@/components/site/site.module.css";

const TITLE = "Payroll for Kenyan businesses: PAYE, NSSF, SHIF, Housing Levy · Zeno";
const DESCRIPTION =
  "Monthly payroll with PAYE, NSSF, SHIF and the Housing Levy worked out on every payslip, posted to your books. Plus advances, staff loans, leave and time tracking.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/features/payroll" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/features/payroll" },
};

export default function PayrollPage() {
  return (
    <SiteShell>
      <RevealOnScroll />
      <PageHero
        eyebrow="Payroll"
        title={
          <>
            Pay your team. <span className={s.accent}>Kenyan</span> rules built in.
          </>
        }
        lead="PAYE, NSSF, SHIF and the Housing Levy on every payslip, in the same app you invoice from."
        shot="/site/mac-payroll.webp"
        alt="November payroll run for six staff: gross pay KSh 285,000, PAYE, NSSF, SHIF and AHL per person"
      />

      <AlsoGrid
        title="In every payroll run"
        note="Worked out for each person, every month."
        items={[
          ["PAYE", "Tax bands and personal relief, worked out per person."],
          ["NSSF, SHIF and AHL", "Tier I and II, SHIF and the Housing Levy, on every payslip."],
          ["Payslips as PDFs", "One per person, ready to send."],
          ["Days worked", "Part months paid correctly."],
        ]}
      />

      <Feature
        eyebrow="Your team"
        title="Everyone's details in one place."
        body="Each employee with their KRA PIN, NSSF and SHIF numbers and basic salary. Add someone new in a minute."
        checks={[
          ["Posted to the books.", "Salaries, statutory dues and the payment land in the ledger."],
          ["Record who paid it.", "Pick the bank or M-Pesa account the salaries left from."],
          ["Custom pay rules.", "Allowances and deductions you set once."],
        ]}
        visual={<DeviceShot kind="mac" src="/site/mac-employees.webp" alt="Employees: six staff with their KRA PIN, basic salary and status" />}
      />

      <AlsoGrid
        title="Also in Payroll"
        note="All included with Payroll."
        items={[
          ["Salary advances", "Give an advance and recover it from the next payslip."],
          ["Staff loans", "Repaid in instalments, straight from payroll."],
          ["Leave requests", "Staff ask for leave; you approve or decline."],
          ["Time tracking", "Staff clock in and out; you see the team's hours."],
          ["Expense claims", "Staff claim what they spent; you approve and pay."],
          ["Staff accounts", "Give each person their own login and access."],
        ]}
      />

      <PageEnd title="See a real payroll run." />
    </SiteShell>
  );
}
