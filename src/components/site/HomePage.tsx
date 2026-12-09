import Image from "next/image";
import Link from "next/link";
import { Outfit, Geist, Instrument_Serif } from "next/font/google";
import { RevealOnScroll, CountToZero } from "./site-motion";
import { SITE_FAQS } from "./site-faqs";
import { NavMenu } from "./NavMenu";
import s from "./site.module.css";

const display = Outfit({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-display" });
const sans = Geist({ subsets: ["latin"], variable: "--font-site-sans" });
const accent = Instrument_Serif({
  subsets: ["latin"],
  style: "italic",
  weight: "400",
  variable: "--font-accent",
  preload: false,
});

const DEMO = "/demo";
const TRIAL = "/signup";

function Ctas({ night = false }: { night?: boolean }) {
  return (
    <div className={s.ctas}>
      <Link className={s.btn} href={DEMO} prefetch={false}>
        See it live
      </Link>
      <Link className={night ? `${s.tlink} ${s.tlinkNight}` : s.tlink} href={TRIAL}>
        Start 30-day free trial ›
      </Link>
    </div>
  );
}

type Device = { src: string; alt: string; kind: "mac" | "phone" };

/** priority: the hero's LCP image (preloaded, fetched first). eager: above the
 *  fold but not the LCP, so it loads now without competing with it. */
function DeviceShot({
  src,
  alt,
  kind,
  priority = false,
  eager = false,
  sizes,
}: Device & { priority?: boolean; eager?: boolean; sizes?: string }) {
  const dims = kind === "mac" ? { width: 1800, height: 1630 } : { width: 900, height: 1778 };
  return (
    <Image
      className={kind === "mac" ? s.mac : s.phone}
      src={src}
      alt={alt}
      {...dims}
      priority={priority}
      fetchPriority={priority ? "high" : undefined}
      loading={priority || eager ? "eager" : undefined}
      sizes={sizes ?? (kind === "mac" ? "(min-width: 1024px) 640px, 92vw" : "(min-width: 1024px) 260px, 40vw")}
    />
  );
}

function Feature({
  id,
  eyebrow,
  title,
  body,
  checks,
  flip = false,
  tinted = false,
  visual,
}: {
  id?: string;
  eyebrow: string;
  title: React.ReactNode;
  body: React.ReactNode;
  checks: [string, React.ReactNode][];
  flip?: boolean;
  tinted?: boolean;
  visual: React.ReactNode;
}) {
  return (
    <section id={id} className={`${s.feat} ${flip ? s.flip : ""} ${tinted ? s.tinted : ""}`}>
      <div className={s.featGrid}>
        <div className={s.featText} data-reveal>
          <p className={s.eyebrow}>{eyebrow}</p>
          <h2 className={s.h2}>{title}</h2>
          <p className={s.body}>{body}</p>
          <ul className={s.checks}>
            {checks.map(([b, rest]) => (
              <li key={b}>
                <span>
                  <b>{b}</b> {rest}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className={s.featVisual} data-reveal>
          {visual}
        </div>
      </div>
    </section>
  );
}

export function HomePage() {
  return (
    <div className={`${s.site} ${display.variable} ${sans.variable} ${accent.variable}`}>
      <RevealOnScroll />
      <a className={s.skip} href="#main">
        Skip to content
      </a>

      <header className={s.nav}>
        <div className={s.navInner}>
          <Link href="/" className={s.logo} aria-label="Zeno home">
            <Image src="/site/zeno-mark.png" alt="" width={26} height={24} unoptimized />
            Zeno
          </Link>
          <nav className={s.navLinks} aria-label="Main">
            <a href="#accounting">Accounting</a>
            <a href="#crm">CRM</a>
            <a href="#payroll">Payroll</a>
            <a href="#pricing">Pricing</a>
          </nav>
          <div className={s.navRight}>
            <Link href="/login" className={s.navLogin}>
              Log in
            </Link>
            <Link className={`${s.btn} ${s.btnSm}`} href={DEMO} prefetch={false}>
              See it live
            </Link>
            <NavMenu />
          </div>
        </div>
      </header>

      <main id="main">
        {/* 1. Hero */}
        <section className={s.hero}>
          <div className={s.wrap}>
            <h1 className={s.h1}>
              <span className={s.rise} style={{ animationDelay: "80ms" }}>
                Tomorrow
              </span>{" "}
              <span className={s.rise} style={{ animationDelay: "160ms" }}>
                never <em className={s.accent}>pays.</em>
              </span>
            </h1>
            <p className={`${s.lead} ${s.rise}`} style={{ animationDelay: "260ms" }}>
              Zeno sends the M-Pesa prompt today. Quote, take the deposit, collect the balance, and always know who
              still owes you.
            </p>
            <div className={s.rise} style={{ animationDelay: "340ms" }}>
              <Ctas />
              <p className={s.note}>Accounting, CRM and payroll for Kenyan businesses.</p>
            </div>
          </div>
          <div className={`${s.stage} ${s.rise}`} style={{ animationDelay: "420ms" }}>
            <DeviceShot
              kind="mac"
              src="/site/mac-home.webp"
              alt="Zeno dashboard on a MacBook: money owed, cash and M-Pesa, invoices and quotes for Kamau Print & Brand"
              priority
              sizes="(min-width: 1180px) 1000px, 88vw"
            />
            <div className={s.stagePhone}>
              <DeviceShot
                kind="phone"
                src="/site/iphone-paid.webp"
                alt="Invoice INV-0413 on an iPhone, marked Paid with a balance due of KSh 0"
                eager
                sizes="(min-width: 1180px) 260px, 26vw"
              />
            </div>
          </div>
        </section>

        {/* 2. Statement band */}
        <section className={s.band}>
          <div className={s.wrap} data-reveal>
            <p className={`${s.bigNum} ${s.num}`}>
              <small>KSh</small>90,000
            </p>
            <p className={s.bandLine}>
              One print job, quote to paid. <span>Here’s how it goes in Zeno.</span>
            </p>
          </div>
        </section>

        {/* 3. The job, day by day */}
        <Feature
          id="accounting"
          eyebrow="Day one · The quote"
          title={
            <>
              500 calendars.
              <br />
              One click to invoice.
            </>
          }
          body="Upendo Sacco wants 500 wall calendars. Quote them with VAT on every line and send the PDF on WhatsApp."
          checks={[
            ["VAT on every line.", "16% worked out for you, inclusive or on top."],
            ["A PDF they can open anywhere.", "WhatsApp it, email it, print it."],
            ["Quote to invoice in one click.", "Same lines, same customer, linked both ways."],
          ]}
          visual={<DeviceShot kind="mac" src="/site/mac-quote.webp" alt="Quote QT-0380 for Upendo Sacco: 500 A3 wall calendars, KSh 90,000 with VAT" />}
        />

        <Feature
          flip
          eyebrow="Next day · The deposit"
          title="The deposit is already on it."
          body="KSh 45,000 comes in up front. It sits on the invoice, and the balance due is always right."
          checks={[
            ["Balance due, never guessed.", "Total, paid and what’s left on one screen."],
            ["Every payment numbered.", "PMT-0040, method, M-Pesa code."],
            ["Books post themselves.", "Sales, VAT and the M-Pesa account move as you work."],
          ]}
          visual={
            <div className={s.phoneSolo}>
              <DeviceShot kind="phone" src="/site/iphone-due.webp" alt="Invoice INV-0413 on an iPhone with KSh 45,000 paid and KSh 45,000 still due" />
              <div className={s.tag}>
                <span className={s.tagLabel}>Balance due · INV-0413</span>
                <span className={`${s.tagValue} ${s.num}`}>KSh&#8201;45,000</span>
              </div>
            </div>
          }
        />

        <Feature
          tinted
          eyebrow="Three days later · “Tomorrow”"
          title="The balance is due. They say “tomorrow”."
          body="No more 11:40 pm scrolling through M-Pesa messages. Send the prompt straight to their phone from the invoice."
          checks={[
            ["Request via M-Pesa.", "Their phone asks for the PIN. Nothing to type, no paybill to remember."],
            ["Your own paybill or till.", "M-Pesa Daraja or Kopo Kopo. We connect it during your trial."],
            [
              "See who’s late.",
              <span key="p" className={`${s.pill} ${s.pillDue}`}>
                <i aria-hidden />
                Overdue · 3 days
              </span>,
            ],
          ]}
          visual={<DeviceShot kind="mac" src="/site/mac-stk.webp" alt="Invoice INV-0413 with the M-Pesa STK prompt form: customer phone and KSh 45,000" />}
        />

        {/* 4. Night: the KSh 0 reveal */}
        <section className={s.night} aria-labelledby="paid-heading">
          <div className={s.nightGrid}>
            <div className={s.nightText} data-reveal>
              <p className={s.when}>Two minutes later.</p>
              <p className={`${s.was} ${s.num}`}>KSh&#8201;45,000</p>
              <h2 id="paid-heading" className={`${s.zero} ${s.num}`}>
                <CountToZero />
              </h2>
              <span className={`${s.pill} ${s.pillNight}`}>
                <i aria-hidden />
                Paid
              </span>
              <p className={s.meta}>INV-0413 · Upendo Sacco · balance due</p>
              <p className={s.gold}>“Tomorrow” came early.</p>
              <div className={s.fit}>
                <Link className={s.btn} href={DEMO} prefetch={false}>
                  See it live
                </Link>
                <span>
                  <b>Watch it happen in a real company.</b> No signup, no phone needed.
                </span>
              </div>
            </div>
            <div className={s.nightPhone} data-reveal>
              <Image
                src="/site/hand-paid.webp"
                alt="A hand holding an iPhone showing the M-Pesa confirmation: KSh 45,000 paid to Kamau Print & Brand"
                width={880}
                height={1000}
                sizes="(min-width: 900px) 440px, 80vw"
              />
            </div>
          </div>
        </section>

        {/* 5. Three themes */}
        <Feature
          id="crm"
          flip
          eyebrow="Who owes you"
          title="Know who owes you. Today."
          body="Open one screen: who owes, how much, how many days late. No asking the counter guy."
          checks={[
            ["Aging by bucket.", "Not due, 1–30, 31–60, 61–90, 90+."],
            ["Oldest first.", "Chase the one that matters."],
            ["On your phone too.", "The same numbers, in your pocket."],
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

        <Feature
          eyebrow="M-Pesa matching"
          title="Payments find their invoice."
          body={<>That 9:14 pm M-Pesa from “JOHN K.”? Import the statement and it lands on INV-0413.</>}
          checks={[
            ["Till, paybill, bank, petty cash.", "Every account, one balance."],
            ["Reconcile with your statement.", "Spot the difference in seconds."],
            ["Money in, money out.", "By month, against last month."],
          ]}
          visual={<DeviceShot kind="mac" src="/site/mac-banking.webp" alt="Bank & M-Pesa: cash on hand, money in and out, and each money account" />}
        />

        <Feature
          id="payroll"
          flip
          eyebrow="Payroll"
          title="Payroll in the same place."
          body="Run payroll on the 28th: PAYE, NSSF, SHIF and the Housing Levy on every payslip, in the app you invoice from."
          checks={[
            ["Kenyan rules built in.", "PAYE bands and relief, NSSF tiers, SHIF, AHL."],
            ["Payslips as PDFs.", "One per person, ready to send."],
            ["Post and pay.", "Salaries and statutory dues land in the books."],
          ]}
          visual={<DeviceShot kind="mac" src="/site/mac-payroll.webp" alt="November payroll run for six staff: gross pay KSh 285,000, PAYE, NSSF, SHIF and AHL per person" />}
        />

        {/* 6. Proof */}
        <section className={`${s.sec} ${s.secWhite}`}>
          <div className={s.wrap}>
            <div className={s.head} data-reveal>
              <p className={s.eyebrow}>Luna Graphics · Nairobi</p>
              <h2 className={s.h2}>A real print shop runs on it.</h2>
              <p className={s.headSub}>
                Large format, UV, DTF, laser and CNC. Since August 2026, all of Luna’s books live in Zeno.
              </p>
            </div>
            <div className={s.bento}>
              <div className={`${s.b} ${s.s2} ${s.dark}`} data-reveal>
                <p className={`${s.v} ${s.num}`}>1,384</p>
                <div>
                  <p className={s.l}>Invoices since August</p>
                  <p className={s.d}>Plus 1,241 quotes and 301 purchase orders.</p>
                </div>
              </div>
              <div className={`${s.b} ${s.s2}`} data-reveal>
                <p className={`${s.v} ${s.num}`}>
                  93<small>%</small>
                </p>
                <div>
                  <p className={s.l}>Already marked paid</p>
                  <p className={s.d}>1,291 of 1,384 invoices.</p>
                </div>
              </div>
              <div className={`${s.b} ${s.s2} ${s.gray}`} data-reveal>
                <p className={`${s.v} ${s.num}`}>15</p>
                <div>
                  <p className={s.l}>People, one app</p>
                  <p className={s.d}>Sales, accounts and payroll.</p>
                </div>
              </div>
              <div className={`${s.b} ${s.s3}`} data-reveal>
                <p className={`${s.v} ${s.num}`}>
                  <small className={s.pre}>KSh</small>2,374.60
                </p>
                <div>
                  <p className={s.l}>Withholding VAT, handled</p>
                  <p className={s.d}>A corporate client withheld 2% on INV-2176. Zeno took it off the balance.</p>
                </div>
              </div>
              <div className={`${s.b} ${s.s3} ${s.gray}`} data-reveal>
                <p className={s.v}>Every night</p>
                <div>
                  <p className={s.l}>Your books are backed up</p>
                  <p className={s.d}>Automatically. Export everything any time.</p>
                </div>
              </div>
              <div className={`${s.b} ${s.story}`} data-reveal>
                <div>
                  <h3 className={s.h3}>Half their records vanished overnight.</h3>
                  <p className={s.storyP}>
                    Jobs lived in an old CRM, the money in Excel. One night the system went down, and by morning about
                    half their data was gone. It couldn’t do VAT, withholding, proper reports or payroll anyway.
                  </p>
                </div>
                <figure>
                  <blockquote className={s.quote}>
                    “We have books we can actually trust and records that are correct, which makes financial decisions
                    easier.”
                  </blockquote>
                  <figcaption className={s.who}>
                    <Image src="/site/luna-logo.webp" alt="Luna Graphics" width={40} height={40} />
                    Shem, Accountant · Luna Graphics
                  </figcaption>
                </figure>
              </div>
            </div>
          </div>
        </section>

        {/* 7. Plan + pricing */}
        <section className={s.sec} id="pricing">
          <div className={s.wrap}>
            <div className={s.head} data-reveal>
              <p className={s.eyebrow}>Getting started</p>
              <h2 className={s.h2}>Three steps. The first one takes a minute.</h2>
            </div>
            <ol className={s.steps}>
              {[
                "See it live in a real company.",
                "Start your 30-day trial. No card.",
                "Send your first invoice with an M-Pesa prompt.",
              ].map((t, i) => (
                <li key={t} className={s.step} data-reveal>
                  <span className={s.stepK}>{i + 1}</span>
                  <span className={s.stepT}>{t}</span>
                </li>
              ))}
            </ol>
            <ul className={s.promises} data-reveal>
              <li>No card</li>
              <li>Export any time</li>
              <li>Books stay intact</li>
              <li>Free onboarding help</li>
            </ul>
            <p className={s.priceLine} data-reveal>
              After the trial: a one-time price from <b className={s.num}>KSh&#8201;50,000</b> to{" "}
              <b className={s.num}>KSh&#8201;100,000</b>, depending on the modules you pick, plus{" "}
              <b className={s.num}>KSh&#8201;1,000</b> per staff member a month. Pay by M-Pesa.
            </p>
          </div>
        </section>

        {/* 8. FAQ */}
        <section className={`${s.sec} ${s.secTight}`} id="faq">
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

        {/* 9. Final CTA */}
        <section className={s.final}>
          <div className={s.wrap} data-reveal>
            <h2 className={s.finalH}>Your next job could be paid in full.</h2>
            <p className={s.finalP}>Don’t take our word for it. Open a real company’s books.</p>
            <Ctas />
          </div>
        </section>
      </main>

      <footer className={s.footer}>
        <div className={s.footInner}>
          <div className={s.footBrand}>
            <Link href="/" className={s.logo}>
              <Image src="/site/zeno-mark.png" alt="" width={26} height={24} unoptimized />
              Zeno
            </Link>
            <p>M-Pesa-first accounting, CRM and payroll for Kenyan businesses.</p>
            <p>
              Not sure yet?{" "}
              <a className={s.inline} href="https://wa.me/254115706542?text=Hi%2C%20I%27d%20like%20a%2010-minute%20Zeno%20walkthrough">
                Get a 10-minute walkthrough on WhatsApp ›
              </a>
            </p>
          </div>
          <div className={s.footCols}>
            <div>
              <p className={s.footHead}>Product</p>
              <a href="#accounting">Accounting</a>
              <a href="#crm">CRM</a>
              <a href="#payroll">Payroll</a>
              <a href="#pricing">Pricing</a>
            </div>
            <div>
              <p className={s.footHead}>Compare</p>
              <Link href="/vs/competitors">Why not QuickBooks or Zoho?</Link>
            </div>
            <div>
              <p className={s.footHead}>Company</p>
              <Link href="/privacy">Privacy</Link>
              <Link href="/terms">Terms</Link>
              <Link href="/login">Log in</Link>
              <a href="mailto:hello@zenobooks.co.ke">hello@zenobooks.co.ke</a>
            </div>
          </div>
        </div>
        <p className={s.copy}>© {new Date().getFullYear()} Zeno</p>
      </footer>
    </div>
  );
}
