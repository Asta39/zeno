/**
 * Builds the public demo company "Kamau Print & Brand" (docs/DEMO-SANDBOX.md §6).
 *
 * Writes to whatever DATABASE_URL points at. It does nothing without --confirm.
 * Run (only with Ian's OK for that database):
 *   DEMO_OWNER_EMAIL=... DEMO_GUEST_EMAIL=... DEMO_GUEST_PASSWORD=... \
 *   npx tsx --env-file=.env.local scripts/demo/seed-demo.ts --confirm
 *
 * Everything goes through the app's own actions (saveDocument, issueDocument,
 * convertQuoteToInvoice, recordPayment) so the ledger is posted exactly as it
 * is for real users. No real people: fictional businesses, @example.com
 * emails, 0700 000 xxx phones. Afterwards: run one payroll in the app as the
 * owner (scripts/demo/seed-payroll.ts), then `scripts/demo/save-golden.ts --confirm`.
 */
export {};

const ORG_NAME = "Kamau Print & Brand";
const BRAND = "#0F766E";

// Small deterministic PRNG so every seed builds the same company.
let seed = 412;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
const between = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}
function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const CUSTOMERS = [
  "Baraka Events & Decor", "Nyota Academy", "Jirani Pharmacy", "Amani Community Choir", "Tumaini Medical Centre",
  "Sifa Motors", "Kilele Homes", "Wema Bakery", "Neema Beauty Studio", "Faraja Insurance Agency",
  "Imara Builders", "Riziki Mini-Mart", "Zawadi Florists", "Pendo Kids School", "Uzima Fitness",
  "Bidii Transporters", "Tulivu Guest House", "Rafiki Safaris", "Shujaa Football Club", "Kamili Clinic",
  "Fanaka Women Group", "Jua Kali Welders Assoc.", "Bahari Seafoods",
] as const;

const VENDORS = ["Nuru Paper & Ink Supplies", "Kilimani Court Management", "Kenya Power (demo)", "Safiri Couriers"] as const;

// name, kind, unit, sale price (KSh, VAT inclusive)
const ITEMS: [string, "goods" | "service", string, number][] = [
  ["A3 wall calendar", "goods", "pc", 180],
  ["Desk calendar", "goods", "pc", 220],
  ["Business cards (box of 100)", "goods", "box", 1500],
  ["Roll-up banner 85 x 200 cm", "goods", "pc", 6500],
  ["PVC banner (per m²)", "goods", "m²", 1200],
  ["Branded T-shirt", "goods", "pc", 850],
  ["Branded cap", "goods", "pc", 650],
  ["A5 flyers (per 1,000)", "goods", "lot", 8500],
  ["Vinyl stickers (per m²)", "goods", "m²", 1800],
  ["Branded mug", "goods", "pc", 550],
  ["A1 poster", "goods", "pc", 1500],
  ["Graphic design (per hour)", "service", "hour", 2500],
];

async function main() {
  if (!process.argv.includes("--confirm")) {
    console.log("Dry run: nothing written. Re-run with --confirm to build the demo company.");
    return;
  }
  const ownerEmail = process.env.DEMO_OWNER_EMAIL;
  const guestEmail = process.env.DEMO_GUEST_EMAIL;
  const guestPassword = process.env.DEMO_GUEST_PASSWORD;
  if (!ownerEmail || !guestEmail || !guestPassword) throw new Error("Set DEMO_OWNER_EMAIL, DEMO_GUEST_EMAIL and DEMO_GUEST_PASSWORD");
  if (guestPassword.length < 16) throw new Error("DEMO_GUEST_PASSWORD must be at least 16 characters");

  const { db, org, contacts, items, members, paymentGateways, subscriptions, bankAccounts, accounts, documents, warehouses } = await import("../../src/db");
  const { eq, and } = await import("drizzle-orm");
  const { createAdminClient } = await import("../../src/lib/supabase/admin");
  const { seedOrgDefaults } = await import("../../src/lib/org");

  const [existing] = await db.select({ id: org.id }).from(org).where(eq(org.name, ORG_NAME)).limit(1);
  if (existing) throw new Error(`"${ORG_NAME}" already exists (org ${existing.id}). Not seeding twice.`);

  // 1. Auth users: an owner (never used to sign in day to day) and the shared guest.
  const admin = createAdminClient();
  const ownerPassword = crypto.randomUUID() + crypto.randomUUID(); // not stored; reset it if ever needed
  const owner = await admin.auth.admin.createUser({ email: ownerEmail, password: ownerPassword, email_confirm: true });
  if (owner.error || !owner.data.user) throw owner.error ?? new Error("Owner user not created");
  const guest = await admin.auth.admin.createUser({ email: guestEmail, password: guestPassword, email_confirm: true });
  if (guest.error || !guest.data.user) throw guest.error ?? new Error("Guest user not created");

  // 2. The company.
  const now = new Date().toISOString();
  const [o] = await db
    .insert(org)
    .values({
      userId: owner.data.user.id,
      name: ORG_NAME,
      brandColor: BRAND,
      address: "Luthuli Avenue, Nairobi",
      phone: "0700 000 100",
      email: "hello@example.com",
      kraPin: "P000000000D",
      nextInvoiceNo: 372, // history uses 0372–0411, the story invoice is INV-0412
      nextQuoteNo: 380,
      trialWelcomeSeenAt: now,
      requireBillApproval: false,
      approvalRequestPhone: null,
      accountantNotifyPhone: null,
    })
    .returning();
  const orgId = o.id;
  process.env.BIASHARA_ORG_ID = String(orgId); // run the app's actions as this org's owner
  await seedOrgDefaults(orgId);
  // Stock moves need a default location; one shop, so one warehouse.
  await db.insert(warehouses).values({ orgId, name: "Main shop", isDefault: true, createdAt: now });
  await db.update(subscriptions).set({ billingStatus: "active", activatedAt: now.slice(0, 10) }).where(eq(subscriptions.orgId, orgId));

  // 3. Guest login and a connected (simulated) M-Pesa gateway so the STK button shows.
  await db.insert(members).values({ orgId, userId: guest.data.user.id, email: guestEmail, name: "Demo visitor", role: "demo_guest", active: true, createdAt: now });
  await db.insert(paymentGateways).values({ orgId, gatewayId: "mpesa_daraja", enabled: true, environment: "sandbox", configJson: null, createdAt: now });

  // 4. Customers, vendors, items.
  const customerIds: number[] = [];
  for (const [i, name] of CUSTOMERS.entries()) {
    const [c] = await db.insert(contacts).values({ orgId, kind: "customer", displayName: name, email: `accounts${i + 1}@example.com`, phone: `0700 000 ${String(200 + i)}`, createdAt: now }).returning();
    customerIds.push(c.id);
  }
  const [upendo] = await db.insert(contacts).values({ orgId, kind: "customer", displayName: "Upendo Sacco", email: "finance@example.com", phone: "0712 345 678", createdAt: now }).returning();
  const vendorIds: Record<string, number> = {};
  for (const name of VENDORS) {
    const [v] = await db.insert(contacts).values({ orgId, kind: "vendor", displayName: name, createdAt: now }).returning();
    vendorIds[name] = v.id;
  }
  const itemRows: (typeof items.$inferSelect)[] = [];
  for (const [name, kind, unit, price] of ITEMS) {
    const [it] = await db.insert(items).values({ orgId, kind, name, unit, salePriceCents: price * 100, taxClass: "B16" }).returning();
    itemRows.push(it);
  }
  const calendar = itemRows[0];

  const { saveDocument, issueDocument, recordPayment, convertQuoteToInvoice } = await import("../../src/lib/actions");
  const [mpesa] = await db.select().from(bankAccounts).where(and(eq(bankAccounts.orgId, orgId), eq(bankAccounts.kind, "mpesa"))).limit(1);
  const [bank] = await db.select().from(bankAccounts).where(and(eq(bankAccounts.orgId, orgId), eq(bankAccounts.kind, "bank"))).limit(1);
  const accountByCode = async (code: string) =>
    (await db.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.orgId, orgId), eq(accounts.code, code))).limit(1))[0].id;

  const must = (r: { error?: string } | undefined) => {
    if (r && r.error) throw new Error(r.error);
  };

  // 5. Four months of history: 40 invoices, most paid on M-Pesa, a few overdue.
  for (let n = 0; n < 40; n++) {
    const daysAgo = Math.round(120 - n * 2.8);
    const date = isoDaysAgo(daysAgo);
    const lines = Array.from({ length: between(1, 3) }, () => {
      const it = pick(itemRows);
      const qty = it.unit === "pc" ? between(10, 300) : it.unit === "hour" ? between(2, 8) : between(1, 6);
      return { itemId: it.id, description: it.name, qty, unitPriceCents: it.salePriceCents, discountPct: 0, taxClass: "B16" as const };
    });
    const id = await saveDocument({ type: "invoice", contactId: pick(customerIds), date, dueDate: addDays(date, 14), taxInclusive: true, lines });
    must(await issueDocument(id));
    const [doc] = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
    const r = rand();
    const paidDate = addDays(date, between(0, 12));
    if (daysAgo > 20 && r < 0.86) {
      await recordPayment({ direction: "in", documentId: id, date: paidDate, amountCents: doc.totalCents, method: r < 0.7 ? "mpesa" : "bank", bankAccountId: r < 0.7 ? mpesa.id : bank.id, reference: `HIST${n}` });
    } else if (r < 0.95) {
      const half = Math.round(doc.totalCents / 200) * 100;
      await recordPayment({ direction: "in", documentId: id, date: date, amountCents: half, method: "mpesa", bankAccountId: mpesa.id, reference: `DEP${n}` });
    } // else: left fully open
  }

  // 6. Monthly running costs.
  const costs: [string, string, number][] = [
    ["Kilimani Court Management", "6000", 85_000],
    ["Kenya Power (demo)", "6010", 12_400],
    ["Safiri Couriers", "6040", 6_200],
  ];
  for (let m = 3; m >= 0; m--) {
    for (const [vendor, code, amount] of costs) {
      const date = isoDaysAgo(m * 30 + 3);
      const expenseId = await saveDocument({
        type: "expense",
        contactId: vendorIds[vendor],
        date,
        taxInclusive: true,
        paidFromBankAccountId: bank.id,
        lines: [{ description: vendor === "Kilimani Court Management" ? "Shop rent" : vendor === "Kenya Power (demo)" ? "Electricity" : "Deliveries", qty: 1, unitPriceCents: (amount + between(0, 900)) * 100, discountPct: 0, taxClass: "D_NONVAT" as const, accountId: await accountByCode(code) }],
      });
      must(await issueDocument(expenseId)); // post it, or it never reaches the P&L
    }
  }

  // 7. The tour job: Monday quote → Tuesday invoice + deposit → Friday balance overdue.
  const monday = isoDaysAgo(11);
  const quoteId = await saveDocument({
    type: "quote",
    contactId: upendo.id,
    date: monday,
    dueDate: addDays(monday, 14),
    taxInclusive: true,
    notes: "500 desk calendars, full colour, Upendo Sacco logo and member-day dates.",
    lines: [{ itemId: calendar.id, description: "A3 wall calendar, Upendo Sacco 2027", qty: 500, unitPriceCents: 18_000, discountPct: 0, taxClass: "B16" }],
  });
  must(await issueDocument(quoteId));
  const invoiceId = await convertQuoteToInvoice(quoteId);
  const tuesday = addDays(monday, 1);
  await db.update(documents).set({ date: tuesday, dueDate: addDays(tuesday, 3) }).where(eq(documents.id, invoiceId));
  must(await issueDocument(invoiceId));
  await recordPayment({ direction: "in", documentId: invoiceId, date: tuesday, amountCents: 4_500_000, method: "mpesa", bankAccountId: mpesa.id, reference: "SKD45UPND" });

  const [inv] = await db.select().from(documents).where(eq(documents.id, invoiceId)).limit(1);
  console.log(`\nDemo company built: org ${orgId}`);
  console.log(`Story: quote ${quoteId}, invoice ${inv.number} (id ${invoiceId}), total ${inv.totalCents / 100}, paid ${inv.paidCents / 100}`);
  if (inv.number !== "INV-0412") console.warn(`Warning: the story invoice is ${inv.number}, not INV-0412`);
  console.log("\nSet in Vercel (and .env.local for local testing):");
  console.log(`  DEMO_ORG_ID=${orgId}\n  DEMO_TOUR_QUOTE_ID=${quoteId}\n  DEMO_TOUR_INVOICE_ID=${invoiceId}\n  DEMO_GUEST_EMAIL=${guestEmail}\n  DEMO_GUEST_PASSWORD=(the one you passed in)`);
  console.log("\nNext: scripts/demo/seed-payroll.ts --confirm, then scripts/demo/save-golden.ts --confirm");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
