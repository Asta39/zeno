import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { SEQUENCE_TEMPLATES } from "@/lib/sequences";
import { marketingAccess } from "../../../shared";
import { EmailNav } from "../../shared";
import { loadEmailOptions } from "../../load";
import { sampleOptOutLink } from "@/lib/sms-marketing";
import { optOutHost } from "@/lib/sms-opt-out";
import { SequenceEditor } from "../SequenceForms";

export const dynamic = "force-dynamic";

export default async function NewSequencePage(props: { searchParams: Promise<{ template?: string }> }) {
  const sp = await props.searchParams;
  const { access } = await marketingAccess();
  const opts = await withOrg(() => loadEmailOptions(access.orgId));
  const t = SEQUENCE_TEMPLATES.find((x) => x.key === sp.template);
  // SMS steps are counted with an opt-out link as long as the real ones on this host.
  const optOutSample = sampleOptOutLink(await optOutHost());
  return (
    <>
      <PageHeader title="New follow-up" subtitle="It stays off until you turn it on." />
      <EmailNav active="/marketing/email/sequences" />
      <SequenceEditor
        business={access.orgRow.name}
        optOutSample={optOutSample}
        locked={false}
        campaigns={opts.campaigns.filter((c) => c.status !== "done")}
        promos={opts.promos}
        initial={{ name: t?.name ?? "", trigger: t?.trigger ?? "new_lead", marketingCampaignId: null, promoCodeId: null, steps: t?.steps ?? [{ channel: "sms", delayDays: 0, subject: null, body: "" }] }}
      />
    </>
  );
}
