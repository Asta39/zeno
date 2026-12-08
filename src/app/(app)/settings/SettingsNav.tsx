"use client";

import { useEffect, useState } from "react";
import { AppIcon, type AppIconName } from "@/components/AppIcon";

export const SETTINGS_SECTIONS: { id: string; label: string; icon: AppIconName }[] = [
  { id: "identity", label: "Business identity", icon: "house" },
  { id: "contact", label: "Contact details", icon: "phone" },
  { id: "security", label: "Security & access", icon: "shield" },
  { id: "approvals", label: "Approvals & workflow", icon: "user-cog" },
  { id: "tax", label: "Tax & numbering", icon: "receipt" },
  { id: "documents", label: "Documents", icon: "file-pen" },
];

/** Sticky index of the settings form; highlights the section in view. */
export function SettingsNav() {
  const [active, setActive] = useState(SETTINGS_SECTIONS[0].id);

  useEffect(() => {
    const els = SETTINGS_SECTIONS.map((s) => document.getElementById(s.id)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "-20% 0px -60% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <nav aria-label="Settings sections" className="card p-2">
      <ul className="space-y-0.5">
        {SETTINGS_SECTIONS.map((s) => {
          const on = s.id === active;
          return (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                aria-current={on ? "true" : undefined}
                onClick={() => setActive(s.id)}
                className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] transition-colors ${
                  on ? "bg-[rgba(20,20,24,.06)] text-[var(--color-ink-900)]" : "text-[var(--color-ink-600)] hover:bg-[rgba(20,20,24,.035)]"
                }`}
              >
                <AppIcon name={s.icon} size={22} />
                {s.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
