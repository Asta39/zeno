# Deals from quotes, and SMS as a Marketing channel

Date: 2026-12-16 · Status: for Ian's approval

## Why

Two sidebar items, **Deals** (`/pipeline`) and **SMS Campaigns** (`/campaigns`), predate the marketing system and don't connect to it:

- **Deals** is a hand-typed board. You give it a title, a customer and a value, then change the stage from a dropdown. You can't edit or delete a deal, add notes, set an owner or set a close date. It has no link to quotes, invoices, lead sources or campaigns. "Won" means nothing until someone checks it against the books.
- **SMS Campaigns** can only send to a customer group. It has no merge fields, no promo codes and no sales results. It sends every text inside one request, so a large group can time out partway through. Follow-ups (sequences) already send SMS by a second route.

Ian wants both to connect to the marketing system and to be worth using.

## What Ian decided

- For the businesses using Zeno, **a deal is mostly a quote waiting for a yes**. So the Deals board is built from quotes. Nobody types deals in.
- The mocked-up board is right. It has five columns: New leads → Quote sent → Accepted → Won → Lost, with four headline numbers and filters for channel, campaign and owner. Every card shows the channel and campaign that brought the customer in.
- **Email and SMS stay separate sends.** SMS gets its own page in Marketing next to Email. There is no combined composer.
- Approaches: the **Deals board reads quotes and contacts live**, and **SMS sends in browser-driven batches that can be resumed** (see Approaches).

## Goals

1. Deals shows every quote's real state with no typing, and Won means invoiced.
2. Marketing can see which channels and campaigns produce quotes and won sales, not just sign-ups.
3. SMS works like Email: the same audiences, merge fields, promo codes and 14-day results.
4. A large SMS send can't die halfway through, and nobody is texted twice.
5. Deals and SMS feed each other: a quote nobody has answered can trigger a follow-up.

## Non-goals

- A combined email-and-SMS composer.
- Customers accepting quotes in the portal. This doesn't exist today, and adding it is separate work.
- Any change to how quotes and invoices post to the ledger.
- Deal-only data such as lost reasons, probabilities and custom stages.
- Changes to the portal's "Projects & Deals" page. It keeps listing the customer's existing hand-made deals. Because no new ones get created, a follow-up could later switch it to show their quotes.
- WhatsApp sending.

## Anti-goals (failure even if it works)

- The board shows a number that differs from the books, for example a Won total that isn't the invoices.
- Someone who opted out gets a marketing text, or anyone gets the same text twice.
- A second copy of quote state has to be kept in sync.
- A role without money permissions sees amounts. Keep today's rule: amounts show only with `financials` or `marketing_financials`.

## Constraints

- Free to run. Vercel's free plan may be all there is after the Pro trial: crons run once a day and functions get about 60 seconds.
- `DATABASE_URL` is the shared production database. Schema changes go in `src/db/migration.sql` (additive `IF NOT EXISTS` where possible; the three exceptions are listed under SMS) and run only with Ian's go-ahead.
- One SMS provider today: Advanta (`src/lib/sms/advanta.ts`, which uses the single `sendsms` endpoint).
- Client components must not import `@/db`. Forms use the `submitForm` helper so typed input survives a failed save.

## Approaches

**Deals: where the data comes from**

| | Option | Trade-off |
|---|---|---|
| ✅ chosen | Compute the board live from `documents` (type quote, and invoices whose `sourceDocId` points to a quote) and `contacts` | Always matches the books, with nothing to sync and no changes to the accounting actions. It can't hold deal-only fields, which is fine because none are wanted. |
| | Keep a `deals` table that mirrors each quote's state | Room for deal-only fields, but it means new writes inside the quote, convert and void actions, plus two copies of the truth. |

**SMS: getting a big send through**

| | Option | Trade-off |
|---|---|---|
| ✅ chosen | Save every recipient as `pending`, then have the page call a server action that sends the next batch, with a progress bar and **Resume** | Works on the free plan, shows progress, and a closed tab loses nothing. It needs the page open while sending. |
| | A queue drained by a per-minute cron | The free plan only runs crons daily, so sends could wait up to a day. |
| | Send in the background after the response (Next.js `after`) | About 60 seconds on the free plan, roughly 2,000 texts, and no progress shown. |

## Design: Deals (`/pipeline`, still "Deals" in the sidebar)

The columns are queries, not stored rows. Each card is one **contact** (New leads) or one **quote**.

| Column | What appears there | Card shows | Action |
|---|---|---|---|
| New leads | Customer contacts (`kind` customer or both, not archived) created in the last 30 days, with no quote or invoice yet. A contact with only a **draft** quote also appears here, with a "Draft quote QT-x" tag. | Name, when added, owner, channel/campaign | **+ Create quote**, which opens a new quote prefilled for this customer. A draft goes to "Finish and send" instead. |
| Quote sent | Quotes with status `open` that aren't past their valid-until date | Customer, number, age, amount, channel/campaign | A "No reply in N days" flag once a quote is 6 or more days old, with **Send follow-up** |
| Accepted | Quotes with status `accepted`, plus `converted` quotes whose invoice is still a draft (tagged "Invoice drafted") | Same | **Convert to invoice**, using the existing conversion; for a drafted one, **Issue invoice** opens the draft |
| Won | Invoices created from a quote (`sourceDocId` set) that have been issued (status open, partial, paid or closed, the same set the reports count), dated this month | Customer, invoice number, invoice net amount (ex-VAT `subtotalCents`, as marketing-data uses), % paid | Opens the invoice |
| Lost | Quotes `declined`, plus `open` quotes past valid-until, in the last 30 days | Same as Quote sent, faded | Opens the quote |

**Quote validity.** Quotes have no expiry date today; the editor only shows Due date for invoices and bills. Show the existing `dueDate` field on quotes as **"Valid until"**, defaulting to 30 days after the quote date. An open quote with no valid-until date never expires.

**Headline numbers** (hidden like amounts are):
- Open quotes: the sum and count of the Quote sent column.
- Won this month: the sum of the Won column.
- Quotes won in the last 90 days: of the quotes decided in the last 90 days, the share converted. Decided means converted, declined, or expired by date.
- Typical days from quote to yes: the median days from quote date to invoice date, over the last 90 days.

**Channel and campaign** come from the contact's `source` and `marketingCampaignId`. A quote's own `marketingCampaignId` overrides the contact's campaign.

**Owner and visibility.** On a quote or invoice card, the owner is the document's assignees (`documentAssignments`), which is how sales agents are credited today. On a New leads card, it's the contact's `assignedMemberId`. The board follows the org's Data Segregation setting (`canViewAllData` in `src/lib/access.ts`) exactly as the quote and invoice lists do. Someone restricted to their own work sees only quotes assigned to them and leads assigned to them. Filters apply to every column and to the headline numbers.

**Decision date.** A new nullable `decided_at` on documents is set when a quote is accepted, declined or converted (`markQuote` and the convert action). Lost's 30 days and the win rate's 90 days count from it. For an expired quote, the valid-until date is used. Quotes decided before this change have no date and fall back to the quote date.

**Send follow-up** opens a short SMS composer for that one customer. It's prefilled ("Hi {first_name}, just checking you got quote QT-0042…") and sent through the org's SMS provider. This is a service message about their own quote, and, like every SMS (see Consent), it goes to anyone who hasn't opted out. It's logged in `marketing_sends` as channel `sms` with a pointer to the quote. If the org has no SMS provider or the contact has no phone, the button explains why it can't send.

**Existing hand-made deals.** "Add deal" goes away. Open hand-made deals (any stage except won or lost) are listed in a collapsed **"Deals added by hand"** section under the board, where the stage dropdown still works so they can be closed out. The contact page's Deals tab shows that customer's quotes by board column, with old hand-made deals below them.

**Marketing gets back:** Channels and each marketing campaign page gain three numbers per channel or campaign: **quotes sent**, **KSh in open quotes** and **KSh won from quotes**. They use the same attribution as the board.

## Design: SMS (`/marketing/sms`, a new Marketing tab after Email)

- The "SMS Campaigns" sidebar item is removed. `/campaigns` redirects to `/marketing/sms`. The permission key stays `campaigns`, relabelled "SMS campaigns". The segments page's "Send them an SMS" link points to the new page.
- **List page.** Same shape as Email: drafts and sent campaigns, each showing sent, failed, skipped and results. Past campaigns stay visible because it reads the existing `campaigns` table.
- **Composer:**
  - Name.
  - Audience: everyone, a customer group, a saved segment, or the new **people with an open quote**.
  - Optional promo code and marketing campaign.
  - The message, with `{first_name}`, `{business}` and `{promo_code}`.
  - A live count of characters and parts. Merge fields count at their longest likely length, and the 30-character opt-out link is included.
  - Audience size with exclusions (opted out, no phone), and the **cost check**: "412 people × 2 parts = 824 SMS". If the org has entered a price per SMS under Settings → SMS (a new optional field), it also shows KSh.
  - **Send a test to me.**
- **Opt-out.** Each marketing text ends with a short opt-out link. Advanta can't pass "STOP" replies to Zeno. Today's `/u/<token>` link is about 55–60 characters, so add a short signed code instead, served at `/s/<code>`. The code is the contact id in base 36, a dot, and an 8-character signature (`zenobooks.co.ke/s/9ix.Ab3dE9xQ`, about 30 characters). It needs no table, because the contact id finds the org. The code opens the same opt-out page as `/u/`. The part counter includes it.
- **Sending:**
  1. "Send" claims the draft (`draft` → `sending`, so a double click can't send twice).
  2. It writes one `pending` recipient row per person, using the existing `campaign_recipients` table plus a uniqueness guard on (campaign, contact).
  3. The page then repeatedly calls `sendSmsBatchAction(id)`, which sends the next pending rows (target 20 per call), marks each `sent` or `failed`, and returns progress.
  4. Closing the tab leaves the rest `pending`, and the campaign shows **Resume**.
  5. When nothing is pending, it becomes `sent`, or `failed` if every send failed.
  6. Every send is also written to `marketing_sends` (channel `sms`) so reports see it like email.
- **Results.** The same 14-day window and logic as Email (`emailResults` in `src/lib/email-marketing.ts`): who bought, revenue, promo-code uses and opt-outs after the send. No A/B testing for SMS.
- **Follow-ups.** A new sequence trigger, **"A quote is sent"**. It enrols the quote's customer when a quote becomes `open` after the sequence is switched on. It stops when that quote is accepted, declined, converted or expires. Steps use the existing day delays, for example an SMS on day 3 and an email on day 7.
  - Enrolment is per quote. `sequence_enrollments` gains a nullable `quote_id`, and its unique index becomes (sequence, contact, quote).
  - A customer who already has an active enrolment in the same sequence isn't enrolled a second time for another open quote, so nobody gets two follow-up streams at once.
  - The next quote after that one is decided can enrol them again.

**Schema changes.** Most are additive. Three are not, and each is applied only with Ian's go-ahead:
1. `campaigns.group_id` becomes nullable. A new `audience_type` and `audience_key` are added, as on `email_campaigns`.
2. The `sequence_enrollments` unique index is replaced, as above.
3. A unique (campaign, contact) index is added to `campaign_recipients`. Before adding it, run a read-only check for existing duplicates. If there are any, make it a partial index that covers only new campaigns.

## Left to the builder

- The exact Advanta bulk endpoint and its batch size. If the bulk endpoint isn't usable, send the batch with the existing single-send call in parallel, and keep each call well under 60 seconds.
- Where the new `marketing_sends` columns go (for example `sms_campaign_id` and `quote_id`), and backfilling old SMS campaign sends into it if that's cheap.
- How the board's queries are shaped and indexed, mobile layout, and empty states.
- Whether `/campaigns` redirects in middleware or in a page.
- Repoint the dashboard's deals-by-stage widget (`src/lib/analytics.ts`, around line 368) at the new board's columns.
- Make SMS sends at-most-once: mark a row as being sent before calling the provider, so a retried batch can't send it again.
- Tests: column membership rules, headline maths, SMS part counting with merge fields, batch resume without duplicates, and quote-sent sequence enrolment and stopping.

## Consent (Ian decided: keep SMS as today)

- Every SMS (campaigns, the Send follow-up button and SMS sequence steps) skips only contacts who opted out. Contacts whose consent is `unknown` still get texts, as they do today and as `canReceive` in `src/lib/sequences.ts` already allows. Email keeps its own rule: `granted` only.
- So the composer's audience count excludes only opted-out contacts and contacts with no phone.
- A follow-up sequence on quotes will mostly reach people by SMS. Its email steps only reach contacts who agreed to marketing. The sequence editor should say so when a quote-sent sequence has email steps.

## Calls made after the builder check (Claude's, for Ian to check)

- A converted quote whose invoice is still a draft stays in Accepted, tagged "Invoice drafted". Won counts only issued invoices, so it matches the books.
- The board follows Data Segregation. On quote and invoice cards, the owner is the document's assignees.
- A new `decided_at` date on quotes drives Lost and the win rate.
- A short signed opt-out code (`/s/<id>.<sig>`, about 30 characters, no new table) replaces the 55–60-character `/u/` link in texts.
- Quote follow-up enrolment is per quote, with at most one active stream per customer.
- Three small non-additive schema changes are needed. They're listed under SMS, and each needs Ian's go-ahead before it touches the database.
