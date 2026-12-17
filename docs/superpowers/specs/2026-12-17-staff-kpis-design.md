# Staff KPIs on the KPI scorecard: design

Date: 2026-12-17. Status: awaiting Ian's approval.

## Intent

Ian wants the KPI scorecard (Reports → KPIs, the QuickBooks-style KPI list) to answer "how is each of my salespeople doing?" in two ways:

1. **All staff:** everyone side by side, so he can see who's leading.
2. **One person:** that person's own scorecard for a period, compared with an earlier period, with the same 12-month trend pages as today.

Who may see which view is decided by the roles permission list (Settings → Staff & roles), not hard-coded.

## Goals

- A **Staff** filter on the existing scorecard with three kinds of choice: *Whole business* (today's view, unchanged), *All staff* (comparison table), or a person (their scorecard).
- A staff KPI set made only of figures that genuinely belong to one person: their invoices, the payments on those invoices, and their quotes.
- Two new entries in the permission list controlling the views.
- A person's figures are explainable from their documents: every invoice, quote and payment counted can be listed by the same rules. (Builder's call, 2026-12-17: this does **not** promise a match with the existing Invoices report, which counts drafts and voids, drops invoices without a contact, and matches staff by exact current name only. That report is left unchanged.)

## Non-goals

- Commissions, targets, quotas or league-table rewards.
- Splitting ledger KPIs by person: cash on hand, net cash flow, payables, operating expenses, net profit, current/quick ratio, debt ratios. These stay whole-business only.
- Staff expenses, expense claims or payroll cost per person.
- CSV/PDF export of the staff views (the current scorecard has none either).
- Changing how documents record who created them or who they are assigned to.

## Anti-goals (would make this a failure even if it works)

- A person with only "Own KPIs" seeing anyone else's figures, or the whole-business figures, by editing the URL.
- The *Whole business* view changing in any way for people who already use it.
- Totals that can't be explained: the All staff table's total row must equal the same figures computed for the whole org over invoices/quotes/payments (not the ledger revenue line, which includes non-invoice income).
- Money shown to someone whose role can't see money figures.

## Constraints

- Next.js 15.5 App Router, React 19, Drizzle, Supabase Postgres. Money is BIGINT cents. Tests: node:test via `tsx --test`, files in `src/lib/__tests__/`.
- `DATABASE_URL` is the shared production database. This design needs **no migration**: permissions are code-defined defaults (`DEFAULT_ROLE_PERMS`), and `role_permissions` stores per-key overrides, so a new key falls back to its default for every role, including customised ones.
- Built on branch `feat/staff-kpis`, cut from `feat/deals-and-sms` (unpushed), because the quote KPIs reuse that branch's quote-outcome rules (`src/lib/deals-board.ts`) and the `documents.decided_at` column it added (already in production). The PR goes in after the Deals/SMS PR.
- Pages with KPI figures are server-rendered from the URL (`?period=&compare=&from=&to=&staff=`), like today. No new client-side data fetching.

## Approaches considered

- **A. Staff filter on the existing scorecard (chosen by Ian).** One page, one set of period/compare pickers, trends reused. The cost is a slightly busier filter bar.
- **B. A separate Staff KPIs page.** Leaves the scorecard untouched, but it's one more report to find and duplicates the period logic.
- **C. A "Sales by staff" report under Sales reports.** Smallest, but no comparison period and no trends, so it misses the one-person view.

## Who a sale belongs to

A document belongs to a person by its **creator** (the "Sales Agent" printed on the PDF), which is what the Invoices and Debtors reports already use.

**Ian decided this on 2026-12-17, after weighing assignment.** The dashboard's "Own metrics only", the Deals board's owner filter and Data Segregation all decide ownership from `document_assignments`, and in Luna Graphics 523 of 1,481 issued invoices are assigned to someone other than their creator. Ian chose the creator anyway. As a result:
- A salesperson's My KPIs can differ from their own dashboard.
- Under Data Segregation, My KPIs can include documents they created but can't open. The scorecard shows figures only, with no links to individual documents, so nothing extra is exposed.
- Assignments are ignored entirely here.

The data is stored inconsistently, so attribution is resolved like this, in order:

1. `created_by_member_id` is set → that member.
2. Otherwise `created_by_name` matches an active or inactive member's `name` in the org → that member. (Most invoices, 1,556 of 1,672 issued in production, only have the name.)
3. Otherwise `created_by_name` equals the org's name → the **owner** (the owner signs in without a member row, and `getAccess` gives the owner's `memberName` as the org name).
4. Otherwise, if there is a name → a **name-only person** (for example a removed staff member whose member row is gone). Shown in the All staff table by that name, with no scorecard link if no member matches.
5. No name at all → **Not recorded** (52 invoices in production). Shown as its own row in All staff so the total still adds up.

One pure function, `attributeDoc(doc, people)`, returns a person key: `m<memberId>`, `owner`, `n:<name>`, or `none`. The URL's `staff` param uses the same keys (`all` for the comparison; absent for Whole business).

## The staff KPI set

Defined as `KpiDef<StaffSnapshot>[]` (the generic `KpiDef<S>` already exists; the marketing KPIs use it the same way). All figures cover documents dated in the period, using the existing exclusions: invoices not `draft`/`void`/template; quotes not `draft`/`void`/`merged`/template.

| Group | KPI | Formula shown | Unit | Up is good | Money |
|---|---|---|---|---|---|
| Sales | Sales (ex-VAT) | Sum of their invoices' subtotals, before VAT and before credit notes | money | yes | yes |
| Sales | Number of invoices | Count of their invoices | count | yes | no |
| Sales | Average invoice value | Sales ÷ Number of invoices | money | yes | yes |
| Sales | Gross profit | Sales − cost of goods on their invoice lines (`document_lines.cogs_cents`) | money | yes | yes |
| Sales | Gross margin | (Gross profit ÷ Sales) × 100 | pct | yes | no |
| Collections | Cash collected | Customer payments dated in the period against their invoices | money | yes | yes |
| Collections | Owed by their customers | Their invoices dated up to period end: total − credited − payments dated up to period end | money | neutral | yes |
| Collections | Days to get paid | (Owed ÷ their invoice value incl. VAT in the period) × days in period (same shape as the company DSO) | days | no (fall is good) | no |
| Quotes | Quotes sent | Count of their quotes dated in the period | count | yes | no |
| Quotes | Quote value sent | Sum of those quotes' subtotals (ex-VAT) | money | yes | yes |
| Quotes | Quotes won | Quotes whose outcome is *won* (deals-board rule: converted to an issued invoice), decided in the period | count | yes | no |
| Quotes | Win rate | Won ÷ (won + lost) among quotes decided in the period, × 100 | pct | yes | no |

Won and lost follow the Deals board exactly, by exporting and reusing `decision()` from `deals-board.ts`, so the All staff Total win rate agrees with the Deals board. (Builder's call.) Under that rule:
- **Won:** converted to an issued invoice.
- **Lost:** declined, converted to an invoice that was then voided, or still open past its valid-until date. An expired quote is dated on its valid-until date.
- "Decided in the period" uses the date `decision()` returns: `decided_at`, then the quote date, or the valid-until date for an expired quote.
- Open quotes that haven't expired count in neither.

One knock-on: if an expired quote is accepted later, it moves from lost in its expiry month to won in its decision month, so a past period's win rate can change. That's the same behaviour as the Deals board.

**Payments with no invoice** (such as "Balance b/f" against a customer's opening balance) go in a separate **Not linked to an invoice** row in All staff, below Not recorded. This keeps the Total's Cash collected equal to the Whole business Cash collected. (Builder's call.)

Money is always the KES columns (documents already store converted KES), so foreign-currency invoices are counted in shillings.

## Screens

### Filter bar

`KpiFilters` gains a **Staff** select after *Compare with*, shown only when the viewer may choose more than one view:

- *Whole business* (only if the viewer has `reports`)
- *All staff* (only with `kpis_team`)
- one option per person: the owner (shown by the owner's name), then active members alphabetically, then inactive members with attributed documents, labelled "(inactive)". Only with `kpis_team`.

Changing it pushes the URL like the other pickers. Period and compare carry across every view.

### All staff view (`staff=all`)

The page title stays "KPI Scorecard" and the subtitle reads "Staff, <current range> compared with <prior range>."

A table with one row per person who has any invoice, quote or payment attributed in either period, plus **Not recorded** when it is non-zero, plus a **Total** row at the bottom. The columns are Sales, Invoices, Average invoice, Gross margin, Cash collected, Owed, Quotes sent, and Win rate.

- Each cell shows the current value with a small coloured change underneath, compared with the comparison period, using the same green/red/grey rules as the scorecard.
- Column headers are links (`&sort=<kpiKey>&dir=desc|asc`), sorted on the server. The default sort is Sales, descending.
- A person's name links to their scorecard (`staff=m12`, and so on). Name-only and Not recorded rows don't link.
- On narrow screens the table scrolls sideways, with the name column sticky.

### One person (`staff=m12`, `owner` or `n:<name>`)

The existing `KpiScorecardTable` is used with the staff KPI set and groups (Sales, Collections, Quotes). The title is "<Name>'s KPIs", or "My KPIs" when the person is the viewer. Each row links to its trend page, carrying `staff`.

### Trend page (`/reports/kpis/<key>?staff=…`)

When `staff` is present, `<key>` is looked up in the staff KPI set and the 12 monthly points are computed for that person. It uses the same chart and table as today, and the back link keeps `staff`. Staff KPI keys are prefixed `staff-` so they never collide with the company keys.

## Permissions

Two new entries in `MODULES` (`src/lib/access.ts`), placed right after `reports`:

- `kpis_own`, labelled "Own KPIs (their own sales, collections and quotes scorecard)"
- `kpis_team`, labelled "Staff KPIs (every salesperson's scorecard and the side-by-side comparison)"

Defaults:

- `admin` gets everything, as today.
- `accountant` gets both, because the existing "everything except" filter includes new keys.
- `sales` gets `kpis_own`.
- No other role gets either.

The owner and admins always pass. Any role can be switched on in Staff & roles.

Who sees what, decided by one pure function `kpiViewFor(access, staffParam, people) → { view: "business" | "all" | person, options }`:

| Viewer has | Lands on | Can pick |
|---|---|---|
| `reports` only | Whole business | nothing new (no Staff select) |
| `reports` + `kpis_team` | Whole business | Whole business, All staff, anyone |
| `kpis_team` without `reports` | All staff | All staff, anyone |
| `kpis_own` only (with or without `reports`) | their own scorecard if no `reports`, otherwise Whole business | Whole business (if `reports`), themself |
| none of the three | redirected to /home (as `requirePerm` does today) | — |

A `staff` value the viewer may not use is ignored and replaced by their landing view. This is enforced on the server, so editing the URL changes nothing. The same check runs on the trend page.

Money KPIs (the Money column above) in the staff views show "—" unless the viewer has `financials` (the owner and admins always do), matching how the Deals board hides amounts. The Whole business view keeps its current behaviour.

`kpis_team` is an explicit grant, so it shows everyone's figures even when Data Segregation is on. `kpis_own` shows only the viewer's own attributed documents whatever the segregation setting.

**Sidebar:** a new item, **My KPIs** → `/reports/kpis`, with perm `kpis_own` and `unlessPerm: "reports"` (the same pattern as SMS Campaigns), so sales staff without Reports can reach it. People with Reports get there as today.

## Data loading

- `staffSnapshots(range): Map<personKey, StaffSnapshot>` makes a fixed number of grouped queries (invoices with line COGS, payments joined to invoices, owed-at-end, quotes with their invoice status), whatever the number of staff. It attributes in memory with `attributeDoc`, then builds the snapshots with a pure `buildStaffSnapshot`.
- `monthlyStaffSnapshots(personKey, to, 12)` does the same with month grouping, for the trend page.
- The person list comes from `members` (active and inactive) plus the owner.

## Tests (pure, no database)

- `attributeDoc`: member id wins over name; name matches a member; the org name resolves to the owner; an unknown name gives a name-only person; null gives `none`; a member renamed after creating a document still matches by id.
- `buildStaffSnapshot` and the staff KPI values: gross margin with zero sales is null; win rate with no decided quotes is null; owed ignores payments dated after the period end; a voided converted invoice counts as lost.
- `kpiViewFor`: every row of the permission table above, plus an own-only viewer passing `staff=all`, another member's key, or `n:<name>`, each landing on their own scorecard.
- The All staff total equals the sum of the rows, including Not recorded.

## Left to the builder

- Exact styling of the change line in table cells, and the sticky column.
- Query shape and indexes (no new index unless a query is measurably slow on org 33, which has about 1,500 invoices).
- Whether the comparison table is a new component or an extension of `KpiScorecardTable`.
