"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import s from "./site.module.css";

/** Privacy / Terms toggle at the top of the legal pages. */
export function LegalSwitch() {
  const path = usePathname();
  return (
    <nav className={s.legalSwitch} aria-label="Legal">
      <Link href="/privacy" aria-current={path === "/privacy" ? "page" : undefined}>
        Privacy
      </Link>
      <Link href="/terms" aria-current={path === "/terms" ? "page" : undefined}>
        Terms
      </Link>
    </nav>
  );
}
