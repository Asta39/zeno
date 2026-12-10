import type { Metadata } from "next";
import { SiteShell } from "@/components/site/SiteShell";
import { RevealOnScroll } from "@/components/site/site-motion";
import { Ctas, PageEnd } from "@/components/site/blocks";
import { PricingPlans } from "@/components/site/PricingPlans";
import { PlanCompare } from "@/components/site/PlanCompare";
import { SITE_FAQS } from "@/components/site/site-faqs";
import { PRICING_PACKAGES } from "@/lib/pricing-packages";
import s from "@/components/site/site.module.css";

const TITLE = "Pricing · Zeno: one-time price, KSh 1,000 per staff a month";
const DESCRIPTION =
  "Try every module free for 30 days. Then pay once for the modules you keep, from KSh 50,000 to KSh 100,000, plus KSh 1,000 per staff member a month. Pay by M-Pesa.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/pricing" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/pricing" },
};

/** Cheapest first, the full bundle last (it's the one we flag). */
const ORDER = ["crm", "crm_payroll", "crm_accounting", "crm_accounting_payroll"];

export default function PricingPage() {
  const packages = ORDER.map((k) => PRICING_PACKAGES.find((p) => p.key === k)).filter((p) => p !== undefined);
  return (
    <SiteShell>
      <RevealOnScroll />
      <section className={`${s.pageHead} ${s.wrap}`}>
        <p className={s.eyebrow}>Pricing</p>
        <h1 className={s.pageH1}>
          Pay <span className={s.accent}>once.</span> Not every month.
        </h1>
        <p className={s.pageLead}>
          Use every module free for 30 days. Then keep the ones you need for a one-time price.
        </p>
        <Ctas />
      </section>

      <PricingPlans packages={packages} best="crm_accounting_payroll" />

      <div className={s.seat} data-reveal>
        <div className={s.seatInner}>
          <p>
            <b>Plus KSh 1,000 per staff member a month</b>, for everyone who logs in.
          </p>
          <p>Pay by M-Pesa. No card needed for the trial.</p>
        </div>
      </div>

      <section className={s.sec}>
        <div className={s.wrap}>
          <ul className={s.promises} data-reveal>
            <li>No card</li>
            <li>Export any time</li>
            <li>Books stay intact</li>
            <li>Free onboarding help</li>
          </ul>
          <p className={s.compareJump} data-reveal>
            <a className={s.inline} href="#compare">
              Compare every feature
            </a>
          </p>
        </div>
      </section>

      <PlanCompare packages={packages} best="crm_accounting_payroll" />

      <section className={s.sec}>
        <div className={s.wrap}>
          <div className={s.head} data-reveal>
            <h2 className={s.h2}>Questions owners ask</h2>
          </div>
          <div className={s.faq}>
            {SITE_FAQS.map((f) => (
              <div key={f.q} data-reveal>
                <h3 className={s.faqQ}>{f.q}</h3>
                <p className={s.faqA}>{f.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <PageEnd title="Try it on a real company first." />
    </SiteShell>
  );
}
