import type { Metadata } from "next";
import Link from "next/link";
import { SiteShell, DEMO, TRIAL } from "@/components/site/SiteShell";
import s from "@/components/site/site.module.css";

const TITLE = "Zeno vs Other Accounting Systems — Comparison for Kenyan Businesses";
const DESCRIPTION =
  "How Zeno compares to other accounting systems for Kenyan SMBs: one product instead of separate apps, automatic M-Pesa reconciliation, and simple one-time-plus-per-seat pricing instead of tiered monthly subscriptions.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/vs/competitors" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/vs/competitors" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

type Row = { label: string; zeno: string; others: string };

// Compared against the established global accounting platforms sold in Kenya,
// without naming any one of them. Claims about "other systems" are kept
// general and hedged ("often", "usually") so they hold across that group —
// no fabricated numbers or features. Deliberately excludes KRA eTIMS: some
// of those platforms already have a live, certified integration and Zeno
// does not yet, so that row wouldn't favor Zeno — this page only makes
// claims that hold up.
const ROWS: Row[] = [
  {
    label: "Pricing model",
    zeno: "One payment for the modules you pick (KSh 50,000 to KSh 100,000), then KSh 1,000 per staff member a month. All in KES, paid by M-Pesa.",
    others: "Tiered monthly subscriptions that climb with each plan, often billed in USD.",
  },
  {
    label: "What you're buying",
    zeno: "One product — Accounting, CRM, and Payroll together, pick the modules you need.",
    others: "Accounting, payroll, and CRM often sold as separate products that you connect yourself.",
  },
  {
    label: "M-Pesa payments",
    zeno: "STK push and bank statements matched to invoices and bills automatically.",
    others: "M-Pesa payments usually have to be confirmed manually against each invoice.",
  },
  {
    label: "Payroll",
    zeno: "PAYE, NSSF, SHIF, and the Housing Levy calculated automatically in the same product you invoice from.",
    others: "Kenyan statutory payroll often needs a separate product or add-on.",
  },
  {
    label: "Getting set up in Kenya",
    zeno: "Sign up directly — no local partner required.",
    others: "Kenya rollouts are commonly done through a local partner or reseller.",
  },
  {
    label: "Trial",
    zeno: "30 days, full access to every module.",
    others: "Typically a 14–30 day trial; some also offer a limited free plan for very small businesses.",
  },
];

export default function ZenoVsOtherSystemsPage() {
  return (
    <SiteShell>
      <section className={`${s.pageHead} ${s.wrap}`}>
        <p className={s.eyebrow}>Compare</p>
        <h1 className={s.pageH1}>
          Zeno vs <span className={s.accent}>other</span> systems
        </h1>
        <p className={s.pageLead}>
          Many accounting systems are solid, well-established global products. Here&apos;s where Zeno is built
          differently for a Kenyan business running accounting, CRM and payroll together.
        </p>
      </section>

      <section className={s.cmp}>
        <div className={s.cmpTable} role="table" aria-label="Zeno compared with other accounting systems">
          <div className={s.cmpHead} role="row">
            <span role="columnheader" />
            <span role="columnheader">Zeno</span>
            <span role="columnheader">Other systems</span>
          </div>
          {ROWS.map((row) => (
            <div key={row.label} className={s.cmpRow} role="row">
              <div className={s.cmpLabel} role="rowheader">
                {row.label}
              </div>
              <div className={s.cmpZeno} role="cell">
                <span className={s.cmpTag}>Zeno</span>
                {row.zeno}
              </div>
              <div className={s.cmpOther} role="cell">
                <span className={s.cmpTag}>Other systems</span>
                {row.others}
              </div>
            </div>
          ))}
        </div>

        <p className={s.cmpNote}>
          &ldquo;Other systems&rdquo; describes the established global accounting platforms sold in Kenya in general,
          based on their public pricing and Kenya-market documentation at the time of writing; individual products
          differ. Some already have a certified KRA eTIMS integration; Zeno&apos;s is on our roadmap and not live
          yet. If that specific integration is what you need today, check that first.
        </p>

        <div className={s.cmpCta}>
          <h2 className={s.h3}>See it with a real company&apos;s books.</h2>
          <div className={s.ctaRow}>
            <a className={s.btn} href={DEMO}>
              See it live
            </a>
            <Link className={s.tlink} href={TRIAL}>
              Start 30-day free trial ›
            </Link>
          </div>
          <p className={s.note}>
            Or see <Link className={s.inline} href="/pricing">pricing</Link> and{" "}
            <Link className={s.inline} href="/#faq">common questions</Link>.
          </p>
        </div>
      </section>
    </SiteShell>
  );
}
