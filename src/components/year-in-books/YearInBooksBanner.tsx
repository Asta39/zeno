import Link from "next/link";
import { inRecapSeason, recapYear, yearInBooksEnabled } from "@/lib/year-in-books";
import { nairobiDateISO } from "@/lib/timezone";
import { BannerField } from "./BannerField";

/** Home banner, 1 December to 31 January, when Year in Books is on for the org.
 *  showBusiness (owner and admins): both the business's year and their own.
 *  Everyone else: only their own year. */
export async function YearInBooksBanner({ orgId, showBusiness }: { orgId: number; showBusiness: boolean }) {
  const today = nairobiDateISO();
  if (!inRecapSeason(today) || !(await yearInBooksEnabled(orgId))) return null;
  const year = recapYear(today);
  return (
    <div
      className="relative mb-5 overflow-hidden rounded-[28px] px-6 py-5 text-[#CFDC00] sm:px-8 sm:py-9 sm:flex sm:items-center sm:justify-between sm:gap-6"
      style={{ background: "#0B0B08" }}
    >
      <BannerField />
      <div className="relative">
        <p className="text-[13px] font-semibold opacity-80">Year in Books</p>
        <p className="mt-1 text-[22px] font-bold leading-tight tracking-tight">Your {year} is ready.</p>
        <p className="mt-1 text-[14px] text-white/70">
          {showBusiness ? "The business\u2019s year, and yours." : "Your year at work, just for you."} Takes about a minute.
        </p>
      </div>
      <div className="relative mt-4 flex shrink-0 gap-2 sm:mt-0">
        {showBusiness ? (
          <>
            <Link href="/year-in-books" className="whitespace-nowrap rounded-full bg-[#F4F1E6] px-5 py-2.5 text-[14px] font-bold text-[#111] transition-transform active:scale-95">
              Play the year
            </Link>
            <Link href="/year-in-books/me" className="whitespace-nowrap rounded-full bg-white/10 px-5 py-2.5 text-[14px] font-bold text-white backdrop-blur transition-transform active:scale-95">
              Just mine
            </Link>
          </>
        ) : (
          <Link href="/year-in-books/me" className="whitespace-nowrap rounded-full bg-[#F4F1E6] px-5 py-2.5 text-[14px] font-bold text-[#111] transition-transform active:scale-95">
            See your year
          </Link>
        )}
      </div>
    </div>
  );
}
