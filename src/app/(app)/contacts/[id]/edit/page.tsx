import { requirePerm } from "@/lib/guard";
import { getOrg } from "@/lib/org";
import { db, contacts, members, marketingCampaigns } from "@/db";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { listCustomerGroups, getContactGroups } from "@/lib/customer-groups";
import { PageHeader } from "@/components/ui";
import { ContactForm } from "@/components/ContactForm";

export const dynamic = "force-dynamic";

export default async function EditContactPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePerm("contacts");
  const o = await getOrg();
  const { id } = await params;
  const [c] = await db.select().from(contacts).where(and(eq(contacts.orgId, o.id), eq(contacts.id, Number(id)))).limit(1);
  if (!c) notFound();

  const [groups, memberships, staffMembers, mcRows] = await Promise.all([
    listCustomerGroups(),
    getContactGroups(c.id),
    db.select({ id: members.id, name: members.name }).from(members).where(eq(members.orgId, o.id)),
    db.select({ id: marketingCampaigns.id, name: marketingCampaigns.name, status: marketingCampaigns.status }).from(marketingCampaigns).where(eq(marketingCampaigns.orgId, o.id)),
  ]);

  return (
    <>
      <PageHeader title={`Edit ${c.displayName}`} />
      <ContactForm
        groups={groups.map((g) => ({ id: g.id, name: g.name, parentGroupId: g.parentGroupId }))}
        groupsRequired={o.customerGroupsEnabled}
        staffMembers={staffMembers}
        marketingCampaigns={mcRows.filter((m) => m.status !== "done" || m.id === c.marketingCampaignId).map((m) => ({ id: m.id, name: m.name }))}
        initial={{
          id: c.id,
          kind: c.kind,
          displayName: c.displayName,
          companyName: c.companyName,
          email: c.email,
          phone: c.phone,
          kraPin: c.kraPin,
          address: c.address,
          city: c.city,
          notes: c.notes,
          isWithholdingAgent: c.isWithholdingAgent,
          payoutDestinationType: c.payoutDestinationType,
          payoutDestination: c.payoutDestination,
          payoutAccountNumber: c.payoutAccountNumber,
          groupIds: memberships.map((m) => m.id),
          source: c.source,
          sourceDetail: c.sourceDetail,
          marketingCampaignId: c.marketingCampaignId,
          marketingConsent: c.marketingConsent,
          nextFollowUpAt: c.nextFollowUpAt,
          assignedMemberId: c.assignedMemberId,
        }}
      />
    </>
  );
}
