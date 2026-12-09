import Image from "next/image";
import Link from "next/link";
import { Outfit, Geist, Instrument_Serif } from "next/font/google";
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

export const DEMO = "/demo";
export const TRIAL = "/signup";

/** Pill header, footer, fonts and tokens shared by every public page
 *  (homepage, /vs/competitors, /privacy, /terms). On the homepage the
 *  section links are in-page anchors; elsewhere they point back to "/". */
export function SiteShell({ children, home = false }: { children: React.ReactNode; home?: boolean }) {
  const base = home ? "" : "/";
  const sections = [
    { href: `${base}#accounting`, label: "Accounting" },
    { href: `${base}#crm`, label: "CRM" },
    { href: `${base}#payroll`, label: "Payroll" },
    { href: `${base}#pricing`, label: "Pricing" },
  ];

  return (
    <div className={`${s.site} ${display.variable} ${sans.variable} ${accent.variable}`}>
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
              <a key={l.href} href={l.href}>
                {l.label}
              </a>
            ))}
          </nav>
          <div className={s.navRight}>
            <Link href="/login" className={s.navLogin}>
              Log in
            </Link>
            <Link className={`${s.btn} ${s.btnSm}`} href={DEMO} prefetch={false}>
              See it live
            </Link>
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
                <a key={l.href} href={l.href}>
                  {l.label}
                </a>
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
