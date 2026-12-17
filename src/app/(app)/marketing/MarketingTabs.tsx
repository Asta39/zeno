"use client";

import { usePathname } from "next/navigation";
import { GlassTabs } from "@/components/GlassTabs";

const TABS = [
  { href: "/marketing", label: "Overview", icon: "trending-up" },
  { href: "/marketing/campaigns", label: "Campaigns", icon: "megaphone" },
  { href: "/marketing/social", label: "Social", icon: "image" },
  { href: "/marketing/leads", label: "Leads", icon: "funnel" },
  { href: "/marketing/email", label: "Email", icon: "mail" },
  { href: "/marketing/sms", label: "SMS", icon: "chat" },
  { href: "/marketing/promo-codes", label: "Promo codes", icon: "tag" },
  { href: "/marketing/segments", label: "Segments", icon: "users" },
  { href: "/marketing/channels", label: "Channels", icon: "chart-line" },
  { href: "/marketing/kpis", label: "KPIs", icon: "chart-bar" },
] as const;

/** SMS has its own `campaigns` permission; every other tab needs `marketing`. */
export function MarketingTabs({ canMarketing, canSms }: { canMarketing: boolean; canSms: boolean }) {
  const pathname = usePathname();
  const tabs = TABS.filter((t) => (t.href === "/marketing/sms" ? canSms : canMarketing));
  if (tabs.length < 2) return null;
  return (
    <GlassTabs
      label="Marketing sections"
      tabs={tabs.map((t) => ({
        ...t,
        active: t.href === "/marketing" ? pathname === "/marketing" : pathname.startsWith(t.href),
      }))}
    />
  );
}
