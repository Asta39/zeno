# Staff KPIs on the KPI Scorecard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a Staff filter to Reports → KPIs that shows either every salesperson side by side or one person's scorecard against an earlier period, with access controlled by two new role permissions.

**Architecture:** A pure module (`src/lib/staff-kpis.ts`) holds the attribution rule, the snapshot builder, the staff KPI definitions and the view/permission resolver, all unit-tested without a database. A loader (`src/lib/staff-kpis-data.ts`) fetches the raw invoices, payments and quotes for an org in a fixed number of queries and hands them to the pure builder. The existing scorecard page, filter bar and trend page branch on the resolved view.

**Tech Stack:** Next.js 15.5 App Router (server components), React 19, Drizzle ORM on Supabase Postgres, node:test via `tsx --test`.

**Spec:** `docs/superpowers/specs/2026-12-17-staff-kpis-design.md`

## Global Constraints

- Branch `feat/staff-kpis` (stacked on `feat/deals-and-sms`). Commit as `git -c user.name="Ian Love" -c user.email="174248760+Asta39@users.noreply.github.com" commit`. Conventional commits. No Claude/Anthropic credit lines anywhere.
- `DATABASE_URL` is the shared production DB. No migrations, no writes. Never run `npm run build` (it runs db:push). Type-check with `npx tsc --noEmit`. Run only one `npm test` at a time.
- New tests are pure (no DB): `src/lib/__tests__/staff-kpis.test.ts`. Run with `DATABASE_URL= npx tsx --test src/lib/__tests__/staff-kpis.test.ts`.
- Do not stage `docs/DESIGN.md`, the untracked `docs/*.md`, `.superpowers/` or `zenobooks.co.ke-audit/`.
- Money in cents (numbers in TS). Use the documents' KES columns only.
- Invoices counted: `type='invoice'`, `is_template=false`, status not in `draft`,`void`. Quotes counted: `type='quote'`, `is_template=false`, status not in `draft`,`void`,`merged`.
- The Whole business view must render exactly as today.
- Permission labels, verbatim: `kpis_own` → "Own KPIs (their own sales, collections and quotes scorecard)"; `kpis_team` → "Staff KPIs (every salesperson's scorecard and the side-by-side comparison)".
- Person keys, verbatim: `m<memberId>`, `owner`, `n:<name>`, `none`; plus `unlinked` for payments with no invoice. URL: `staff` absent = Whole business, `staff=all` = comparison.
- Row labels, verbatim: "Not recorded" (key `none`), "Not linked to an invoice" (key `unlinked`), "Total".

## Review Focus

1. A legacy invoice stores only a creator name that no member has any more (renamed or removed): it must appear as a name-only row, not vanish or land on the owner. Test in Task 3 (`attributeDoc: unknown name`).
2. Two members share the same name: name-only documents go to the lowest member id, every time. Test in Task 3.
3. A payment dated after the period end on an invoice dated inside it: Cash collected excludes it and Owed still includes that amount. Test in Task 3.
4. A person active in the comparison period but silent in the current one: they still get a row (zeros now, change shown). Test in Task 3 (`teamKeys`).
5. A name with spaces or `&` in `staff=n:…` must survive the round trip through the filter bar, links and `readKpiSearch`. Test in Task 6 (`parseStaffSearch keeps staff`).

---

### Task 1: Permissions, guard and sidebar entry

**Files:**
- Modify: `src/lib/access.ts` (MODULES after `reports`; `DEFAULT_ROLE_PERMS.sales`)
- Modify: `src/lib/demo.ts` (`DEMO_GUEST_PERMS`: add `"kpis_team"` after `"reports"` so demo visitors can see the feature)
- Modify: `src/lib/guard.ts`
- Modify: `src/components/Sidebar.tsx`
- Test: `src/lib/__tests__/staff-kpis.test.ts` (create)

**Interfaces:**
- Produces: perm keys `kpis_own`, `kpis_team`; `requireAnyPerm(keys: string[]): Promise<Access>` in `src/lib/guard.ts` (redirect `/login` when signed out, `/home` when none of `keys` is held); sidebar item field `anyOf?: string[]`.

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ROLE_PERMS, MODULES } from "../access";

test("staff KPI permissions: listed after reports, with role defaults", () => {
  const keys = MODULES.map((m) => m.key);
  assert.equal(keys[keys.indexOf("reports") + 1], "kpis_own");
  assert.equal(keys[keys.indexOf("reports") + 2], "kpis_team");
  assert.ok(DEFAULT_ROLE_PERMS.admin.includes("kpis_team") && DEFAULT_ROLE_PERMS.admin.includes("kpis_own"));
  assert.ok(DEFAULT_ROLE_PERMS.accountant.includes("kpis_team") && DEFAULT_ROLE_PERMS.accountant.includes("kpis_own"));
  assert.ok(DEFAULT_ROLE_PERMS.sales.includes("kpis_own"));
  assert.ok(!DEFAULT_ROLE_PERMS.sales.includes("kpis_team"));
  for (const r of ["hr", "inventory", "staff", "marketer"] as const) {
    assert.ok(!DEFAULT_ROLE_PERMS[r].includes("kpis_own") && !DEFAULT_ROLE_PERMS[r].includes("kpis_team"), r);
  }
});
```

- [ ] **Step 2: Run it, expect FAIL** — `DATABASE_URL= npx tsx --test src/lib/__tests__/staff-kpis.test.ts`

- [ ] **Step 3: Implement**
  - Add the two MODULES entries with the verbatim labels; append `"kpis_own"` to `DEFAULT_ROLE_PERMS.sales`.
  - Add `requireAnyPerm` beside `requirePerm`.
  - Sidebar: add `anyOf?: string[]` to the item type. When present, the item shows if `allowed` has any of them (instead of `perm`). Add, right after the Reports item: `{ href: "/reports/kpis", label: "My KPIs", icon: "chart-bar", perm: "kpis_own", anyOf: ["kpis_own", "kpis_team"], module: "accounting", unlessPerm: "reports" }`.

- [ ] **Step 4: Run it, expect PASS**, then `npx tsc --noEmit` clean.

- [ ] **Step 5: Commit** — `feat: own and staff KPI permissions`

---

### Task 2: Export the Deals board quote decision

**Files:**
- Modify: `src/lib/deals-board.ts` (`decision`, around line 75)
- Test: `src/lib/__tests__/staff-kpis.test.ts`

**Interfaces:**
- Produces: `export type DecidableQuote = { status: string; date: string; decidedAt: string | null; validUntil: string | null; invoice: { status: string } | null }` and `export function quoteDecision(q: DecidableQuote, today: string): { won: boolean; on: string } | null`. The internal `decision` becomes `quoteDecision`, and `isExpired` takes `DecidableQuote`; the behaviour is unchanged.

- [ ] **Step 1: Write the failing test**

```ts
import { quoteDecision } from "../deals-board";
test("quoteDecision: won, lost, expired, undecided", () => {
  const base = { date: "2026-10-02", decidedAt: null, validUntil: null, invoice: null };
  assert.deepEqual(quoteDecision({ ...base, status: "converted", decidedAt: "2026-10-09", invoice: { status: "paid" } }, "2026-12-17"), { won: true, on: "2026-10-09" });
  assert.deepEqual(quoteDecision({ ...base, status: "converted", invoice: { status: "void" } }, "2026-12-17"), { won: false, on: "2026-10-02" });
  assert.deepEqual(quoteDecision({ ...base, status: "declined" }, "2026-12-17"), { won: false, on: "2026-10-02" });
  assert.deepEqual(quoteDecision({ ...base, status: "open", validUntil: "2026-11-01" }, "2026-12-17"), { won: false, on: "2026-11-01" });
  assert.equal(quoteDecision({ ...base, status: "open", validUntil: "2027-01-01" }, "2026-12-17"), null);
  assert.equal(quoteDecision({ ...base, status: "accepted" }, "2026-12-17"), null);
});
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** the export and widened param type.
- [ ] **Step 4: Run** this file and `DATABASE_URL= npx tsx --test src/lib/__tests__/deals-board.test.ts`, expect both to PASS.
- [ ] **Step 5: Commit** — `refactor: export the Deals board quote decision`

---

### Task 3: Pure staff KPI core

**Files:**
- Create: `src/lib/staff-kpis.ts` (no `@/db` import; must stay client-safe and DB-free)
- Test: `src/lib/__tests__/staff-kpis.test.ts`

**Interfaces:**
- Consumes: `import type { KpiDef, Range } from "@/lib/kpis"` (type-only: `kpis.ts` imports `@/db`, so no value imports from it; copy its 3-line `daysBetween` instead). `quoteDecision`, `DecidableQuote` from Task 2 (`deals-board.ts` is DB-free).
- Produces:
  - `type PersonKey = \`m${number}\` | "owner" | \`n:${string}\` | "none" | "unlinked"`
  - `interface Person { key: PersonKey; name: string; active: boolean; memberId: number | null }`
  - `interface AttributionCtx { members: { id: number; name: string }[]; orgName: string }`
  - `attributeDoc(doc: { createdByMemberId: number | null; createdByName: string | null }, ctx: AttributionCtx): PersonKey`: the spec's five-step rule. Names are compared after trimming, ignoring case (a member with a blank name matches by email, since getAccess records them by email). When names are duplicated, the lowest id wins. A member name match beats the org name.
  - `interface StaffFacts { invoices: { id: number; person: PersonKey; date: string; subtotalCents: number; totalCents: number; creditedCents: number; cogsCents: number }[]; payments: { invoiceId: number | null; date: string; amountCents: number }[]; quotes: { person: PersonKey; date: string; subtotalCents: number; decision: { won: boolean; on: string } | null }[] }`. A payment's person is its invoice's person, or `unlinked` when `invoiceId` is null or not in `invoices`.
  - `interface StaffSnapshot { days: number; salesCents: number; invoiceCount: number; invoiceValueCents: number; cogsCents: number; cashCollectedCents: number; owedEndCents: number; quotesSent: number; quoteValueCents: number; quotesWon: number; quotesLost: number }`
  - `buildStaffSnapshots(facts: StaffFacts, range: Range): Map<PersonKey, StaffSnapshot>`, with only keys that have something in range or owed > 0. Owed for an invoice dated ≤ `range.to` is `totalCents − creditedCents − (payments on it dated ≤ range.to)`, floored at 0.
  - `sumSnapshots(snaps: StaffSnapshot[], days: number): StaffSnapshot`
  - `teamKeys(cur: Map<PersonKey, StaffSnapshot>, prev: Map<PersonKey, StaffSnapshot>): PersonKey[]`: the union, ordered people first, then `none`, then `unlinked`.
  - `STAFF_KPI_GROUPS = ["Sales", "Collections", "Quotes"] as const`; `STAFF_KPIS: KpiDef<StaffSnapshot>[]` with keys `staff-sales`, `staff-invoice-count`, `staff-average-invoice`, `staff-gross-profit`, `staff-gross-margin`, `staff-cash-collected`, `staff-owed`, `staff-days-to-pay`, `staff-quotes-sent`, `staff-quote-value`, `staff-quotes-won`, `staff-win-rate`. Names, formulas, units, `upIsGood` and `financial` are exactly as in the spec table. Sales formula text: "Sum of their invoices' subtotals, before VAT and before credit notes". Days to get paid: `(owedEndCents ÷ invoiceValueCents) × days`, null when invoice value is 0. Win rate: `won ÷ (won + lost) × 100`, null when 0.
  - `staffKpiByKey(key: string): KpiDef<StaffSnapshot> | undefined`
  - `TEAM_COLUMNS = ["staff-sales", "staff-invoice-count", "staff-average-invoice", "staff-gross-margin", "staff-cash-collected", "staff-owed", "staff-quotes-sent", "staff-win-rate"] as const`
  - `sortTeam<T extends { values: Record<string, number | null> }>(rows: T[], key: string, dir: "asc" | "desc"): T[]`: nulls go last in both directions, and the sort is stable.

Quote counting: *Quotes sent* and *Quote value sent* use quote `date` in range. *Won* and *lost* use `decision.on` in range.

- [ ] **Step 1: Write the failing tests** (fixture: members `{id:3,name:"Wanjiku"}`, `{id:9,name:"Wanjiku"}`, `{id:5,name:"Otieno"}`, orgName `"Luna Graphics Limited"`):

```ts
test("attributeDoc: id beats name; name; duplicate name → lowest id; org name → owner; unknown; none", () => {
  assert.equal(attributeDoc({ createdByMemberId: 5, createdByName: "Wanjiku" }, ctx), "m5");
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: "Otieno " }, ctx), "m5");
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: "Wanjiku" }, ctx), "m3");
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: "Luna Graphics Limited" }, ctx), "owner");
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: "Old Name" }, ctx), "n:Old Name");
  assert.equal(attributeDoc({ createdByMemberId: null, createdByName: null }, ctx), "none");
});
test("buildStaffSnapshots: sales, COGS, cash collected, owed at period end", () => {
  // invoice 1 (m5, 2026-11-10, subtotal 100_000, total 116_000, credited 6_000, cogs 40_000)
  // payments on 1: 50_000 on 2026-11-20, 60_000 on 2026-12-05; unlinked payment 7_000 on 2026-11-15
  const s = buildStaffSnapshots(facts, { from: "2026-11-01", to: "2026-11-30" });
  assert.equal(s.get("m5")!.salesCents, 100_000);
  assert.equal(s.get("m5")!.cogsCents, 40_000);
  assert.equal(s.get("m5")!.cashCollectedCents, 50_000);
  assert.equal(s.get("m5")!.owedEndCents, 60_000); // 116k − 6k − 50k; the December payment is ignored
  assert.equal(s.get("unlinked")!.cashCollectedCents, 7_000);
});
test("buildStaffSnapshots: quotes sent by date, won/lost by decision date", () => { /* sent 2 in Nov, one won on 2026-12-02 → Nov quotesWon 0, Dec quotesWon 1 */ });
test("staff KPIs: null margin, days to pay and win rate when nothing to divide", () => {
  const zero = sumSnapshots([], 30);
  for (const k of ["staff-gross-margin", "staff-days-to-pay", "staff-win-rate", "staff-average-invoice"]) assert.equal(staffKpiByKey(k)!.value(zero), null, k);
});
test("teamKeys: someone only in the comparison period still gets a row; none and unlinked last", () => {
  assert.deepEqual(teamKeys(new Map([["unlinked", z], ["m5", z]]), new Map([["m3", z], ["none", z]])), ["m5", "m3", "none", "unlinked"]);
});
test("sortTeam: nulls last both ways", () => { /* values 3, null, 7 → desc [7,3,null], asc [3,7,null] */ });
test("total equals the sum of rows, including Not recorded and Not linked", () => {
  const snaps = buildStaffSnapshots(facts, range);
  const total = sumSnapshots([...snaps.values()], 30);
  assert.equal(total.cashCollectedCents, facts.payments.filter((p) => p.date >= range.from && p.date <= range.to).reduce((a, p) => a + p.amountCents, 0));
});
```

`teamKeys` orders people by first appearance in `cur`, then in `prev`. The page re-sorts them anyway.

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** `src/lib/staff-kpis.ts`.
- [ ] **Step 4: Run, expect PASS**; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** — `feat: staff KPI attribution, snapshots and definitions`

---

### Task 4: View and permission resolver

**Files:**
- Modify: `src/lib/staff-kpis.ts`
- Test: `src/lib/__tests__/staff-kpis.test.ts`

**Interfaces:**
- Produces:
  - `type KpiViewer = { isOwner: boolean; role: string; memberId: number | null; perms: Set<string> }`
  - `type KpiView = { kind: "business" } | { kind: "all" } | { kind: "person"; key: PersonKey }`
  - `kpiViewFor(viewer: KpiViewer, staffParam: string | undefined, people: Person[]): { view: KpiView; canBusiness: boolean; canTeam: boolean; self: PersonKey | null } | null`. Owner and `role === "admin"` count as holding all three permissions. `self` is `"owner"` for the owner and `m<memberId>` for members. It returns null when the viewer has none of `reports`, `kpis_own`, `kpis_team`. Landing views follow the spec table. A `staffParam` the viewer can't use falls back to the landing view. With `kpis_team`, any `m…`/`owner`/`n:…` key is accepted, including keys not in `people`; the page then shows an empty scorecard titled with the name part.
  - `canSeeMoney(viewer: KpiViewer): boolean`, true for the owner, admin, or anyone with `financials`.

- [ ] **Step 1: Write the failing tests.** One test per row of the spec's "who sees what" table, plus:

```ts
test("kpiViewFor: own-only viewer cannot reach others by URL", () => {
  const v = { isOwner: false, role: "sales", memberId: 5, perms: new Set(["kpis_own"]) };
  for (const p of ["all", "m3", "owner", "n:Old Name", "garbage", undefined]) {
    assert.deepEqual(kpiViewFor(v, p, people)!.view, { kind: "person", key: "m5" }, String(p));
  }
});
test("kpiViewFor: reports + own lands on business, may pick self, not all", () => {
  const v = { isOwner: false, role: "sales", memberId: 5, perms: new Set(["reports", "kpis_own"]) };
  assert.deepEqual(kpiViewFor(v, undefined, people)!.view, { kind: "business" });
  assert.deepEqual(kpiViewFor(v, "m5", people)!.view, { kind: "person", key: "m5" });
  assert.deepEqual(kpiViewFor(v, "all", people)!.view, { kind: "business" });
});
test("kpiViewFor: team without reports lands on all; owner may pick anything", () => { /* … */ });
test("kpiViewFor: no relevant permission → null", () => { /* perms: new Set(["invoices"]) */ });
test("canSeeMoney", () => { /* sales without financials → false; with → true; owner → true */ });
```

- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement.** **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** — `feat: decide which KPI view a viewer may see`

---

### Task 5: Data loader

**Files:**
- Create: `src/lib/staff-kpis-data.ts` (server only; imports `@/db`)

**Interfaces:**
- Consumes: Tasks 2–3.
- Produces:
  - `staffPeople(): Promise<Person[]>`: the owner first (`name` = org name, `memberId: null`, active), then active members by name, then inactive members.
  - `loadStaffFacts(to: string, today: string): Promise<{ facts: StaffFacts; namesOnly: Person[] }>`. It runs four queries scoped to `currentOrgId()`:
    1. Issued invoices dated ≤ `to`, with `sum(document_lines.cogs_cents)` per invoice.
    2. Incoming payments (`direction='in'`) dated ≤ `to`.
    3. Counted quotes dated ≤ `to`, left-joined to the invoice whose `source_doc_id` is the quote (for its status). Take the earliest non-void one if there are several, else any.
    4. Members, for the attribution context.

    Each document is attributed with `attributeDoc`. `decision` is `quoteDecision(q, today)`. `namesOnly` lists one `Person` per distinct `n:` key, `active: false`.
  - `staffSnapshotsFor(range: Range, today: string): Promise<Map<PersonKey, StaffSnapshot>>` and `monthlyStaffSnapshots(key: PersonKey, to: string, today: string, count = 12): Promise<{ month: string; range: Range; snapshot: StaffSnapshot }[]>`. Both load facts once and call `buildStaffSnapshots` per range (use `monthRanges` from `@/lib/kpis`).
  - `today` comes from `nairobiDateISO()` at the call site.

- [ ] **Step 1: Implement** the module.
- [ ] **Step 2: Read-only check against org 33 (Luna Graphics).** Put a script in the scratchpad (`/private/tmp/claude-502/s/209117135518/scratchpad/staff-check.ts`) and copy it to `./.staff-check.ts` only to run it, because `@/` imports need the repo root. Run it with `BIASHARA_ORG_ID=33 npx tsx ./.staff-check.ts`, then `trash ./.staff-check.ts`. For range 2026-11-01..2026-11-30 it must print:
  - the sum of `cashCollectedCents` over all keys, equal to `snapshotFor(range).cashCollectedCents` from `@/lib/kpis`;
  - the sum of `invoiceCount`, equal to `snapshotFor(range).invoiceCount`;
  - the person keys with their invoice counts.

  Expected: both equalities print `true`.
- [ ] **Step 3:** `npx tsc --noEmit` clean.
- [ ] **Step 4: Commit** — `feat: load staff KPI figures in a fixed number of queries`

---

### Task 6: Scorecard page, filter bar and comparison table

**Files:**
- Modify: `src/app/(app)/reports/kpis/params.ts`, `KpiFilters.tsx`, `page.tsx`
- Create: `src/components/StaffKpiTable.tsx`
- Test: `src/lib/__tests__/staff-kpis.test.ts` (`params.ts` imports `@/lib/kpis`, which imports `@/db`, so the staff/sort parsing lives in `staff-kpis.ts` as `parseStaffSearch` and is tested there)

**Interfaces:**
- Consumes: Tasks 1, 3–5.
- Produces:
  - `parseStaffSearch(sp: { staff?: string; sort?: string; dir?: string }): { staff: string | undefined; sort: string; dir: "asc" | "desc" }` in `src/lib/staff-kpis.ts`.
  - `KpiSearch` gains `staff?`, `sort?`, `dir?`. `readKpiSearch` uses `parseStaffSearch` and returns `staff: string | undefined`, `sort: string` (default `"staff-sales"`, and only a `TEAM_COLUMNS` value is accepted), `dir: "asc" | "desc"` (default `"desc"`), and `query`, which now carries `staff` when present (not sort/dir).
  - `KpiFilters` gains `staffOptions: { value: string; label: string }[]` and `staff: string`, and renders a "Staff" select after "Compare with" only when `staffOptions.length > 1`. The value `""` means Whole business.
  - `<StaffKpiTable rows teamColumns compareLabel sortHref nameHref hideMoney />`: one row per key with `{ key, label, href | null, cur: StaffSnapshot, prev: StaffSnapshot }`, then a Total row.

- [ ] **Step 1: Write the failing test**

```ts
test("parseStaffSearch keeps staff, including names with spaces and &", () => {
  const r = parseStaffSearch({ staff: "n:Kamau & Sons" });
  assert.equal(r.staff, "n:Kamau & Sons");
  const q = new URLSearchParams({ staff: r.staff! }).toString();
  assert.equal(parseStaffSearch(Object.fromEntries(new URLSearchParams(q))).staff, "n:Kamau & Sons");
  assert.equal(parseStaffSearch({ sort: "drop table" }).sort, "staff-sales");
  assert.equal(parseStaffSearch({ dir: "sideways" }).dir, "desc");
  assert.equal(parseStaffSearch({ staff: "" }).staff, undefined);
});
```

- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement.**
  - **page.tsx**
    - Guard with `requireAnyPerm(["reports", "kpis_own", "kpis_team"])`.
    - Load `staffPeople()`, then call `kpiViewFor`.
    - For `business`, render today's page unchanged, plus the Staff select when allowed.
    - For `all`:
      - Subtitle: "Staff, <current> compared with <prior>."
      - Render `StaffKpiTable`. Row labels come from `people` and `namesOnly`, plus "Not recorded" and "Not linked to an invoice".
      - Names link to `?<query with staff=key>` only for `m…` and `owner` keys.
      - Sort by `sortTeam`.
    - For `person`:
      - Title: "My KPIs" when the key equals `self`, otherwise "<Name>'s KPIs".
      - Render `KpiScorecardTable` with `compareKpis(cur, prev, STAFF_KPIS)` and `STAFF_KPI_GROUPS`.
      - `trendHref` is `/reports/kpis/<key>?<query>`.
    - When `!canSeeMoney`, set `current`, `previous`, `variance` and `variancePct` to null and `tone` to `"neutral"` on rows whose def is `financial` (they render "—").
  - **Staff options**
    - Whole business, only when `canBusiness`.
    - "All staff" and every person, only when `canTeam`. Inactive members appear only if they have a snapshot in either period, labelled "<Name> (inactive)".
    - Otherwise, only the viewer's own entry when they have `kpis_own`.
  - **StaffKpiTable**
    - Each cell shows the value (`fmtKpi`) and, beneath it, `fmtVariance` coloured by the same tone rule as `compareKpis`.
    - Headers are links to `sortHref(col, nextDir)`.
    - The name column uses `sticky left-0 bg-white`, and the table sits in `overflow-x-auto`.
    - The Total row is `sumSnapshots` of all rows.
- [ ] **Step 4: Run tests, expect PASS**; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** — `feat: staff filter on the KPI scorecard with a side-by-side view`

---

### Task 7: Staff trend pages

**Files:**
- Modify: `src/app/(app)/reports/kpis/[key]/page.tsx`

**Interfaces:**
- Consumes: `kpiViewFor`, `staffKpiByKey`, `monthlyStaffSnapshots`, `canSeeMoney`, `requireAnyPerm`.

- [ ] **Step 1: Implement**
  - Guard with `requireAnyPerm(["reports", "kpis_own", "kpis_team"])`.
  - When the key starts with `staff-`:
    - Resolve the view. Only a `person` view is valid; otherwise `notFound()`.
    - Use `staffKpiByKey`, compute `monthlyStaffSnapshots(view.key, current.to, today)`, and prefix the title with the person's name.
    - If the def is financial and `!canSeeMoney`, call `notFound()`.
  - Otherwise, require `reports` (redirect `/home` if missing) and keep today's behaviour. The back link uses `query`, which already carries `staff`.
- [ ] **Step 2:** `npx tsc --noEmit` clean; then run the full suite once: `npm test`. Expected: all pass (286 before this branch, plus the new ones).
- [ ] **Step 3: Commit** — `feat: 12-month trends for staff KPIs`

---

### Task 8: Browser check

- [ ] **Step 1:** With the dev server running (`preview_start` name from `.claude/launch.json`), sign in as the owner of org 33 (Ian signs in; never type a password).
  - `/reports/kpis`: Whole business, unchanged.
  - Staff = All staff: rows, the Not recorded and Not linked to an invoice rows, and the Total. Total Cash collected equals Whole business Cash collected for the same period.
  - Sort by Win rate.
  - Click a name to open their scorecard, then a trend.
  - Try a name with an `&` if one exists.
  - Check at 375px wide: the table scrolls and the name column stays put.
- [ ] **Step 2:** Screenshot the All staff view and one person's scorecard for Ian. Note in the report what could not be checked live: a sales-role login, and the My KPIs sidebar entry, which `kpiViewFor` tests cover instead.
