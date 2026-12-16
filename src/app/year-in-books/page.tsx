import { redirect } from "next/navigation";
import { getAccessCached } from "@/lib/access";
import { canSeeOrgRecap, getOrgRecap, recapYear, yearInBooksEnabled, ORG_MIN_INVOICES } from "@/lib/year-in-books";
import { nairobiDateISO } from "@/lib/timezone";
import { orgStory } from "@/components/year-in-books/build-story";
import { StoryPlayer } from "@/components/year-in-books/StoryPlayer";
import { YearInBooksEmpty } from "./Empty";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The business's year: owner and admins only. Anyone else is sent to their own year. */
export default async function OrgYearInBooks() {
  const access = await getAccessCached();
  if (!access) redirect("/login");
  if (!(await yearInBooksEnabled(access.orgId))) redirect("/home");
  if (!canSeeOrgRecap(access)) redirect("/year-in-books/me");
  const year = recapYear(nairobiDateISO());
  const recap = await getOrgRecap(access.orgId, year);
  if (!recap) {
    return <YearInBooksEmpty title={`Your ${year} in Books isn't ready yet`} body={`It needs at least ${ORG_MIN_INVOICES} invoices sent in ${year}. Keep invoicing and check back.`} />;
  }
  return <StoryPlayer story={orgStory(recap, access.perms.has("financials"))} />;
}
