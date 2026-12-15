import { requirePerm } from "@/lib/guard";
import { listCampaigns, listCampaignGroups, listMarketingCampaignOptions } from "@/lib/campaigns";
import { PageHeader } from "@/components/ui";
import { CampaignsClient } from "./CampaignsClient";

export const dynamic = "force-dynamic";

export default async function CampaignsPage() {
  await requirePerm("campaigns");
  const [campaigns, groups, mcs] = await Promise.all([listCampaigns(), listCampaignGroups(), listMarketingCampaignOptions()]);

  return (
    <>
      <PageHeader
        title="SMS Campaigns"
        subtitle="Send a bulk SMS to everyone in a customer group. Contacts who opted out are always skipped."
      />
      <CampaignsClient
        groups={groups}
        marketingCampaigns={mcs.filter((m) => m.status !== "done").map((m) => ({ id: m.id, name: m.name }))}
        campaignNames={Object.fromEntries(mcs.map((m) => [m.id, m.name]))}
        campaigns={campaigns.map((c) => ({
          id: c.id,
          name: c.name,
          message: c.message,
          status: c.status,
          recipientCount: c.recipientCount,
          successCount: c.successCount,
          failureCount: c.failureCount,
          optedOutCount: c.optedOutCount,
          marketingCampaignId: c.marketingCampaignId,
          createdAt: c.createdAt,
        }))}
      />
    </>
  );
}
