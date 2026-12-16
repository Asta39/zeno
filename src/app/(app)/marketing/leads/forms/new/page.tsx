import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { loadSocialOptions } from "../../../social/shared";
import { marketingAccess } from "../../../shared";
import { LeadsNav } from "../../shared";
import { LeadFormEditor } from "../../LeadForms";

export const dynamic = "force-dynamic";

export default async function NewLeadFormPage() {
  const { access } = await marketingAccess();
  const opts = await withOrg(() => loadSocialOptions(access.orgId));
  return (
    <>
      <PageHeader title="New form" subtitle="Keep it short: every extra question loses some sign-ups." />
      <LeadsNav active="/marketing/leads" />
      <LeadFormEditor
        campaigns={opts.campaigns.filter((c) => c.status !== "done").map((c) => ({ id: c.id, name: c.name }))}
        team={opts.team}
        initial={{ title: "", slug: null, intro: null, askEmail: true, requireEmail: false, askCompany: false, askMessage: true, askSource: true, consentText: null, thankYou: null, marketingCampaignId: null, assignMemberId: null }}
      />
    </>
  );
}
