# Deals from Quotes and SMS in Marketing: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild Deals as a board read live from quotes, invoices and contacts, with each card attributed to a marketing channel. Move SMS campaigns into Marketing, working like Email (audiences, merge fields, promo codes, results) and sending in resumable batches.

**Architecture:** Pure logic lives in small tested modules:
- `deals-board.ts`: column rules and headline numbers.
- `sms-marketing.ts`: counting SMS parts, cost, and the opt-out suffix.
- `sequences.ts`: quote-sent enrolment.

Database loaders and server actions wrap them. Deals has no stored state of its own. SMS sends claim `pending` recipient rows in batches of 20, driven by the page.

**Tech Stack:** Next.js 15.5 App Router, React 19, Drizzle ORM, Supabase Postgres, `node:test` via `tsx --test`, Advanta SMS.

**Spec:** `docs/superpowers/specs/2026-12-16-deals-and-sms-design.md`

## Global Constraints

- `DATABASE_URL` is the shared production database. `npm run db:push` runs **only after Ian says yes to that exact migration**. Never run `npm run build`, which pushes. Use `npx tsc --noEmit` and `npx next build` (with the dev server stopped).
- Migrations go in `src/db/migration.sql`: `IF NOT EXISTS`, RLS enabled on any new table. The only non-additive changes allowed are the three named in Task 8.
- Money is BIGINT cents. Board and report amounts are the KES ex-VAT `subtotalCents`.
- Amounts show only with `financials` or `marketing_financials` permission, or when `getAccess()` returns null. This is today's `showAmounts` rule.
- The board follows `canViewAllData(access)`. Restricted users see only documents in `documentAssignments` for `access.memberId`, and leads whose `assignedMemberId` is theirs.
- Every SMS, whether campaign, follow-up or sequence step, skips only `marketingConsent === "opted_out"` and contacts with no valid phone (`normalizeKePhone`). Email stays `granted`-only.
- Client components must not import `@/db`, `crypto` or modules that do. Forms use `submitForm` (`src/lib/form-submit.ts`).
- Server actions return `{error?: undefined} & T | {error: string}`, use `withOrg`, and call `assertNotDemoGuest` before writes. The demo org never sends SMS (`getOrgSmsConfig` already returns null for it).
- Commits: conventional style, author `Ian Love <174248760+Asta39@users.noreply.github.com>`, **no Co-Authored-By or Claude credit lines**. Never commit `docs/DESIGN.md`, the untracked `docs/*.md`, `.superpowers/` or `zenobooks.co.ke-audit/`.
- Constants: `NUDGE_DAYS = 6`, `LEAD_WINDOW_DAYS = 30`, `LOST_WINDOW_DAYS = 30`, `DECIDED_WINDOW_DAYS = 90`, `DEFAULT_VALID_DAYS = 30`, `SMS_BATCH = 20`, `RESULT_WINDOW_DAYS = 14` (already exists).

## Review Focus

1. **A quote converted to an invoice that was later voided.** The card must not count as Won. It shows in Lost tagged "Invoice voided". The test is in Task 1.
2. **Texts with emoji or non-GSM characters** (curly quotes, ñ, emoji). These count as UCS-2: 70 characters for one part, 67 per part after that. The cost line must reflect that. The test is in Task 7.
3. **Two tabs pressing Send or Resume on the same SMS campaign.** No recipient may be texted twice. Batch claiming moves rows from `pending` to `sending` with a single `UPDATE … RETURNING`. Covered by the test of `campaignStatusAfterBatch` in Task 10 and the two-tab browser check in Task 14.
4. **A foreign-currency quote.** The card and totals use the KES `subtotalCents`, never the foreign price. The test is in Task 1.
5. **Contacts with badly formatted phones** (`0712 345 678`, `+254…`, landlines). Valid ones are normalised and invalid ones counted as "no phone", never sent. The test is in Task 9.

---

## Part A: Deals

### Task 1: Board logic (pure)

**Files:**
- Create: `src/lib/deals-board.ts`
- Test: `src/lib/__tests__/deals-board.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const NUDGE_DAYS = 6, LEAD_WINDOW_DAYS = 30, LOST_WINDOW_DAYS = 30, DECIDED_WINDOW_DAYS = 90, DEFAULT_VALID_DAYS = 30;
  export type Column = "leads" | "sent" | "accepted" | "won" | "lost";
  export interface BoardInvoice { id: number; number: string; status: string; date: string; netCents: number; totalCents: number; paidCents: number }
  export interface BoardQuote { id: number; number: string; contactId: number; contactName: string; date: string; validUntil: string | null;
    status: string; decidedAt: string | null; netCents: number; campaignId: number | null; ownerIds: number[]; invoice: BoardInvoice | null }
  export interface BoardLead { contactId: number; name: string; createdAt: string; ownerId: number | null; source: string | null;
    campaignId: number | null; hasInvoice: boolean; quotes: { id: number; number: string; status: string }[] }
  export interface Attribution { source: string | null; campaignId: number | null }
  export interface BoardFilters { source?: string; campaignId?: number; ownerId?: number }
  export type Tag = "invoice_drafted" | "invoice_voided" | "expired" | "draft_quote" | null;
  export function quoteColumn(q: BoardQuote, today: string): { column: Exclude<Column, "leads">; tag: Tag } | null;
  export function isNewLead(l: BoardLead, today: string): boolean;
  export function needsNudge(q: BoardQuote, today: string): number | null; // days without reply, or null
  export function attribution(q: BoardQuote, contact: Attribution): Attribution; // quote campaign overrides contact's
  export function headline(quotes: BoardQuote[], today: string): { openCents: number; openCount: number; wonThisMonthCents: number; winRate: number | null; medianDaysToYes: number | null };
  export function defaultValidUntil(date: string): string; // date + DEFAULT_VALID_DAYS
  ```

- [ ] **Step 1: Write the failing tests**
  In `deals-board.test.ts`, build quotes with a helper `q(overrides)`. Today is `2026-12-16`.
  - `quoteColumn`:
    - `open` with validUntil `2026-12-20` → `{column:"sent", tag:null}`.
    - `open` with validUntil `2026-12-10` and date `2026-11-20` → `lost`/`expired`.
    - The same quote with validUntil `2026-10-01` → `null` (older than 30 days).
    - `open` with no validUntil, dated 2025 → `sent`.
    - `accepted` → `accepted`.
    - `converted` with an invoice whose status is `draft` → `accepted`/`invoice_drafted`.
    - `converted` with invoice `open` dated `2026-12-03` → `won`. The same with an invoice dated `2026-11-28` → `null` (not this month).
    - `converted` with invoice `void` → `lost`/`invoice_voided`.
    - `declined` with decidedAt `2026-12-01` → `lost`. The same with decidedAt `2026-10-01` → `null`.
    - `declined` with decidedAt null and date `2026-12-05` → `lost` (falls back to the quote date).
    - `draft` → `null`.
  - `isNewLead`:
    - createdAt `2026-12-10`, no quotes, no invoice → true.
    - With an `open` quote → false.
    - With only a `draft` quote → true.
    - createdAt `2026-11-01` → false.
    - `hasInvoice` → false.
  - `needsNudge`: an `open` quote dated `2026-12-10` → 6. Dated `2026-12-11` → null. An `accepted` quote → null.
  - `attribution`: a quote's campaignId 7 with the contact's 3 → 7. A quote's null → 3. The source always comes from the contact.
  - `headline`:
    - openCents and openCount sum only the `sent` column.
    - wonThisMonthCents sums `invoice.netCents` of the `won` column.
    - Over 3 converted, 1 declined and 1 expired, all decided in the last 90 days, winRate is `0.6`.
    - With no decided quotes, winRate is `null`.
    - medianDaysToYes is the median of the days from quote date to invoice date for converted quotes with issued invoices. Inputs of 4, 10 and 20 days give `10`.
    - A converted quote whose invoice is `void` counts as lost in winRate.
  - Foreign-currency case: `netCents` is passed through unchanged (the loader passes KES `subtotalCents`). Assert that `headline` sums exactly the given `netCents`.
  - `defaultValidUntil("2026-12-16") === "2027-01-15"`.

- [ ] **Step 2: Run the tests and confirm they fail**
  Run: `npx tsx --test src/lib/__tests__/deals-board.test.ts`
  Expected: FAIL, because the module isn't found.

- [ ] **Step 3: Implement `src/lib/deals-board.ts`**
  No imports from `@/db`.
  - Issued invoice statuses are `open | partial | paid | closed`.
  - The date a decision counts from is `decidedAt ?? date`. For an expired quote it is `validUntil`.

- [ ] **Step 4: Run the tests and confirm they pass**
  Run: `npx tsx --test src/lib/__tests__/deals-board.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit**: `feat: deals board rules built from quotes`

### Task 2: Quote decision date, valid-until, and send-log columns (schema)

**Files:**
- Modify: `src/db/schema.ts`. On `documents`, add `decidedAt: text("decided_at")`. On `marketingSends`, add `smsCampaignId: integer("sms_campaign_id")` and `quoteId: integer("quote_id")`.
- Modify: `src/db/migration.sql`. Use `ALTER TABLE … ADD COLUMN IF NOT EXISTS` for the same three columns, and add `CREATE INDEX IF NOT EXISTS idx_marketing_sends_sms_campaign ON marketing_sends(org_id, sms_campaign_id)`.
- Modify: `src/lib/actions.ts`. `_markQuote` sets `decidedAt: nowISO()`. The final `status: "converted"` update in `_convertQuoteToInvoiceInner` also sets `decidedAt`.
- Modify: `src/components/DocumentEditor.tsx` (around line 496):
  - Show the date input for `type === "quote"` too, labelled **"Valid until"**.
  - When creating a new quote with no initial `dueDate`, default to `defaultValidUntil(date)` from Task 1, and keep it following the quote date until the user edits it.
- Test: `src/lib/__tests__/quote-conversion.test.ts`. Add assertions that after `convertQuoteToInvoice` the quote's `decidedAt` is non-null, and after `markQuote(id,"declined")` too.

**Interfaces:**
- Consumes: `defaultValidUntil` (Task 1).
- Produces: `documents.decidedAt`, `marketingSends.smsCampaignId`, `marketingSends.quoteId`.

- [ ] **Step 1: Add the failing assertions to `quote-conversion.test.ts`** (org 33, contact 102, as the file already uses).
- [ ] **Step 2: Edit `schema.ts` and `migration.sql`, then stop and ask Ian:** "Apply the Deals migration (3 new columns, 1 index) to the production database?" Run `npm run db:push` only on his yes.
- [ ] **Step 3: Implement the `_markQuote`, convert and `DocumentEditor` changes.**
- [ ] **Step 4: Run** `npx tsx --test src/lib/__tests__/quote-conversion.test.ts && npx tsc --noEmit`. Expected: PASS, with no type errors.
- [ ] **Step 5: Commit**: `feat: record when a quote is decided; quotes get a valid-until date`

### Task 3: Board loader and the Deals page

**Files:**
- Create: `src/lib/deals-data.ts` (server only)
- Rewrite: `src/app/(app)/pipeline/page.tsx`
- Create: `src/app/(app)/pipeline/BoardFilters.tsx` (client; channel, campaign and owner selects that push `?source=&campaign=&owner=`)
- Modify: `src/lib/actions.ts`. Keep `moveDealStage` and remove `saveDeal`'s create path from the UI. Leave the function in place for the org backup and import code.

**Interfaces:**
- Consumes: Task 1 types and functions.
- Produces:
  ```ts
  export interface BoardData { leads: (BoardLead & Attribution)[]; quotes: (BoardQuote & { attribution: Attribution; tag: Tag; column: Exclude<Column,"leads"> })[];
    headline: ReturnType<typeof headline>; handDeals: { id: number; title: string; contactName: string | null; stage: string; amountCents: number }[];
    options: { sources: string[]; campaigns: { id: number; name: string }[]; owners: { id: number; name: string }[] } }
  export async function loadBoard(filters: BoardFilters, today: string): Promise<BoardData>;
  ```

- [ ] **Step 1: Implement `loadBoard`.** It runs four queries in parallel inside `withOrg`:
  1. Quotes (`type='quote'`, `isTemplate=false`, not void) whose status is in `open, accepted, converted, declined`, joined to the contact. Each quote's invoice comes via `documents.sourceDocId = quote.id` with `type='invoice'`.
  2. `documentAssignments` for those quotes, giving `ownerIds`.
  3. Customer contacts created within `LEAD_WINDOW_DAYS`, each with their quotes and a `hasInvoice` flag.
  4. Open hand-made `deals` (stage not `won` or `lost`).

  Then:
  - Apply segregation: when `!canViewAllData(access)`, keep only quotes whose `ownerIds` include `access.memberId`, and leads whose `ownerId` is `access.memberId`.
  - Apply the filters through `attribution`.
  - Compute `headline` over the filtered quotes.
  - Use `subtotalCents` for `netCents`. The `totalCents` and `paidCents` fields feed the % paid.
- [ ] **Step 2: Rewrite the page** to match the approved mockup (`.superpowers/brainstorm/1778-1797423810/content/deals-board-v2.html`):
  - Headline tiles (hidden without amount permission), then the filters, then five columns, horizontally scrollable on mobile.
  - **New leads** cards link "+ Create quote" to `/sales/quotes/new?contactId=<id>`. With a draft quote they show "Finish and send" instead, linking to the draft.
  - **Quote sent** cards show the "No reply in N days" flag and a **Send follow-up** button (wired in Task 5; render it disabled until then).
  - **Accepted** cards have "Convert to invoice", which calls the existing `convertQuoteToInvoice` server action and then `redirect` to the invoice. "Invoice drafted" cards have "Issue invoice", which links to the draft.
  - **Won** cards link to the invoice. **Lost** cards are faded and show their tag.
  - Below the columns, a collapsed `<details>` titled **"Deals added by hand"**, with the existing stage `<select>` and `move` action, shown only when `handDeals.length > 0`.
  - Check that `/sales/quotes/new` honours `?contactId`. If it doesn't, add that to `src/app/(app)/sales/quotes/new/page.tsx` by passing `initialData.contactId`.
- [ ] **Step 3: Verify.** Run `npx tsc --noEmit`, then open `/pipeline` on the dev server (`preview_start` on the existing dev config) as the Evoq tech org:
  - Columns render.
  - A filter narrows them.
  - A restricted-role login (if one exists in the Evoq team) shows only assigned quotes.
- [ ] **Step 4: Commit**: `feat: Deals board read live from quotes, leads and invoices`

### Task 4: The contact Deals tab and the analytics widget

**Files:**
- Modify: `src/app/(app)/contacts/[id]/page.tsx` (the Deals tab, around lines 165 and 430–450)
- Modify: `src/lib/analytics.ts` (`pipelineByStage`, around line 366) and its use in `src/app/(app)/analytics/page.tsx:99`

**Interfaces:**
- Consumes: `loadBoard` (Task 3). Add `contactId?: number` to `BoardFilters` and honour it in the loader.

- [ ] **Step 1: The contact Deals tab** lists `loadBoard({ contactId }, today)` quotes as rows: number, column label, amount (if allowed), date. Old hand-made deals for that contact follow. The empty-state link says "Create a quote →" and points to `/sales/quotes/new?contactId=…`.
- [ ] **Step 2: `pipelineByStage()`** returns `{ stage: Column; count; valueCents }[]` from `loadBoard({}, today)`, covering the sent, accepted, won and lost columns. Keep the return shape the analytics page reads, and update its stage labels to the board's column names.
- [ ] **Step 3: Verify.** `npx tsc --noEmit`, then open a contact with quotes and `/analytics`.
- [ ] **Step 4: Commit**: `feat: contact page and analytics read deals from quotes`

### Task 5: Send follow-up for an unanswered quote

**Files:**
- Create: `src/lib/deal-actions.ts` (`"use server"`)
- Create: `src/app/(app)/pipeline/FollowUpButton.tsx` (client)
- Modify: `src/app/(app)/pipeline/page.tsx` (render `FollowUpButton` on nudged cards)

**Interfaces:**
- Consumes: `applyMerge` and `firstName` (`src/lib/email-marketing.ts`), `getOrgSmsConfig`, `sendSms` and `normalizeKePhone` (`src/lib/sms`), and `marketingSends.quoteId` (Task 2).
- Produces:
  ```ts
  export async function quoteFollowUpDefaults(quoteId: number): Promise<{ error?: undefined; text: string; to: string | null; reason: string | null } | { error: string }>;
  export async function sendQuoteFollowUpAction(quoteId: number, text: string): Promise<{ error?: undefined; ok: true } | { error: string }>;
  ```
  - The default text is exactly: `Hi {first_name}, just checking you got quote {quote_number} from {business}. Any questions, reply here or call us.`
  - `reason` is `"SMS isn't set up"`, `"No phone number"` or `"They opted out"`.

- [ ] **Step 1: Implement both actions.**
  - Require the `pipeline` permission and segregation access to the quote.
  - Use `assertNotDemoGuest`.
  - Limit the text to 320 characters.
  - Log a `marketing_sends` row with `channel:"sms"`, `quoteId`, `contactId`, status, and `providerId`.
  - Write an audit log line.
  - No opt-out link: it's a service message.
- [ ] **Step 2: Build `FollowUpButton`.** It opens an inline textarea prefilled from the defaults with a part counter, uses `submitForm` and keeps the text on error. When `reason` is set, the button is disabled with the reason as its title.
- [ ] **Step 3: Verify.** `npx tsc --noEmit`, then in the browser open the follow-up on a 6-day-old quote and check the prefilled text. **Do not press Send against a real customer.** Use a test contact with Ian's own number only if he asks.
- [ ] **Step 4: Commit**: `feat: send a follow-up SMS on a quote with no reply`

### Task 6: Quotes in Channels and campaign results

**Files:**
- Modify: `src/lib/marketing-data.ts`:
  - Add `quotes: MkQuote[]` to `MarketingData`, loaded in `loadMarketingData`.
  - Extend `campaignResults` with `quotesSent`, `openQuoteCents` and `wonFromQuotesCents`.
  - In the `sends` loader, exclude rows whose `smsCampaignId` is set, because SMS campaigns are already counted in `data.sms`.
- Modify: `src/lib/channels.ts` (`ChannelRow` gets `quotesSent`, `openQuoteCents`, `wonFromQuotesCents`)
- Modify: `src/app/(app)/marketing/channels/page.tsx` and `src/app/(app)/marketing/campaigns/[id]/page.tsx` (show the three numbers, hiding amounts as today)
- Test: `src/lib/__tests__/deals-marketing.test.ts`

**Interfaces:**
- Produces: `export interface MkQuote { id: number; contactId: number; date: string; status: string; netCents: number; campaignId: number | null; validUntil: string | null; invoice: { status: string; date: string; netCents: number } | null }`
- Rules:
  - `quotesSent` counts quotes dated in range whose status isn't `draft`.
  - `openQuoteCents` is the "sent" column value as of `range.to`, using `quoteColumn` from Task 1.
  - `wonFromQuotesCents` sums issued invoices from quotes, dated in range.
  - Attribution is the quote's campaign, else the contact's (channel is always the contact's `source`).

- [ ] **Step 1: Write the failing tests.**
  - `channelReport` on a two-contact fixture (Instagram, Referral) with quotes in each assigns the three numbers to the right channel.
  - `campaignResults` credits a quote's own `campaignId` over its contact's.
- [ ] **Step 2: Run them:** `npx tsx --test src/lib/__tests__/deals-marketing.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Existing `marketing-phase2.test.ts` fixtures need `quotes: []` added.
- [ ] **Step 4: Run** `npm test && npx tsc --noEmit`. Expected: all pass.
- [ ] **Step 5: Commit**: `feat: channels and campaigns show quotes and sales won from quotes`

---

## Part B: SMS

### Task 7: SMS text helpers and the short opt-out code (pure)

**Files:**
- Create: `src/lib/sms-marketing.ts` (pure, client-safe)
- Modify: `src/lib/unsubscribe-token.ts` (add the short code; server only)
- Test: `src/lib/__tests__/sms-marketing.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function isGsm7(text: string): boolean;
  export function smsParts(text: string): number; // GSM-7: 160 / 153; otherwise UCS-2: 70 / 67; "" → 0
  export function worstCase(body: string, v: { business: string; promoCode: string | null }): string; // {first_name} → "Christopher" (11 chars)
  export function withOptOut(text: string, link: string): string; // `${text}\nOpt out: ${link}`
  export const OPT_OUT_PLACEHOLDER = "zenobooks.co.ke/s/zzzzz.AAAAAAAA"; // for counting before real links exist
  export function costLine(people: number, parts: number, pricePerSmsCents: number | null): { sms: number; cents: number | null };
  // unsubscribe-token.ts
  export function signShortOptOut(contactId: number, secret: string): string; // `${contactId.toString(36)}.${sig8}`
  export function verifyShortOptOut(code: string, secret: string): number | null; // contactId
  ```
  - The short code's signature is HMAC-SHA256 with the key `optout:${secret}` over the base-36 id, base64url, first 8 characters. Verify with `timingSafeEqual`.

- [ ] **Step 1: Write the failing tests.**
  - `smsParts`: `"a".repeat(160)` → 1, 161 → 2, 306 → 2, 307 → 3.
  - A 70-character string containing `"😀"` → 1 part (the emoji counts as 2 UTF-16 units, so the string length is 70). 71 → 2.
  - Curly quotes `“hi”` → not GSM.
  - `worstCase("Hi {first_name}", …)` has length 14.
  - `withOptOut` adds exactly `"\nOpt out: "` plus the link.
  - `costLine(412, 2, 80)` → `{sms:824, cents:65920}`. A null price gives null cents.
  - `verifyShortOptOut(signShortOptOut(12345,"s"),"s") === 12345`. A tampered code → null. A wrong secret → null. `"abc"` → null.
- [ ] **Step 2: Run them:** `npx tsx --test src/lib/__tests__/sms-marketing.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Move the existing `smsParts` out of `src/app/(app)/campaigns/CampaignsClient.tsx` into this module.
- [ ] **Step 4: Run the tests again.** Expected: PASS.
- [ ] **Step 5: Commit**: `feat: SMS part counting, cost line and short opt-out codes`

### Task 8: SMS schema

**Files:**
- Modify: `src/db/schema.ts` and `src/db/migration.sql`:
  1. `campaigns`: make `group_id` nullable (`ALTER COLUMN group_id DROP NOT NULL`). Add `audience_type text NOT NULL DEFAULT 'group'`, `audience_key text`, `promo_code_id integer` and `price_per_sms_cents bigint`. The last one snapshots the price at send time.
  2. `campaign_recipients`: add `contact_name text`. Recipient status can now be `pending | sending | sent | failed | unknown`. Add a unique index on `(campaign_id, contact_id)`. **First run a read-only duplicate check:** `select campaign_id, contact_id, count(*) from campaign_recipients group by 1,2 having count(*)>1`. If any rows come back, make it a partial index: `WHERE campaign_id > <current max id>`.
  3. `sequence_enrollments`: add `quote_id integer`. Drop `idx_sequence_enrollments_unique` and create `idx_sequence_enrollments_unique_v2 ON (sequence_id, contact_id, coalesce(quote_id, 0))`.
  4. `sms_settings`: add `price_per_sms_cents bigint`.

- [ ] **Step 1: Run the read-only duplicate check** through a scratch `.mts` script (absolute import of `node_modules/postgres/src/index.js`) and record the result.
- [ ] **Step 2: Edit `schema.ts` and `migration.sql`.** In `src/lib/sequence-runner.ts`, change the enrolment `onConflictDoNothing` target to match the new index. Use `onConflictDoNothing()` with no target, so any unique conflict is ignored.
- [ ] **Step 3: Stop and ask Ian:** "Apply the SMS migration to production? It makes the SMS group optional, adds audience and price columns, adds a duplicate guard on SMS recipients, and replaces the follow-up enrolment index." Run `npm run db:push` only on his yes.
- [ ] **Step 4: Run** `npx tsc --noEmit && npm test`. Expected: pass.
- [ ] **Step 5: Commit**: `feat: schema for SMS audiences, resumable sends and per-quote follow-ups`

### Task 9: The SMS audience loader

**Files:**
- Modify: `src/lib/marketing-mailer.ts`. Extract `audienceContactIds(orgId, type, key): Promise<number[] | null>` from `loadAudience`, covering the group and segment branches. `loadAudience` keeps its behaviour.
- Create: `src/lib/sms-audience.ts` (server only)
- Test: `src/lib/__tests__/sms-marketing.test.ts` (pure part)

**Interfaces:**
- Produces:
  ```ts
  export type SmsAudienceType = "all" | "group" | "segment" | "open_quote";
  export interface SmsRecipient { contactId: number; name: string; phone: string } // phone normalised 2547…/2541…
  export function textable(rows: { id: number; name: string; phone: string | null; consent: string }[]): { recipients: SmsRecipient[]; optedOut: number; noPhone: number }; // in sms-marketing.ts (pure; uses normalizeKePhone logic copied as a pure function or imported if client-safe)
  export async function loadSmsAudience(orgId: number, type: SmsAudienceType, key: string | null): Promise<{ recipients: SmsRecipient[]; optedOut: number; noPhone: number }>;
  ```
  - `open_quote` means customers with at least one quote in the board's "sent" column, using `quoteColumn` from Task 1 with today's date.
  - Phone numbers are deduplicated: one text per number.

- [ ] **Step 1: Write the failing `textable` tests:**
  - `"0712 345 678"` → `254712345678`.
  - `"+254 112 345678"` → `254112345678`.
  - `"020 1234567"` → noPhone.
  - `opted_out` → optedOut.
  - `unknown` consent → included.
  - Two contacts sharing one phone → one recipient.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.** `normalizeKePhone` lives in `src/lib/sms/index.ts`, which imports `@/db`. Move it to `src/lib/sms/phone.ts` (pure) and re-export it from `index.ts`.
- [ ] **Step 4: Run** `npm test && npx tsc --noEmit`. Expected: pass.
- [ ] **Step 5: Commit**: `feat: SMS audiences: everyone, group, segment or open quotes`

### Task 10: SMS campaign actions with batched, resumable sending

**Files:**
- Create: `src/lib/sms-campaign-actions.ts` (`"use server"`)
- Modify: `src/lib/campaigns.ts` (remove `createCampaignAction` and `sendCampaignAction` once the UI no longer uses them; keep the list helpers if they're still used)
- Test: `src/lib/__tests__/sms-marketing.test.ts` (pure status helper)

**Interfaces:**
- Consumes: Tasks 7, 8 and 9.
- Produces:
  ```ts
  export interface SmsCampaignInput { name: string; message: string; audienceType: SmsAudienceType; audienceKey: string | null; marketingCampaignId: number | null; promoCodeId: number | null }
  export async function saveSmsCampaignAction(input: SmsCampaignInput, id?: number): Promise<Result<{ id: number }>>;
  export async function deleteSmsDraftAction(id: number): Promise<Result>;
  export async function smsAudienceCountAction(type: SmsAudienceType, key: string | null): Promise<Result<{ count: number; optedOut: number; noPhone: number; pricePerSmsCents: number | null }>>;
  export async function sendTestSmsAction(input: SmsCampaignInput): Promise<Result<{ to: string }>>; // to the signed-in member's phone
  export async function startSmsCampaignAction(id: number): Promise<Result<{ total: number }>>;
  export async function sendSmsBatchAction(id: number): Promise<Result<{ sent: number; failed: number; pending: number; status: string }>>;
  // in sms-marketing.ts (pure):
  export function campaignStatusAfterBatch(c: { pending: number; sending: number; sent: number; failed: number; unknown: number }): "sending" | "sent" | "failed";
  ```
- How sending works:
  - **Start.** Claim the draft with `update campaigns set status='sending' where status='draft' returning`. Snapshot the price. Insert one `pending` recipient row per audience member. Recipients are fixed at start.
  - **Each batch:**
    1. Rows stuck in `sending` for more than 5 minutes become `unknown`, which is never retried.
    2. Claim up to `SMS_BATCH` rows: `update … set status='sending' where id in (select id … where status='pending' order by id limit 20 for update skip locked) returning`.
    3. Send them with `Promise.all`. The text is `withOptOut(applyMerge(message, {name, business, promoCode}), `${host}/s/${signShortOptOut(contactId, secret)}`)`. `secret` is the same secret `/u/` uses. `host` is `appOrigin()` without the `https://`.
    4. Mark each row `sent` or `failed`, and insert `marketing_sends` rows (`channel:"sms"`, `smsCampaignId`).
    5. Update the counts. When no `pending` or `sending` rows are left, set the final status with `campaignStatusAfterBatch`.
- Validation:
  - Name and message are required.
  - The message is at most 3 parts after `worstCase` plus the opt-out.
  - `{promo_code}` requires a promo code (reuse `unfilledFields`).
  - An empty audience → `"Nobody in this audience can be texted"`.
- Permission is `campaigns` for every action, plus `assertNotDemoGuest`. The demo org gets `"SMS isn't set up"`.

- [ ] **Step 1: Write the failing `campaignStatusAfterBatch` tests:**
  - Pending rows left → `sending`.
  - Nothing left, 3 sent and 1 failed → `sent`.
  - 0 sent, 2 failed and 1 unknown → `failed`.
  - 0 sent and 2 unknown → `sent`. Unknown rows may have been delivered, so this isn't a failure.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement the pure helper and the actions.**
- [ ] **Step 4: Run** `npm test && npx tsc --noEmit`. Expected: pass.
- [ ] **Step 5: Commit**: `feat: SMS campaigns send in resumable batches of 20`

### Task 11: The SMS pages in Marketing

**Files:**
- Create: `src/app/(app)/marketing/sms/page.tsx` (list), `new/page.tsx`, `[id]/page.tsx` (edit a draft, or progress and results once sent), `SmsEditor.tsx` (client), `SendProgress.tsx` (client)
- Modify:
  - `src/app/(app)/marketing/MarketingTabs.tsx`: add `{ href: "/marketing/sms", label: "SMS", icon: "megaphone" }` after Email.
  - `src/components/Sidebar.tsx`: remove the `/campaigns` item.
  - `src/app/(app)/campaigns/page.tsx`: replace with `redirect("/marketing/sms")`. Move `CampaignsClient.tsx` to the bin with `trash`.
  - `src/app/(app)/marketing/segments/SaveSegmentButton.tsx:32`: change the link to `/marketing/sms/new?audience=segment&key=<key>`.
  - `src/lib/access.ts:21`: relabel it `"SMS campaigns (Marketing → SMS)"`.
  - `revalidatePath("/campaigns")` calls in `marketing-actions.ts` and `campaigns.ts` become `/marketing/sms`.
  - `src/app/(app)/settings/sms/SmsSettingsForm.tsx` and `actions.ts`: add an optional field **"Price per SMS (KSh)"**, saved as `price_per_sms_cents`.
- Test: `src/lib/__tests__/nav.test.ts`. If it asserts the sidebar items, update it so `/campaigns` is gone.

**Interfaces:**
- Consumes: Task 10 actions, Task 7 helpers, `emailResults` (`src/lib/email-marketing.ts`), and `audienceLabel` (`src/app/(app)/marketing/email/shared.tsx`; extend it with the `open_quote` label "People with an open quote").

- [ ] **Step 1: Build the editor.**
  - Fields: name, audience (radio for all / group / segment / open quote, plus a select for the key), marketing campaign, promo code, and message with merge-field chips.
  - A live line: `"{chars} characters · {parts} SMS per person (includes the opt-out link)"`.
  - An audience line: `"{count} people · {optedOut} opted out · {noPhone} without a phone"`.
  - A cost line: `"{count} × {parts} = {sms} SMS"`, plus `" ≈ KSh {x}"` when a price is set.
  - Buttons: **Save draft**, **Send a test to me**, **Send**. Send confirms first with the cost line.
  - Uses `submitForm`, so typed input survives an error.
- [ ] **Step 2: Build `SendProgress`.** It loops on `sendSmsBatchAction` while `status === "sending"` and shows "Sent 140 of 412". It has a **Resume** button when the page loads with status `sending`. It must not auto-resume on load, so two tabs don't race.
- [ ] **Step 3: Build the `[id]` results** for sent campaigns. Use `emailResults` over `marketing_sends` rows for this `smsCampaignId` (or `campaign_recipients` for old campaigns), the org's invoices and opt-outs. Show buyers, revenue (if allowed), promo uses and opt-outs, plus a recipient table with status and error.
- [ ] **Step 4: Build the list page.** Rows show name, status pill, audience label, sent/failed/skipped, and buyers and revenue once 14 days have passed (or "so far" before that). Old group-only campaigns show as `audience_type='group'`.
- [ ] **Step 5: Run** `npx tsc --noEmit && npm test`. Then in the browser:
  - `/campaigns` redirects.
  - The tab appears.
  - The counter matches `smsParts` for an emoji message.
  - Saving a draft with an error keeps the text.
- [ ] **Step 6: Commit**: `feat: SMS moves into Marketing with audiences, cost check and results`

### Task 12: The `/s/<code>` opt-out route

**Files:**
- Create: `src/app/s/[code]/page.tsx`. It verifies with `verifyShortOptOut`, looks up the contact (and so the org), and renders the same opt-out UI as `src/app/u/[token]/page.tsx`. Reuse its `UnsubscribeButton` and action by passing a full `/u/` token minted server-side.
- Modify: `src/lib/supabase/middleware.ts`: add `"/s/"` to `PUBLIC_PATHS`.
- Modify: `src/middleware.ts:32`: add `path.startsWith("/s/")` to the 60-per-minute public rate-limit group.

- [ ] **Step 1: Implement.** A bad code shows the same "This link isn't valid" page as `/u/`.
- [ ] **Step 2: Verify in the browser.**
  - A code minted for a test contact through a scratch script shows the page, and opting out sets `marketing_consent='opted_out'`.
  - A tampered code shows the invalid page.
  - Restore the test contact's consent afterwards.
- [ ] **Step 3: Commit**: `feat: short opt-out links for marketing texts`

### Task 13: The "A quote is sent" follow-up trigger

**Files:**
- Modify: `src/lib/sequences.ts`:
  - Add `{ key: "quote_sent", label: "A quote is sent", hint: "Their quote is sent after you turn this on. They leave once it's accepted, declined, invoiced or expires.", stopsOnPurchase: false }`.
  - Add the pure `quoteJoins` and `quoteStillOpen`.
- Modify: `src/lib/sequence-runner.ts`:
  - For `quote_sent` sequences, load quote facts, enrol through `quoteJoins` with `quoteId`, and leave when `!quoteStillOpen`.
  - Don't count these quote facts as the `lastInvoice` purchase stop.
- Modify: the sequence editor under `src/app/(app)/marketing/email/sequences/`. When the trigger is `quote_sent` and a step is email, show: "Email steps only reach customers who agreed to marketing email. Most quote follow-ups go out by SMS."
- Test: `src/lib/__tests__/sms-marketing.test.ts` (or a new `quote-sequence.test.ts`)

**Interfaces:**
- Produces:
  ```ts
  export interface QuoteFacts { id: number; contactId: number; date: string; status: string; validUntil: string | null }
  export function quoteJoins(activatedAt: string, today: string, quotes: QuoteFacts[], activeContactIds: Set<number>): { contactId: number; quoteId: number }[];
  export function quoteStillOpen(q: QuoteFacts | undefined, today: string): boolean; // status "open" and (no validUntil or validUntil >= today)
  ```
  - `quoteJoins` takes `open` quotes dated on or after `activatedAt.slice(0,10)` that are still open, and skips contacts in `activeContactIds`. When a contact has several open quotes, it picks the oldest, so there's one per contact.

- [ ] **Step 1: Write the failing tests:**
  - A quote dated before activation → no join.
  - Two open quotes for one contact → one join, the oldest.
  - A contact already active → none.
  - `quoteStillOpen` is false for `accepted`, `converted`, `declined`, past validUntil, and undefined.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement the trigger, the runner branch and the editor warning.**
- [ ] **Step 4: Run** `npm test && npx tsc --noEmit`. Expected: pass.
- [ ] **Step 5: Commit**: `feat: follow-ups can start when a quote is sent`

### Task 14: Whole-branch verification

- [ ] **Step 1:** Run `npm test` and `npx tsc --noEmit`. Expected: all pass.
- [ ] **Step 2:** Stop the dev server, run `npx next build` (not `npm run build`), then restart the dev server. Expected: the build succeeds.
- [ ] **Step 3: Browser pass on the Evoq tech org (org 1):**
  - `/pipeline`: the columns, tiles, filters and "Deals added by hand".
  - A contact's Deals tab, and `/analytics`.
  - Channels and a campaign page show the quote numbers.
  - `/marketing/sms`: create a draft with emoji and check the part count.
  - Check the two-tab rule: open the same sending campaign in two tabs, and confirm only an explicit Resume sends.
  - **No real SMS sends** without Ian's say-so. Test sending only to a number Ian gives.
- [ ] **Step 4:** Delete any test data created, in one transaction, and list what was removed.
- [ ] **Step 5:** Report to Ian. Then push and open the PR only on his go-ahead.
