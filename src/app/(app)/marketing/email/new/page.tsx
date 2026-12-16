import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { SEGMENTS } from "@/lib/marketing-data";
import { marketingAccess } from "../../shared";
import { EmailNav, DomainBanner } from "../shared";
import { EmailEditor } from "../EmailForms";
import { loadEmailOptions } from "../load";

export const dynamic = "force-dynamic";

export default async function NewEmailPage(props: { searchParams: Promise<{ segment?: string; promo?: string }> }) {
  const sp = await props.searchParams;
  const { access } = await marketingAccess();
  const opts = await withOrg(() => loadEmailOptions(access.orgId));
  const segment = sp.segment === "win_back" || SEGMENTS.some((s) => s.key === sp.segment) ? sp.segment! : null;
  const promoId = Number(sp.promo) || null;
  return (
    <>
      <PageHeader title="New email" />
      <EmailNav active="/marketing/email" />
      <DomainBanner status={access.orgRow.emailDomainStatus} domain={access.orgRow.emailDomain} />
      <EmailEditor
        initial={{ name: "", subject: "", subjectB: null, body: "", audienceType: segment ? "segment" : "all", audienceKey: segment, marketingCampaignId: null, promoCodeId: opts.promos.some((p) => p.id === promoId) ? promoId : null }}
        groups={opts.groups}
        segments={SEGMENTS}
        campaigns={opts.campaigns.filter((c) => c.status !== "done")}
        promos={opts.promos}
        businessName={access.orgRow.name}
        canSend={false}
      />
    </>
  );
}
