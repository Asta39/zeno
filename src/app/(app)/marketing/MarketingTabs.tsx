"use client";

import { usePathname } from "next/navigation";
import { GlassTabs } from "@/components/GlassTabs";

const TABS = [
  { href: "/marketing", label: "Overview", icon: "trending-up" },
  { href: "/marketing/campaigns", label: "Campaigns", icon: "megaphone" },
  { href: "/marketing/social", label: "Social", icon: "image" },
  { href: "/marketing/leads", label: "Leads", icon: "funnel" },
  { href: "/marketing/email", label: "Email", icon: "mail" },
  { href: "/marketing/promo-codes", label: "Promo codes", icon: "tag" },
  { href: "/marketing/segments", label: "Segments", icon: "users" },
  { href: "/marketing/channels", label: "Channels", icon: "chart-line" },
  { href: "/marketing/kpis", label: "KPIs", icon: "chart-bar" },
] as const;

export function MarketingTabs() {
  const pathname = usePathname();
  return (
    <GlassTabs
      label="Marketing sections"
      tabs={TABS.map((t) => ({
        ...t,
        active: t.href === "/marketing" ? pathname === "/marketing" : pathname.startsWith(t.href),
      }))}
    />
  );
}
