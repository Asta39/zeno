# Year in Books: a yearly recap for every organisation

A Spotify Wrapped–style recap of an organisation's year on Zeno: full-screen story cards, one big fact per card, and a summary card at the end that can be shared.

There are two recaps, built on the same player and look:

- **The org recap** ("Your 2026 in Books"): the business's year, with money figures for those allowed to see them.
- **The personal recap** ("Your 2026 at Kilele Prints"): each team member's own year in Zeno, with **no money figures at all**. See [Personal recap](#personal-recap-every-team-member).

Mockup: [`docs/mockups/year-in-books.html`](mockups/year-in-books.html). It's a standalone file: open it in a browser, tap or use the arrow keys.

## Name

We copy the *format* (story cards, a big reveal, a shareable summary), not Spotify's name, logo, font or artwork. "Wrapped" is Spotify's trademark, so the feature is called **Year in Books** (a fitting pun for accounting). In the app it reads "Your 2026 in Books".

## Who sees it and when

- **Who:** members with the `financials` permission (owner, admin, accountant). Staff without it see a reduced version: invoice counts, team and payroll-run counts, and no money figures.
- **When:** 1 December to 31 January. A glass banner on Home ("Your 2026 in Books is ready") opens the story. After January it stays reachable from Reports → Year in Books.
- **Year:** the calendar year by default. If the org has a financial-year start set in org settings, use that instead.
- **Threshold:** at least 10 posted invoices in the year. Under that, show nothing (an empty recap feels bad). A slide with no data for its fact is skipped, not shown as zero.

## Look

Modelled on the Spotify Wrapped screens Ian shared (the share card, plus six in-app screens), with Zeno yellow `#CFDC00` as the lead colour.

**Background**
- One live WebGL "heat camera" field fills the screen. It has three shapes it morphs between: drifting heat blobs with hot cores, a glowing doorway (a dark pill with a bright rim), and a plume rising from the bottom.
- Every slide sets its own shape, position and palette. Each palette is a five-stop ramp, and there are four: yellow, amber, lime and teal, all ending in Zeno yellow.
- The live values ease toward the next slide's settings, so the motion never stops and never cuts between slides.
- The bright parts always sit away from the words: on the left on desktop and at the top on phones.
- Two layers of animated film grain sit over everything.
- If WebGL isn't available, the background falls back to a static CSS gradient.

**Words, not pictures.** Like Wrapped, type carries the story. We don't make art per company, because every image would have to be generated for every organisation. Each slide is one of three kinds:

| Kind | What it shows | Slides |
|---|---|---|
| Big number | A short line, one huge number that counts up, then a sentence | Revenue, customers billed, getting paid, M-Pesa, eTIMS, team |
| Ranked list | Top five rows, each with a cover tile, name, detail and amount | Top customers, best sellers |
| Type chart | Words and simple shapes built from the data | Busiest month (12 bars with month letters), expenses (percentages as a list) |

- **Cover tiles** stand in for Spotify's playlist art. Each one is a square built from the data: the name's initials over a gradient from the slide's palette, plus grain.
  - If an item or customer has an uploaded image in Zeno, that image is used instead.
  - Colours come from a hash of the name, so a tile looks the same every year.
- **One fixed piece of art:** the business-type slide uses a single foil-pack image, the same for every organisation. It drops away and the archetype name appears in big type. This is the only generated image in the feature.

**Type.** Headlines use a wide display face (Unbounded in the mockup, standing in for Spotify's extended font). Body text uses Outfit.

**Screen furniture**
- Top left: a back button.
- Top centre: a "now playing" pill with the org name.
- Top right: a sound toggle.
- Bottom left: a "Next ↓" button.
- Bottom: a thin progress line.

**Desktop first**
- On wide screens the glow fills the left side and the words sit on the right.
- On phones the glow sits at the top and the words sit low on the screen.
- Navigation works with arrow keys, the scroll wheel, swipes, or the Next button.

## Slides

Each slide is a single sentence with one number. Order and data sources:

| # | Slide | Fact | Source |
|---|---|---|---|
| 1 | Intro | "Kilele Prints, this was your 2026 in books." | `org` |
| 2 | Revenue | "You invoiced KSh 14.2M", plus the number of invoices | `documents` (invoices, posted, in year) |
| 3 | Busiest month | 12-month bar chart that grows in, peak month called out | `documents` grouped by month |
| 4 | Top customers | #1 customer revealed big, then the top-5 list | `documents` + `contacts` |
| 5 | Getting paid | "Customers paid in 11 days on average", and the change from last year | `payments` against invoice dates |
| 6 | M-Pesa | "62% of your money came in through M-Pesa", the count, and the busiest weekday | `payments` + `mpesa_transactions` |
| 7 | Best sellers | Top 5 items by revenue | `document_lines` + `items` |
| 8 | Where it went | Biggest expense category and its share | `journal_lines` on expense accounts |
| 9 | KRA-ready | "412 invoices signed for eTIMS, 0 rejected" | `documents` eTIMS fields |
| 10 | Team | "12 payroll runs, 15 people paid on time" | `payroll_runs`, `payslips` |
| 11 | Your business type | One archetype from four (below) | derived |
| 12 | Summary | Shareable card: 5 stats + archetype + Zeno mark | all of the above |

**Archetypes** (slide 11), picked by the strongest signal:

- **The Swift Collector**: average days-to-paid under 14.
- **The Steady Climber**: revenue rose in 8 or more months of 12.
- **The Big-Ticket Closer**: the top 10% of invoices bring in more than half the revenue.
- **The Tidy Bookkeeper**: no uncategorised bank lines at year end, and every month reconciled.
- **Fallback:** The Steady Climber.

## Personal recap: every team member

Every member with a Zeno login gets their own recap: what *they* did this year.

Mockup: [`docs/mockups/year-in-books-me.html`](mockups/year-in-books-me.html). It uses the same story player, backgrounds, grain and type as the org recap.

**The rule: no money.** No KSh figures anywhere: not invoice values, not expense-claim amounts, not salary. Only counts, times, days and names. That makes it safe for anyone to see and to share, and it keeps the recap about the person's work, not their pay.

**Who gets one**
- Every active member who did something in Zeno on at least **20 days** of the year. Below that, there isn't enough to say, so they get no recap.
- Employees who are on payroll but have no Zeno login don't get one; there's nothing they did in the app to show.
- The org owner gets both recaps: the org one and their own.

**Privacy**
- A personal recap is visible **only to that person**. Owners and admins can't open someone else's. It's a gift to the person, not a performance review.
- **No comparisons with colleagues:** no "top 10% most active", no team leaderboard. Comparing people's activity turns a nice moment into surveillance.
- Leave is shown only if the person took some, and it's worded as a good thing ("Rest counts"). It's left off the share card.

**Slides**

| # | Slide | Fact (example) | Source |
|---|---|---|---|
| 1 | Intro | "Wanjiru, here's your 2026 at Kilele Prints" | `members`, `org` |
| 2 | Showing up | "You worked in Zeno on 214 days" | distinct days across the sources below |
| 3 | Things done | "You got 2,140 things done", then the split: invoices, bills, payments, bank lines | `org_audit_log` by `actor_member_id` (+ documents, see gaps) |
| 4 | Your corner | "You lived in Invoices", plus a top-5 list of the modules you used most, with cover tiles | `org_audit_log.module` |
| 5 | Your rhythm | "Your power hour was 10am. Tuesdays were yours." | timestamps of your actions, in Nairobi time |
| 6 | Streak | "Your longest run: 23 working days in a row" | distinct active days |
| 7 | Customers you served | "You raised invoices for 41 different customers", and the one you worked with most | documents you created → `contacts` |
| 8 | On the clock | "1,612 hours clocked. Earliest start: 6:52am" | `time_shifts` by `member_id` |
| 9 | Asked Zeno | "You asked Zeno 186 questions" | `ai_messages` (role `user`) by `member_id` |
| 10 | Time off | "You took 18 days off. Rest counts." (skipped if none) | `leave_requests` approved |
| 11 | Your work style | One archetype (below), shown blurred until tapped | derived |
| 12 | Summary | Share card: 4 counts, the archetype, the org name | all of the above |

As with the org recap, a slide with no data is skipped, never shown as zero.

**Work-style archetypes** (slide 11), picked by the strongest signal:

- **The Early Bird**: half or more of your actions happen before 9am.
- **The Night Owl**: a quarter or more happen after 6pm.
- **The Closer**: invoices and quotes make up most of what you do.
- **The Fixer**: banking work (categorising, matching, reconciling) leads.
- **The Steady Hand**: active on 80% or more of working days.
- **Fallback:** The Steady Hand.

**Data gaps to close first.** These matter for next year more than for this one:
- Invoices, bills and quotes record their creator by **name** (`documents.created_by_name`), not by member. Names change, and two staff can share one. **Add `created_by_member_id`** to `documents` and fill it from now on. For 2026, match by name, and leave out names that match more than one member.
- The audit log already covers documents (create, update, issue, void, delete, convert, through `DOC_MODULE`) and payments. The gap was banking: categorising bank lines wasn't logged. It is now (one row per line, bulk included), so "bank lines matched" only counts from this build onward.
- `ai_messages.member_id` is null for the owner. Treat null as the owner when building the owner's personal recap.

**How it fits the build**
- `src/lib/year-in-books.ts` gets a second entry point, `personalYear(orgId, memberId, year)`, returning a `PersonalRecap` type that has **no money fields at all**, so nothing can leak by mistake.
- The same `year_reviews` cache gets a `member_id` column (null for the org recap). The key becomes `(org_id, member_id, year)`.
- The route `/year-in-books/me` checks that the member is the signed-in user. The org recap stays at `/year-in-books`.
- The Home banner shows "Your 2026 is ready" to everyone who has a personal recap, and the org recap alongside it for those with `financials`.
- The share card uses the same PNG export, with `?kind=personal`. There are no amounts to hide, so there's no "Hide amounts" toggle.

## Sharing

- The summary card exports as a 1080×1920 PNG (story size) and a 1080×1080 PNG (feed size). They are rendered server-side with `ImageResponse`, the same way the app already builds `opengraph-image`.
- **"Hide amounts" toggle, on by default for sharing:** the share card swaps KSh figures for counts and percentages. Businesses shouldn't leak revenue by accident.
- Share sheet: Web Share API on phones, and Download plus Copy link on desktop. The link opens a public page showing the share card only, never the org's data. It can be revoked.

## How it's built

1. **`src/lib/year-in-books.ts`:** one `yearInBooks(orgId, year)` that runs the queries above in parallel and returns a typed `Recap`. Wrap every Postgres count and sum in `Number()`.
2. **Cache:** store the result in a new `year_reviews` table (`org_id`, `year`, `recap jsonb`, `computed_at`). Compute it on first open and refresh it nightly in December through the existing cron. That keeps one heavy query from slowing Home.
3. **`/year-in-books` route** (in the `(app)` group, `requirePerm("financials")` or the reduced version): a client `StoryPlayer` with tap zones, hold-to-pause, arrow keys, swipe, auto-advance at 6s, and `prefers-reduced-motion` (no auto-advance, fades only).
4. **`/api/year-in-books/card`:** the PNG export, taking `?size=story|square&hide=1`.
5. **Home banner + Reports entry.**
6. **Admin:** a feature flag (`feature_flags`) so it can be switched on for a few orgs first.

## Phases

- **v1 (this December):** org slides 1–5, 6, 11, 12; personal slides 1–6, 8, 9, 11, 12; the PNG export; the Home banner. Before building: add `created_by_member_id` to documents, and log invoice and bill events.
- **v2:** org best sellers, expenses, eTIMS and team slides; personal "customers you served" and time-off slides; the public share link; the comparison with last year.
- **Later:** a per-customer version ("Your year with Kilele Prints") sent through the client portal.

## Open questions for Ian

1. Is "Year in Books" the name, or do you want another?
2. Calendar year for everyone, or each org's financial year?
3. Should "Hide amounts" be on by default for shares (recommended), or off?
4. Personal recap: is "only that person can see it" right, or should owners be able to view their team's recaps too? (Recommended: only the person.)
5. Personal recap: show time off, or leave it out entirely?

**Who sees what (decided 2026-12-11).** The business recap is for the owner and admins only: the Home banner shows them both buttons, and the Reports link appears only for them. Every other member sees one button, "See your year", for their own recap; opening `/year-in-books` sends them to `/year-in-books/me`, and the org share card returns 404 for them.
