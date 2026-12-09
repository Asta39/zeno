import type { Metadata } from "next";
import Link from "next/link";
import { SiteShell, DEMO } from "@/components/site/SiteShell";
import s from "@/components/site/site.module.css";

export const metadata: Metadata = { title: "Page not found · Zeno", robots: { index: false } };

export default function NotFound() {
  return (
    <SiteShell>
      <section className={`${s.pageHead} ${s.wrap} ${s.statusPage}`}>
        <p className={s.eyebrow}>404</p>
        <h1 className={s.pageH1}>
          This page <span className={s.accent}>isn’t</span> here.
        </h1>
        <p className={s.pageLead}>The link may be old, or the address has a typo.</p>
        <div className={s.statusCtas}>
          <Link className={s.btn} href="/">
            Go to the homepage
          </Link>
          <Link className={s.tlink} href={DEMO} prefetch={false}>
            See it live ›
          </Link>
        </div>
      </section>
    </SiteShell>
  );
}
