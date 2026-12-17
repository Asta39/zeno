/**
 * Server-only: the daily follow-up run. For each active sequence: enrol
 * whoever the trigger caught, then send each due step once, at most one
 * step per person per day. Called from the daily cron.
 *
 * "A quote is sent" sequences enrol per quote (`quoteId` on the enrolment)
 * and are checked against that quote each time a step comes due: once it's no
 * longer open (accepted, declined, invoiced, merged, voided or past its
 * valid-until date) the enrolment stops before anything is sent. Checking at
 * step time, rather than hooking every place a quote changes status, catches
 * every route a quote can leave "open" by. The step claim re-checks the quote
 * in the same UPDATE, so a quote accepted mid-run isn't texted. Enrolment
 * runs the same check first, so a customer whose quote was decided can start
 * on their next open quote the same day.
 *
 * Quote step days count from the quote's date; steps already past when the
 * quote joins are skipped. Each quote send is claimed under the same advisory
 * lock as the manual Send follow-up on Deals, and is skipped ("followed up
 * recently") if someone else texted about that quote within NUDGE_DAYS, so
 * a manual and an automatic follow-up never land on back-to-back days.
 */
import { db, org, contacts, documents, marketingSequences, sequenceSteps, sequenceEnrollments, marketingSends, promoCodes } from "@/db";
import { and, asc, desc, eq, exists, gte, inArray, isNotNull, isNull, lte, notExists, notInArray, or, sql } from "drizzle-orm";
import { isDemoOrg } from "@/lib/demo";
import { getOrgSmsConfig, sendSms, normalizeKePhone, type SmsResult } from "@/lib/sms";
import { optedOutPhones } from "@/lib/sms-audience";
import { sendMarketingEmails, senderFor, unsubscribeSecret, type OutgoingEmail } from "@/lib/marketing-mailer";
import { optOutHost, optOutLink } from "@/lib/sms-opt-out";
import { whoJoins, dueDate, shouldLeave, canReceive, quoteJoins, quoteEnrolmentsToStop, quoteStillOpen, quoteSchedule, followedUpRecently, withQuoteNumber, type ContactFacts, type QuoteFacts } from "@/lib/sequences";
import { NUDGE_DAYS, FOLLOWED_UP_STATUSES } from "@/lib/deals-board";
import { sendStatus, renderForRecipient } from "@/lib/sms-marketing";
import { nairobiDateISO } from "@/lib/timezone";
import { nowISO } from "@/lib/money";

/** Most messages one org sends in one run (keeps the job inside its time limit). */
const PER_ORG_LIMIT = 1500;

export interface RunSummary { orgs: number; enrolled: number; sent: number; skipped: number; failed: number; unknown: number; stopped: number; errors: string[] }

export async function runSequencesAllOrgs(today: string): Promise<RunSummary> {
  const summary: RunSummary = { orgs: 0, enrolled: 0, sent: 0, skipped: 0, failed: 0, unknown: 0, stopped: 0, errors: [] };
  const active = await db.select().from(marketingSequences).where(eq(marketingSequences.active, true));
  const byOrg = new Map<number, typeof active>();
  for (const s of active) byOrg.set(s.orgId, [...(byOrg.get(s.orgId) ?? []), s]);
  for (const [orgId, seqs] of byOrg) {
    if (isDemoOrg(orgId)) continue; // the demo company never messages real people
    try {
      const r = await runOrg(orgId, seqs, today);
      summary.orgs++;
      summary.enrolled += r.enrolled; summary.sent += r.sent; summary.skipped += r.skipped; summary.failed += r.failed; summary.unknown += r.unknown; summary.stopped += r.stopped;
    } catch (e) {
      summary.errors.push(`org ${orgId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return summary;
}

type Seq = typeof marketingSequences.$inferSelect;

type SendRow = typeof marketingSends.$inferInsert;

/**
 * Claim a send about a quote, under the lock the manual follow-up uses. A
 * sent/sending/unknown row about this quote from anywhere but this sequence's own
 * steps in the last NUDGE_DAYS (Nairobi days) records this step as skipped and
 * returns null; otherwise a `sending` row is committed and its id returned.
 */
async function claimQuoteSend(row: Omit<SendRow, "status"> & { quoteId: number }, ownStepIds: number[]): Promise<number | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`quote-followup:${row.quoteId}`}))`);
    const since = new Date(Date.now() - (NUDGE_DAYS + 1) * 86_400_000).toISOString();
    const [last] = await tx.select({ sentAt: marketingSends.sentAt }).from(marketingSends)
      .where(and(
        eq(marketingSends.orgId, row.orgId), eq(marketingSends.quoteId, row.quoteId),
        inArray(marketingSends.status, [...FOLLOWED_UP_STATUSES]), gte(marketingSends.sentAt, since),
        or(isNull(marketingSends.sequenceStepId), notInArray(marketingSends.sequenceStepId, ownStepIds)),
      ))
      .orderBy(desc(marketingSends.sentAt)).limit(1);
    if (followedUpRecently(last ? nairobiDateISO(new Date(last.sentAt)) : null, nairobiDateISO())) {
      await tx.insert(marketingSends).values({ ...row, status: "skipped", error: "followed up recently" });
      return null;
    }
    const [r] = await tx.insert(marketingSends).values({ ...row, status: "sending" }).returning({ id: marketingSends.id });
    return r.id;
  });
}

const quoteFacts = {
  id: documents.id, number: documents.number, contactId: sql<number>`${documents.contactId}`, date: documents.date, status: documents.status, validUntil: documents.dueDate,
};

/**
 * The quote is open for this customer right now (quoteStillOpen, in SQL), for
 * re-checking inside the UPDATE that claims or stops an enrolment. Takes the
 * enrolment's columns or literal values.
 */
const quoteOpenNow = (
  orgId: number, today: string,
  quoteId: number | typeof sequenceEnrollments.quoteId, contactId: number | typeof sequenceEnrollments.contactId,
) =>
  db.select({ one: sql`1` }).from(documents).where(and(
    eq(documents.id, quoteId), eq(documents.orgId, orgId), eq(documents.type, "quote"), eq(documents.status, "open"),
    eq(documents.contactId, contactId), or(isNull(documents.dueDate), gte(documents.dueDate, today)),
  ));

async function runOrg(orgId: number, seqs: Seq[], today: string) {
  const out = { enrolled: 0, sent: 0, skipped: 0, failed: 0, unknown: 0, stopped: 0 };
  const [o] = await db.select().from(org).where(eq(org.id, orgId));
  if (!o) return out;

  const people = await db.select({
    id: contacts.id, createdAt: contacts.createdAt, name: contacts.displayName, email: contacts.email, phone: contacts.phone, consent: contacts.marketingConsent,
    firstInvoice: sql<string | null>`(select min(d.date) from documents d where d.org_id = ${orgId} and d.contact_id = ${contacts.id} and d.type = 'invoice' and d.is_template = false and d.status not in ('draft','void'))`,
    lastInvoice: sql<string | null>`(select max(d.date) from documents d where d.org_id = ${orgId} and d.contact_id = ${contacts.id} and d.type = 'invoice' and d.is_template = false and d.status not in ('draft','void') and d.date <= ${today})`,
  }).from(contacts).where(and(eq(contacts.orgId, orgId), eq(contacts.archived, false), inArray(contacts.kind, ["customer", "both"])));
  const person = new Map(people.map((p) => [p.id, p]));

  const seqIds = seqs.map((s) => s.id);
  const steps = await db.select().from(sequenceSteps).where(and(eq(sequenceSteps.orgId, orgId), inArray(sequenceSteps.sequenceId, seqIds))).orderBy(asc(sequenceSteps.sequenceId), asc(sequenceSteps.stepOrder));
  const stepsOf = (id: number) => steps.filter((s) => s.sequenceId === id);

  // Open quotes, for "A quote is sent" sequences (only loaded when one is on).
  const quoteSeqs = seqs.filter((s) => s.trigger === "quote_sent");
  const openQuotes: QuoteFacts[] = quoteSeqs.length
    ? (await db.select(quoteFacts).from(documents).where(and(
        eq(documents.orgId, orgId), eq(documents.type, "quote"), eq(documents.isTemplate, false), eq(documents.status, "open"), isNotNull(documents.contactId),
      ))).filter((q) => person.has(q.contactId))
    : [];

  // 1. Enrol.
  for (const s of seqs) {
    const first = stepsOf(s.id)[0];
    if (!first || !s.activatedAt) continue;
    if (s.trigger === "quote_sent") {
      const had = await db.select({ id: sequenceEnrollments.id, contactId: sequenceEnrollments.contactId, quoteId: sequenceEnrollments.quoteId, status: sequenceEnrollments.status })
        .from(sequenceEnrollments).where(and(eq(sequenceEnrollments.orgId, orgId), eq(sequenceEnrollments.sequenceId, s.id)));
      // Stop follow-ups whose quote was decided or expired first, so the customer's next
      // open quote joins today instead of waiting for the old quote's next step day. The
      // UPDATE re-checks the quote, as the step claim does: one still open now isn't stopped.
      const toStop = quoteEnrolmentsToStop(had, openQuotes, today);
      const stopped = new Set<number>();
      for (let i = 0; i < toStop.length; i += 500) {
        const rows = await db.update(sequenceEnrollments)
          .set({ status: "stopped", nextDue: null })
          .where(and(
            eq(sequenceEnrollments.orgId, orgId), inArray(sequenceEnrollments.id, toStop.slice(i, i + 500)), eq(sequenceEnrollments.status, "active"),
            notExists(quoteOpenNow(orgId, today, sequenceEnrollments.quoteId, sequenceEnrollments.contactId)),
          ))
          .returning({ id: sequenceEnrollments.id });
        for (const r of rows) stopped.add(r.id);
        out.stopped += rows.length;
      }
      const activeContacts = new Set(had.filter((e) => e.status === "active" && !stopped.has(e.id)).map((e) => e.contactId));
      const enrolledQuotes = new Set(had.map((e) => e.quoteId).filter((x): x is number => x !== null));
      // Steps count from the quote's date; a quote whose steps are all past has nothing to send.
      const plan = new Map<number, { nextStep: number; nextDue: string }>();
      for (const q of openQuotes) {
        const at = quoteSchedule(q.date, today, stepsOf(s.id));
        if (at) plan.set(q.id, at);
      }
      const joins = quoteJoins(s.activatedAt, today, openQuotes.filter((q) => plan.has(q.id)), activeContacts, enrolledQuotes);
      for (let i = 0; i < joins.length; i += 500) {
        const rows = await db.insert(sequenceEnrollments)
          .values(joins.slice(i, i + 500).map((j) => ({ orgId, sequenceId: s.id, contactId: j.contactId, quoteId: j.quoteId, enrolledAt: today, ...plan.get(j.quoteId)!, status: "active" })))
          .onConflictDoNothing()
          .returning({ id: sequenceEnrollments.id });
        out.enrolled += rows.length;
      }
      continue;
    }
    const ids = whoJoins(s.trigger, s.activatedAt, today, people as ContactFacts[]);
    for (let i = 0; i < ids.length; i += 500) {
      const rows = await db.insert(sequenceEnrollments)
        .values(ids.slice(i, i + 500).map((contactId) => ({ orgId, sequenceId: s.id, contactId, enrolledAt: today, nextStep: 0, nextDue: dueDate(today, first), status: "active" })))
        .onConflictDoNothing()
        .returning({ id: sequenceEnrollments.id });
      out.enrolled += rows.length;
    }
  }

  // 2. Send what's due.
  const due = await db.select().from(sequenceEnrollments)
    .where(and(eq(sequenceEnrollments.orgId, orgId), inArray(sequenceEnrollments.sequenceId, seqIds), eq(sequenceEnrollments.status, "active"), lte(sequenceEnrollments.nextDue, today)))
    .orderBy(asc(sequenceEnrollments.nextDue), asc(sequenceEnrollments.id))
    .limit(PER_ORG_LIMIT);
  if (due.length === 0) return out;

  // The quote behind each due quote follow-up, whatever its status now.
  const dueQuoteIds = [...new Set(due.map((e) => e.quoteId).filter((x): x is number => x !== null))];
  const dueQuotes = dueQuoteIds.length
    ? await db.select(quoteFacts).from(documents).where(and(eq(documents.orgId, orgId), eq(documents.type, "quote"), inArray(documents.id, dueQuoteIds)))
    : [];
  const quoteById = new Map<number, QuoteFacts>(dueQuotes.map((q) => [q.id, q]));

  const promoIds = [...new Set(seqs.map((s) => s.promoCodeId).filter((x): x is number => !!x))];
  const promos = promoIds.length ? await db.select({ id: promoCodes.id, code: promoCodes.code }).from(promoCodes).where(and(eq(promoCodes.orgId, orgId), inArray(promoCodes.id, promoIds))) : [];
  const promoOf = (s: Seq) => promos.find((p) => p.id === s.promoCodeId)?.code ?? null;
  const seqById = new Map(seqs.map((s) => [s.id, s]));
  const sms = await getOrgSmsConfig(orgId);
  // Numbers an opted-out contact holds: no SMS step goes to them through another contact.
  const blockedPhones = sms ? await optedOutPhones(orgId) : new Set<string>();
  // Every marketing text ends with the contact's short opt-out link, as SMS campaigns do.
  const optOut = sms ? { host: await optOutHost(), secret: unsubscribeSecret() } : null;
  const canEmail = !!senderFor(o);
  const now = nowISO();
  const emails: (OutgoingEmail & { stepId: number; quoteId: number | null; sendId: number | null })[] = [];
  const records: (typeof marketingSends.$inferInsert)[] = [];

  for (const e of due) {
    const s = seqById.get(e.sequenceId)!;
    const p = person.get(e.contactId);
    const list = stepsOf(s.id);
    const step = list[e.nextStep];
    // Claim this step first: a second run the same day can't send it again.
    const next = list[e.nextStep + 1];
    // A quote follow-up is about one quote, for the customer it was sent to; it ends when that quote is decided or expires.
    // Keyed on the enrolment too, so changing a sequence's trigger can't strand quote follow-ups.
    const isQuote = s.trigger === "quote_sent" || e.quoteId !== null;
    const quote = e.quoteId !== null ? quoteById.get(e.quoteId) : undefined;
    const quoteGone = isQuote && !quoteStillOpen(quote && quote.contactId === e.contactId ? quote : undefined, today);
    const leave = !p || !step || shouldLeave(s.trigger, e.enrolledAt, p.lastInvoice) || p.consent === "opted_out" || quoteGone;
    // Quote step days count from the quote's date.
    const anchor = isQuote && quote ? quote.date : e.enrolledAt;
    // Re-check the quote in the claim itself: one accepted since it was loaded isn't followed up (next run stops it).
    const stillOpenNow = !leave && isQuote && e.quoteId !== null ? exists(quoteOpenNow(orgId, today, e.quoteId, e.contactId)) : undefined;
    const [claimed] = await db.update(sequenceEnrollments)
      .set(leave ? { status: "stopped", nextDue: null } : next ? { nextStep: e.nextStep + 1, nextDue: dueDate(anchor, next) } : { nextStep: e.nextStep + 1, nextDue: null, status: "done" })
      .where(and(eq(sequenceEnrollments.id, e.id), eq(sequenceEnrollments.nextStep, e.nextStep), eq(sequenceEnrollments.status, "active"), stillOpenNow))
      .returning({ id: sequenceEnrollments.id });
    if (!claimed) continue;
    if (leave) { out.stopped++; continue; }

    const ok = canReceive(step.channel, { consent: p.consent, email: p.email, phone: p.phone });
    const base = { orgId, channel: step.channel, sequenceStepId: step.id, contactId: p.id, quoteId: quote ? quote.id : null, sentAt: now };
    const fill = (text: string) => (quote ? withQuoteNumber(text, quote.number) : text);
    if (!ok.ok) { records.push({ ...base, toAddress: p.email ?? p.phone ?? "", status: "skipped", error: ok.reason }); out.skipped++; continue; }
    if (step.channel === "email") {
      if (!canEmail) { records.push({ ...base, toAddress: ok.to, status: "skipped", error: "sending domain not verified" }); out.skipped++; continue; }
      let sendId: number | null = null;
      if (quote) {
        sendId = await claimQuoteSend({ ...base, quoteId: quote.id, toAddress: ok.to }, list.map((x) => x.id));
        if (sendId === null) { out.skipped++; continue; }
      }
      emails.push({ recipient: { contactId: p.id, name: p.name, email: ok.to }, subject: fill(step.subject ?? ""), body: fill(step.body), promoCode: promoOf(s), stepId: step.id, quoteId: base.quoteId, sendId });
    } else {
      if (!sms) { records.push({ ...base, toAddress: ok.to, status: "skipped", error: "SMS not set up" }); out.skipped++; continue; }
      const phone = normalizeKePhone(ok.to);
      if (phone && blockedPhones.has(phone)) { records.push({ ...base, toAddress: phone, status: "skipped", error: "number opted out" }); out.skipped++; continue; }
      // Rendered as a campaign text is (a name that would make it too long becomes "there"), before any claim.
      const rendered = renderForRecipient(fill(step.body), { name: p.name, business: o.name, promoCode: promoOf(s), link: optOutLink(optOut!.host, p.id, optOut!.secret) });
      if ("error" in rendered) { records.push({ ...base, toAddress: ok.to, status: "skipped", error: rendered.error }); out.skipped++; continue; }
      let sendId: number | null = null;
      if (quote) {
        sendId = await claimQuoteSend({ ...base, quoteId: quote.id, toAddress: ok.to }, list.map((x) => x.id));
        if (sendId === null) { out.skipped++; continue; }
      }
      const r = await sendSms(sms, ok.to, rendered.text).catch((err): SmsResult => ({ ok: false, error: String(err) }));
      // No answer from the provider: `unknown`, which blocks any resend like `sent` does.
      const status = sendStatus(r);
      const result = { status, providerId: r.providerRef ?? null, error: r.ok ? null : (r.error ?? "failed").slice(0, 300) };
      if (sendId !== null) await db.update(marketingSends).set(result).where(eq(marketingSends.id, sendId));
      else records.push({ ...base, toAddress: ok.to, ...result });
      if (status === "sent") out.sent++; else if (status === "unknown") out.unknown++; else out.failed++;
    }
  }

  if (emails.length) {
    const claimedIds = emails.map((m) => m.sendId).filter((x): x is number => x !== null);
    let res: Awaited<ReturnType<typeof sendMarketingEmails>>;
    try {
      res = await sendMarketingEmails(o, emails);
    } catch (err) {
      // Don't leave claimed quote sends in "sending": that would block manual follow-ups for days.
      if (claimedIds.length) await db.update(marketingSends).set({ status: "failed", error: String(err).slice(0, 300) }).where(inArray(marketingSends.id, claimedIds));
      throw err;
    }
    for (const [i, r] of res.entries()) {
      const m = emails[i];
      const result = { status: r.ok ? "sent" : "failed", providerId: r.providerId, error: r.error };
      if (m.sendId !== null) await db.update(marketingSends).set(result).where(eq(marketingSends.id, m.sendId));
      else records.push({ orgId, channel: "email", sequenceStepId: m.stepId, quoteId: m.quoteId, contactId: r.contactId, toAddress: r.to, ...result, sentAt: now });
      if (r.ok) out.sent++; else out.failed++;
    }
  }
  for (let i = 0; i < records.length; i += 500) await db.insert(marketingSends).values(records.slice(i, i + 500));
  return out;
}
