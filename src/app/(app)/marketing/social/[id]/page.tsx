import Link from "next/link";
import { notFound } from "next/navigation";
import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { db, socialPosts, members } from "@/db";
import { and, eq } from "drizzle-orm";
import { todayISO } from "@/lib/money";
import { statusLabel } from "@/lib/social";
import { marketingAccess } from "../../shared";
import { SocialNav, loadSocialOptions, accountLabel } from "../shared";
import { PostForm } from "../PostForm";
import { StatusPanel, MetricsPanel, PostMoreActions } from "../PostPanels";

export const dynamic = "force-dynamic";

export default async function PostPage(props: { params: Promise<{ id: string }> }) {
  const { id: raw } = await props.params;
  const id = Number(raw);
  if (!Number.isInteger(id)) notFound();
  const { access } = await marketingAccess();
  const { post, opts, approver } = await withOrg(async () => {
    const [post] = await db.select().from(socialPosts).where(and(eq(socialPosts.orgId, access.orgId), eq(socialPosts.id, id)));
    if (!post) return { post: null, opts: null, approver: null };
    const opts = await loadSocialOptions(access.orgId);
    const [approver] = post.approvedByMemberId
      ? await db.select({ name: members.name, email: members.email }).from(members).where(and(eq(members.orgId, access.orgId), eq(members.id, post.approvedByMemberId)))
      : [];
    return { post, opts, approver };
  });
  if (!post || !opts) notFound();
  const canApprove = access.isOwner || access.perms.has("marketing_approve");
  const approvedBy = post.approvedByMemberId ? (approver?.name || approver?.email || "a team member") : post.approvedAt ? "the owner" : null;
  const assetIds: number[] = post.assetIds ? JSON.parse(post.assetIds) : [];

  return (
    <>
      <PageHeader title={post.title} subtitle={`${statusLabel(post.status)}${post.postedAt ? ` · went out ${post.postedAt.replace("T", " ")}` : post.planDate ? ` · planned for ${post.planDate}${post.planTime ? ` ${post.planTime}` : ""}` : ""}`} />
      <SocialNav active="/marketing/social" />
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-5 items-start">
        <div className="space-y-5">
          <PostForm
            options={opts}
            locked={(post.status === "approved" || post.status === "scheduled") && !canApprove}
            initial={{
              id: post.id, accountId: post.accountId, title: post.title, format: post.format, pillarId: post.pillarId,
              caption: post.caption, link: post.link, assetIds, marketingCampaignId: post.marketingCampaignId,
              assigneeMemberId: post.assigneeMemberId, planDate: post.planDate, planTime: post.planTime, paid: post.paid,
            }}
          />
          {post.status === "posted" && (
            <MetricsPanel
              id={post.id}
              updatedAt={post.metricsUpdatedAt}
              initial={{ reach: post.reach, impressions: post.impressions, views: post.views, likes: post.likes, comments: post.comments, shares: post.shares, saves: post.saves, profileVisits: post.profileVisits, linkClicks: post.linkClicks, messages: post.messages, leads: post.leads }}
            />
          )}
        </div>
        <div className="space-y-5">
          <StatusPanel id={post.id} status={post.status} canApprove={canApprove} reviewNote={post.reviewNote} approvedBy={approvedBy} today={todayISO()} planDate={post.planDate} planTime={post.planTime} />
          {post.postUrl && (
            <div className="card p-4 text-[13px]">
              <div className="text-[12px] text-[var(--color-ink-500)] mb-1">Live post</div>
              <a href={post.postUrl} target="_blank" rel="noopener noreferrer" className="underline break-all">{post.postUrl}</a>
            </div>
          )}
          <PostMoreActions
            id={post.id}
            accounts={opts.accounts.filter((a) => !a.archived && a.id !== post.accountId).map((a) => ({ id: a.id, label: accountLabel(a) }))}
            canDelete={post.status !== "posted" || canApprove}
          />
        </div>
      </div>
      <p className="text-[12px] text-[var(--color-ink-400)] mt-4"><Link href={`/marketing/social?month=${(post.postedAt ?? post.planDate ?? todayISO()).slice(0, 7)}`} className="hover:underline">← Back to the calendar</Link></p>
    </>
  );
}
