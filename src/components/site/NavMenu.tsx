"use client";

import { useEffect, useRef, useState } from "react";
import s from "./site.module.css";

const LINKS = [
  { href: "#accounting", label: "Accounting" },
  { href: "#crm", label: "CRM" },
  { href: "#payroll", label: "Payroll" },
  { href: "#pricing", label: "Pricing" },
  { href: "/login", label: "Log in" },
];

/** Phone and small-tablet menu inside the pill header (hidden from 900px up,
 *  where the links sit in the pill itself). */
export function NavMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <div ref={root} className={s.menuRoot}>
      <button
        type="button"
        className={s.menuBtn}
        aria-expanded={open}
        aria-controls="site-menu"
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={`${s.burger} ${open ? s.burgerOpen : ""}`} aria-hidden>
          <i />
          <i />
        </span>
      </button>
      <nav id="site-menu" aria-label="Menu" className={`${s.menuPanel} ${open ? s.menuPanelOpen : ""}`} hidden={!open}>
        {LINKS.map((l) => (
          <a key={l.href} href={l.href} onClick={() => setOpen(false)}>
            {l.label}
          </a>
        ))}
      </nav>
    </div>
  );
}
