import { ModuleGuard } from "@/components/ModuleGuard";
import { getAccess } from "@/lib/access";
import { MarketingTabs } from "./MarketingTabs";

export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  const access = await getAccess();
  return (
    <ModuleGuard module="crm">
      <MarketingTabs canMarketing={!access || access.perms.has("marketing")} canSms={!access || access.perms.has("campaigns")} />
      {children}
    </ModuleGuard>
  );
}
