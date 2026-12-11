import Link from "next/link";
import { AppIcon, type AppIconName } from "@/components/AppIcon";

export type GlassTab = { href: string; label: string; icon: AppIconName; active?: boolean };

/**
 * Frost-glass tab strip: one floating pill track, each tab a small app icon
 * plus label. The active tab is a raised white pill; the rest stay quiet and
 * lift on hover. Scrolls sideways on narrow screens instead of wrapping.
 */
export function GlassTabs({ tabs, label = "Sections" }: { tabs: GlassTab[]; label?: string }) {
  return (
    <nav aria-label={label} className="mb-5 -mx-1 px-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <ul
        className="card fg-rise inline-flex items-center gap-1 p-1.5 min-w-max"
        style={{ borderRadius: 999 }}
      >
        {tabs.map((t) => (
          <li key={t.href}>
            <Link
              href={t.href}
              aria-current={t.active ? "page" : undefined}
              className={`group flex items-center gap-2 rounded-full pl-1.5 pr-3.5 py-1.5 text-[13px] whitespace-nowrap transition-all duration-200 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent-500)] ${
                t.active
                  ? "bg-white text-[var(--color-ink-900)] font-medium shadow-[0_1px_2px_rgba(20,20,24,.08),0_4px_14px_-4px_rgba(20,20,24,.14),inset_0_0_0_.5px_rgba(20,20,24,.06)]"
                  : "text-[var(--color-ink-600)] hover:text-[var(--color-ink-900)] hover:bg-[rgba(20,20,24,.04)]"
              }`}
            >
              <AppIcon name={t.icon} size={22} />
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
