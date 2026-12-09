# Demo Sandbox: design (approved by Ian 2026-12-08)

Goal: anyone clicks **See it live** on zenobooks.co.ke, lands in a real Zeno company in under 3 seconds, with no signup. A guided tour takes them from Quote to Invoice to M-Pesa prompt to Paid. They can't break it, and nothing leaves the system.

Rules come from DESIGN.md "Demo guest rules" (Phase 7). This doc is the engineering plan. Code facts were checked on 2026-12-08.

## 1. How a visitor gets in
- `GET /demo` is a public route (added to `PUBLIC_PATHS` in `src/lib/supabase/middleware.ts`).
- The server signs in **one shared demo guest user** (`DEMO_GUEST_EMAIL` / `DEMO_GUEST_PASSWORD` in env, never in code) with `signInWithPassword`, sets the Supabase cookies, and redirects to the story invoice with `?tour=1`.
- The guest is a `members` row in the demo org with a **custom role `demo_guest`**. Its permissions (via `role_permissions`) are: dashboard, sales, contacts, items, expenses, reports, CRM pipeline. Not included: settings, staff, billing, payroll approve/pay, banking connections.
- **Why a shared user:** no per-visitor auth users to clean up, and nothing to rate-limit beyond the route itself. Visitors may see each other's edits until the nightly reset, which is acceptable for a sandbox. The story job is locked (section 3).
- `/demo` is rate-limited like `/p/` and `/portal/` (existing middleware pattern).

## 2. One switch: `isDemoOrg(orgId)`
- `DEMO_ORG_ID` in env. `src/lib/demo.ts` exports `isDemoOrg(orgId)`, `isDemoGuest(access)` and `assertNotDemoGuest(what)`.
- `assertNotDemoGuest` throws `DemoBlockedError`. The UI shows: *"This is a demo company, so {what} is switched off. Start your free trial to do this in your own company."* plus a **Start free trial ›** link.

## 3. What a guest cannot do (guards)
| Area | Entry points (checked in code) | Guard |
|---|---|---|
| Delete / void / reverse | `voidDoc`, `voidInvoiceToDraftAction`, `deleteDraftDoc`, `deleteCategorizationRule` (`src/lib/actions.ts`); `reverseEntry`, `voidDocument`, `voidInvoiceToDraft` (`src/lib/posting.ts`); other deletes in `staff-actions`, `item-groups`, `item-types`, `budgets`, `announcements`, `customer-groups`, `payment-runs`, `categorization`, `phase-a-actions`; archive account/warehouse; `disposeAssetAction` | `assertNotDemoGuest("deleting and voiding")` at the top of each |
| Payroll | `postPayrollRunAction`, `payPayrollRunAction`, `payTaxRemittanceAction`, `deletePayrollRunAction`, `recoverStuckPayrollRunAction` | guard (viewing runs and payslips stays allowed) |
| Approvals / payouts | `approveSpendAction`, `rejectSpendAction`, `approveBillAction`, `respondToApprovalRequestAction`, `payApprovedBillGatewayAction`, `payOutAction`, `executeBillGatewayPayout` | guard |
| Settings, members, billing | `saveOrg`, `saveOrgProfile`, `createStaff`, `updateStaff`, `setRolePermission`, `createCustomRole`, `settings/{payments,sms,portal,billing}/actions` | guard + role has no `settings` permission (pages hidden) |
| Data export | `src/app/api/export/route.ts` (today has **no** permission check), `api/csv-template` | guard (also fixes the missing check generally: require `reports`) |
| Story job | the Upendo Sacco quote, INV-0412 and its payment | edits to these ids blocked by `assertNotDemoGuest` with "this tour job is locked" |
| AI assistant | `api/assistant`, `api/assistant/confirm`, `scanReceiptAction` | **Off for guests (Ian):** hidden in the UI and refused server-side |

## 4. Nothing leaves the system
| Channel | Today | Demo behaviour |
|---|---|---|
| M-Pesa STK / payouts (Daraja, Kopo Kopo) | `getGateway(orgConfig)` in `src/lib/payments/gateway.ts:93` | For the demo org, return a **simulated gateway**: `requestPayment` returns "Prompt sent to 0712 *** 345 (demo)" and, ~4 s later, records the payment through the same code path a real callback uses, so the invoice turns **Paid** for real in the UI. `payOut` / `registerC2b` return the blocked message. The demo org has no `payment_gateways` rows with real keys |
| Email (Resend) | `sendEmail()` callers: daily overdue reminders, payment receipts, purchase requests | Skip the demo org in `cron/daily` reminders and `sendPaymentReceipt`. Seed contacts use `@example.com` addresses as a second fence |
| SMS (Advanta) | `getOrgSmsConfig(orgId)` | Returns `null` for the demo org (hard guard), plus no `sms_settings` row. `approvalRequestPhone` left empty |
| IntaSend (Zeno billing) | settings/billing actions | guarded (section 3) |
| WhatsApp | only `wa.me` links | unchanged |

## 5. Never locks
`subscriptions.billing_status = 'active'` for the demo org: no trial-expired lock and no `/welcome-trial` redirect. All modules enabled. The org is **not** linked to platform invoicing.

## 6. Data
**Decided (Ian):** a fresh print-shop company built by script. Evoq Techs is not cloned, so no real Evoq data can leak.

It contains:
- **Brand:** company **"Kamau Print & Brand"** (fictional; matches the phone mock; Ian to confirm the name), brand colour #0F766E, Kenyan address, placeholder KRA PIN marked demo.
- **The story job:** customer **Upendo Sacco**.
  - Day one: a quote for 500 calendars, KSh 90,000 incl. VAT.
  - Next day: invoice **INV-0412** with the KSh 45,000 deposit paid, balance due three days later.
  - Today: the KSh 45,000 balance is open and overdue.
  - The tour's STK step pays it.
  - The tour names no weekdays: the nightly date shift moves every date by whole days, so a "Monday" label would drift.
  - **Every visitor gets their own copy of the tour invoice.** The company is shared, so on each `/demo` entry `createVisitorTourInvoice()` (src/lib/demo-tour.ts) copies INV-0412 (same customer, lines, dates and KSh 45,000 deposit, linked to QT-0380) through the app's own save/issue/payment actions. Its id goes in the httpOnly `zeno_demo_inv` cookie and the tour follows it, so two visitors at once each pay only their own invoice and never reset each other. Copies get the next numbers (INV-0413, INV-0414, …) and vanish at the nightly reset. Guests can view and pay any tour invoice but never edit or credit-note one (`assertDocNotLocked` → `isTourDoc`).
  - **Leaving signs out only that visitor.** `/demo/exit` and the sidebar Sign out use `signOut({ scope: "local" })`; the default global scope would end every visitor's session, because they share one guest account.
  - **Only a real page load leaves the demo.** The middleware sends a demo visitor on `/`, `/login` or `/signup` to `/demo/exit` only when `isPageNavigation()` is true (GET, `Sec-Fetch-Mode: navigate`, no RSC/prefetch/server-action headers), and `/demo/exit` answers anything else with 204. Without this, the service worker's background pre-cache of `/` signed every visitor out about a second after landing.
  - **Visitor copies stay quiet.** `createVisitorTourInvoice` deletes the "New Assignment" alert and assignment that `saveDocument` adds for the shared guest.
- **A believable business around it:** about 25 customers, 40 items (calendars, banners, branded T-shirts, business cards, roll-ups), 4 months of quotes, invoices, payments and expenses, an aging report with a few overdue balances, 6 staff with one posted payroll run, and a CRM pipeline with 8 deals.
- **No "dancefloor", no "f2", no emoji icons in data.**

Built by a script `scripts/demo/seed-demo.ts` that runs as the demo org through the existing `BIASHARA_ORG_ID` script override and the app's own actions, so the ledger is posted correctly (no raw inserts into journal tables).

## 7. Nightly reset
- After seeding, take a **golden snapshot** with `buildOrgBackup(DEMO_ORG_ID)`, stored at `demo-golden/<ts>.json`. This is outside the `<orgId>/` folder that the 03:00 backup cron prunes to 30.
- New cron `/api/cron/demo-reset` at **02:30 EAT** (23:30 UTC) calls `restoreOrgFromBackup(DEMO_ORG_ID, golden)` (existing, one transaction).
- Dates move forward: the restore re-bases document dates so the story job never ages (helper shifts every date column by `today − snapshotDate`). Without this the story ages.
- `org-backups` cron skips the demo org.
- The demo banner says "Changes reset tonight."

## 8. Guided tour (UI)
- Shown only for `demo_guest`. A slim bar under the top nav (bottom sheet under 768px).
- Steps: **1 Quote** (open the Upendo Sacco quote) → **2 Invoice** (INV-0412, deposit paid) → **3 Send M-Pesa prompt** (click "Request via Gateway (STK)") → **4 Paid** (the balance turns KSh 0).
- Buttons: Next › · Explore freely ✕ · and on step 4: **Start your 30-day free trial** + *"Want a 10-minute walkthrough on WhatsApp?"*
- Persistent banner: "You're in a demo company. Changes reset tonight." · Tour · Start free trial · Back to zenobooks.co.ke.
- PostHog events: `demo_start`, `tour_step_1..4`, `tour_skip`, `demo_blocked_action`, `trial_click` (once PostHog is installed, X0).

## 9. Tests (before anything ships)
- Unit: `isDemoOrg`, `assertNotDemoGuest`, the simulated gateway, the date re-basing.
- Integration (script against a local/branch DB): a guest calling each guarded action gets `DemoBlockedError`; the STK step marks INV-0412 paid; `sendEmail`/`sendSms` are never called for the demo org (spy); a restore returns the org to the golden snapshot.
- Manual: the full tour on a 375px phone and on desktop.

## 10. Rollout
1. Code on a branch in a separate git worktree, so other sessions' uncommitted work is untouched. PR, review, merge.
2. **Production writes, each only with Ian's OK:**
   - create the demo org and guest user;
   - run the seed;
   - take the golden snapshot;
   - set the env vars in Vercel.
3. Ian walks the tour on his phone before the site links to `/demo`.

## Decisions (Ian, 2026-12-08)
- Data: fresh print-shop company built by script (not an Evoq clone).
- AI assistant and receipt scanning: off for guests.
- Production steps: code and tests first on a branch in its own worktree, then a PR; Ian approves each production step separately.

## Built on branch `feat/demo-sandbox` (2026-12-08)
| Piece | Where |
|---|---|
| Guest role, permissions, guards, tour-job lock, system bypass for the simulated callback | `src/lib/demo.ts`, `src/lib/access.ts` |
| Guards on ~45 actions (delete, void, archive, payroll post/pay, approvals, payouts, staff/roles, company/payment/SMS/portal/billing settings, receipt scan) | each action's first line |
| Export route: now requires Reports access (was unchecked for everyone) and is off for guests | `src/app/api/export/route.ts` |
| AI assistant off for guests (API + hidden pill) | `src/app/api/assistant/*`, `(app)/layout.tsx` |
| Simulated M-Pesa gateway; STK completes through the real callback code after ~3.5 s | `src/lib/payments/gateway.ts`, `payments/actions.ts`, `payments/webhook.ts` |
| No SMS, no emailed receipts, no overdue-reminder emails, no eTIMS signing, no nightly backup for the demo org | `sms/index.ts`, `email/receipts.ts`, `cron/daily`, `actions.ts`, `org-backup.ts` |
| `/demo` entry (shared guest sign-in, self-heals a changed password/email, UTM kept), `/demo/exit`, rate limit, signed-in demo visitors going to `/`, `/signup`, `/login` are signed out first | `src/app/demo/*`, `src/middleware.ts`, `src/lib/supabase/middleware.ts` |
| Banner + 4-step tour (bottom sheet on phones) | `src/components/DemoTour.tsx`, `DocActions.tsx` |
| Friendly "switched off in the demo" error page | `(app)/error.tsx` |
| Nightly reset with date shifting, 02:30 EAT | `src/lib/demo-reset.ts`, `demo-dates.ts`, `api/cron/demo-reset`, `vercel.json` |
| Seed + golden snapshot scripts (dry-run unless `--confirm`) | `scripts/demo/seed-demo.ts`, `save-golden.ts` |
| Unit tests (10, no database) | `src/lib/__tests__/demo.test.ts` |

Change from the Phase 7 plan: the walkthrough ask on step 4 is a WhatsApp link to the support number with a pre-filled message, not a name+number form (nothing to store, nothing to validate).

## Production runbook (each step needs Ian's OK)
1. **Merge** the PR (Vercel deploys; with `DEMO_ORG_ID` unset every demo code path is a no-op).
2. **Seed:**
   - Pick an owner email you control and a guest email (e.g. `demo@zenobooks.co.ke`).
   - Generate a 24+ character guest password.
   - Run `seed-demo.ts --confirm` against production. It prints the org, quote and invoice ids.
3. **Payroll:** run `DEMO_ORG_ID=... seed-payroll.ts --confirm`. It adds the Kenyan statutory rules (PAYE, relief, NSSF tiers, AHL, SHIF, NITA), 6 fictional staff, and last month's run, posted and paid from the Main Bank Account.
4. **Env in Vercel:** `DEMO_ORG_ID`, `DEMO_TOUR_QUOTE_ID`, `DEMO_TOUR_INVOICE_ID`, `DEMO_GUEST_EMAIL`, `DEMO_GUEST_PASSWORD`. Redeploy.
5. **Golden snapshot:** run `save-golden.ts --confirm` with `DEMO_ORG_ID` set.
6. **Ian walks the tour** on his phone, cold, from `zenobooks.co.ke/demo`.
7. **Link it** from the website only after step 6 passes.

## Known limits
- **Shared session:** visitors see each other's edits until the nightly reset.
- **Payroll month labels** (YYYY-MM) don't shift with the reset, so the payroll run keeps its original month.
- **Uploaded files** (receipts, logos) are not part of the reset.
