import { withOrg } from "@/lib/org";
import { PageHeader } from "@/components/ui";
import { marketingAccess } from "../../shared";
import { SocialNav, loadSocialOptions, accountLabel } from "../shared";
import { ImportForm } from "./ImportForm";

export const dynamic = "force-dynamic";

export default async function ImportResultsPage() {
  const { access } = await marketingAccess();
  const opts = await withOrg(() => loadSocialOptions(access.orgId));
  return (
    <>
      <PageHeader title="Import results" subtitle="Bring in reach, likes, comments and more for many posts at once." />
      <SocialNav active="/marketing/social/import" />
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
        <ImportForm accounts={opts.accounts.filter((a) => !a.archived).map((a) => ({ id: a.id, label: accountLabel(a) }))} />
        <div className="card p-5 text-[12.5px] text-[var(--color-ink-600)] space-y-3">
          <div>
            <div className="font-semibold text-[var(--color-ink-900)] mb-1">Instagram and Facebook</div>
            Meta Business Suite → Insights → Content → choose the date range → Export data → CSV.
          </div>
          <div>
            <div className="font-semibold text-[var(--color-ink-900)] mb-1">TikTok</div>
            TikTok Studio → Analytics → Content → Download data (CSV).
          </div>
          <p className="text-[11.5px] text-[var(--color-ink-400)]">Posts are matched by their link first, then by account and posting time. Importing the same file again updates the numbers; it doesn't duplicate posts.</p>
        </div>
      </div>
    </>
  );
}
