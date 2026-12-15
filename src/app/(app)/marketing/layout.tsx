import { ModuleGuard } from "@/components/ModuleGuard";
import { MarketingTabs } from "./MarketingTabs";

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <ModuleGuard module="crm">
      <MarketingTabs />
      {children}
    </ModuleGuard>
  );
}
