import { redirect } from "next/navigation";
import { getAccessCached } from "@/lib/access";
import { getPersonalRecap, personName, recapYear, yearInBooksEnabled, PERSONAL_MIN_ACTIVE_DAYS } from "@/lib/year-in-books";
import { nairobiDateISO } from "@/lib/timezone";
import { personalStory } from "@/components/year-in-books/build-story";
import { StoryPlayer } from "@/components/year-in-books/StoryPlayer";
import { YearInBooksEmpty } from "../Empty";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** One person's year. Always the signed-in person's own: there is no id in
 *  the URL, so nobody can open a colleague's. */
export default async function PersonalYearInBooks() {
  const access = await getAccessCached();
  if (!access) redirect("/login");
  if (!(await yearInBooksEnabled(access.orgId))) redirect("/home");
  const year = recapYear(nairobiDateISO());
  if (!access.isOwner && access.memberId === null) redirect("/home");
  const recap = await getPersonalRecap(access.orgId, access.isOwner ? null : access.memberId, await personName(access), year);
  if (!recap) {
    return <YearInBooksEmpty title={`Your ${year} isn't ready yet`} body={`It needs at least ${PERSONAL_MIN_ACTIVE_DAYS} days of work in Zeno this year. Check back soon.`} />;
  }
  return <StoryPlayer story={personalStory(recap)} />;
}
