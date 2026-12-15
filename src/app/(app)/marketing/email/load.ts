import { db, customerGroups, marketingCampaigns, promoCodes } from "@/db";
import { and, desc, eq } from "drizzle-orm";

/** Pickers for the email editor: groups, open campaigns, active promo codes. */
export async function loadEmailOptions(orgId: number) {
  const [groups, campaigns, promos] = await Promise.all([
    db.select({ id: customerGroups.id, name: customerGroups.name }).from(customerGroups).where(eq(customerGroups.orgId, orgId)).orderBy(customerGroups.name),
    db.select({ id: marketingCampaigns.id, name: marketingCampaigns.name, status: marketingCampaigns.status }).from(marketingCampaigns).where(eq(marketingCampaigns.orgId, orgId)).orderBy(desc(marketingCampaigns.id)),
    db.select({ id: promoCodes.id, code: promoCodes.code }).from(promoCodes).where(and(eq(promoCodes.orgId, orgId), eq(promoCodes.active, true))).orderBy(promoCodes.code),
  ]);
  return { groups, campaigns, promos };
}
