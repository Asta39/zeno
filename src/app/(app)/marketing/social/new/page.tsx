import Link from "next/link";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { marketingAccess } from "../../shared";
import { SocialNav, loadSocialOptions } from "../shared";
import { PostForm } from "../PostForm";

export const dynamic = "force-dynamic";

export default async function NewPostPage(props: { searchParams: Promise<{ date?: string }> }) {
  const sp = await props.searchParams;
  const { access } = await marketingAccess();
  const opts = await withOrg(() => loadSocialOptions(access.orgId));
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date! : null;
  const activeAccounts = opts.accounts.filter((a) => !a.archived);
  return (
    <>
      <PageHeader title="New post" subtitle="Start with an idea; add the caption and assets when you're ready." />
      <SocialNav active="/marketing/social" />
      <PostForm
        options={opts}
        initial={{
          accountId: activeAccounts.length === 1 ? activeAccounts[0].id : null,
          title: "", format: null, pillarId: null, caption: null, link: null, assetIds: [],
          marketingCampaignId: null, assigneeMemberId: access.memberId, planDate: date, planTime: null, paid: false,
        }}
      />
      <p className="text-[12px] text-[var(--color-ink-400)] mt-3"><Link href="/marketing/social" className="hover:underline">← Back to the calendar</Link></p>
    </>
  );
}
