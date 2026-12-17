import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { SEGMENTS } from "@/lib/marketing-data";
import { getOrgSmsConfig } from "@/lib/sms";
import type { SmsAudienceType } from "@/lib/sms-audience";
import { loadEmailOptions } from "../../email/load";
import { smsAccess, SmsSetupBanner } from "../shared";
import { SmsEditor } from "../SmsEditor";

export const dynamic = "force-dynamic";

/** `?audience=segment&key=win_back`, `?audience=group&key=12` or `?audience=open_quote` preselect who it goes to; `?promo=<id>` a promo code. */
export default async function NewSmsPage(props: { searchParams: Promise<{ audience?: string; key?: string; promo?: string }> }) {
  const sp = await props.searchParams;
  const { access, money } = await smsAccess();
  const { opts, canSend } = await withOrg(async () => {
    const [opts, cfg] = await Promise.all([loadEmailOptions(access.orgId), getOrgSmsConfig(access.orgId)]);
    return { opts, canSend: !!cfg };
  });

  let audienceType: SmsAudienceType = "all";
  let audienceKey: string | null = null;
  if (sp.audience === "segment" && (sp.key === "win_back" || SEGMENTS.some((s) => s.key === sp.key))) { audienceType = "segment"; audienceKey = sp.key!; }
  else if (sp.audience === "group" && opts.groups.some((g) => String(g.id) === sp.key)) { audienceType = "group"; audienceKey = sp.key!; }
  else if (sp.audience === "open_quote") audienceType = "open_quote";
  const promoId = Number(sp.promo) || null;

  return (
    <>
      <PageHeader title="New SMS" />
      {!canSend && <SmsSetupBanner canSettings={access.perms.has("settings")} />}
      <SmsEditor
        initial={{ name: "", message: "", audienceType, audienceKey, marketingCampaignId: null, promoCodeId: opts.promos.some((p) => p.id === promoId) ? promoId : null }}
        groups={opts.groups}
        segments={SEGMENTS}
        campaigns={opts.campaigns.filter((c) => c.status !== "done")}
        promos={opts.promos}
        businessName={access.orgRow.name}
        canSend={canSend}
        showPrice={money}
      />
    </>
  );
}
