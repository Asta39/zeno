import Image from "next/image";
import Link from "next/link";
import { NavMenu } from "./NavMenu";
import { siteFontVars } from "./site-fonts";
import s from "./site.module.css";

/** The demo entry is a route handler that signs the visitor in and
 *  redirects, so link to it with a plain <a>: a client-side <Link>
 *  navigation can drop the new session and leave the visitor stuck. */
export const DEMO = "/demo";
export const TRIAL = "/signup";

/** Pill header, footer, fonts and tokens shared by every public page:
 *  homepage, module pages, pricing, compare, legal, 404. */
export function SiteShell({ children }: { children: React.ReactNode }) {
  const sections = [
    { href: "/features/accounting", label: "Accounting" },
    { href: "/features/crm", label: "CRM" },
    { href: "/features/payroll", label: "Payroll" },
    { href: "/pricing", label: "Pricing" },
  ];

  return (
    <div className={`${s.site} ${siteFontVars}`}>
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
            {sections.map((l) => (
              <Link key={l.href} href={l.href}>
                {l.label}
              </Link>
            ))}
          </nav>
          <div className={s.navRight}>
            <Link href="/login" className={s.navLogin}>
              Log in
            </Link>
            <a className={`${s.btn} ${s.btnSm}`} href={DEMO}>
              See it live
            </a>
            <NavMenu links={[...sections, { href: "/login", label: "Log in" }]} />
          </div>
        </div>
      </header>

      <main id="main">{children}</main>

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
              {sections.map((l) => (
                <Link key={l.href} href={l.href}>
                  {l.label}
                </Link>
              ))}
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
