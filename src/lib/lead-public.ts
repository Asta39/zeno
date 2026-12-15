"use server";

/**
 * Public lead-form submission. No login: anyone with the link can sign up.
 * Guarded by the /p/ rate limit in middleware, a honeypot field and a
 * minimum fill time. Never overwrites an existing contact's details.
 */
import { db, contacts, leadForms, leadFormSubmissions, trackedLinks, activities } from "@/db";
import { and, eq, sql } from "drizzle-orm";
import { getOrgBySlug } from "@/lib/portal";
import { nowISO, todayISO } from "@/lib/money";
import { notifyOrg, notifyMembers } from "@/lib/notifications";
import { attributeLead, cleanKePhone, validEmail } from "@/lib/leads";

export interface LeadSubmission {
  name: string;
  phone: string;
  email?: string;
  company?: string;
  message?: string;
  heardFrom?: string;
  consent?: boolean;
  ref?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  /** Honeypot: hidden from people, filled by bots. */
  website?: string;
  /** When the form was rendered (ms since epoch). */
  startedAt?: number;
}

const clip = (s: string | null | undefined, n: number) => (s ?? "").trim().slice(0, n);

export async function submitLeadAction(slug: string, formSlug: string, input: LeadSubmission): Promise<{ ok: true; thankYou: string | null } | { error: string }> {
  try {
    const o = await getOrgBySlug(slug);
    if (!o) return { error: "This form isn't available." };
    const [form] = await db.select().from(leadForms).where(and(eq(leadForms.orgId, o.id), eq(leadForms.slug, formSlug), eq(leadForms.active, true)));
    if (!form) return { error: "This form isn't taking sign-ups right now." };

    // Bots: fill the hidden field, or submit faster than a person can type.
    if (input.website?.trim() || (input.startedAt && Date.now() - input.startedAt < 2500)) {
      return { ok: true, thankYou: form.thankYou };
    }

    const name = clip(input.name, 120);
    if (name.length < 2) return { error: "Please enter your name." };
    const phone = cleanKePhone(input.phone ?? "");
    if (!phone) return { error: "Please enter a Kenyan mobile number, like 0712 345 678." };
    const email = clip(input.email, 160).toLowerCase();
    if (form.requireEmail && !email) return { error: "Please enter your email." };
    if (email && !validEmail(email)) return { error: "That email address doesn't look right." };
    const company = form.askCompany ? clip(input.company, 120) : "";
    const message = form.askMessage ? clip(input.message, 2000) : "";
    const heardFrom = form.askSource ? clip(input.heardFrom, 60) || null : null;
    const consent = !!input.consent;

    const ref = clip(input.ref, 32).toLowerCase() || null;
    const [link] = ref
      ? await db.select().from(trackedLinks).where(and(eq(trackedLinks.code, ref), eq(trackedLinks.orgId, o.id)))
      : [];
    const utmSource = clip(input.utmSource, 60) || null;
    const att = attributeLead({ formTitle: form.title, answer: heardFrom, link: link ?? null, utmSource, formCampaignId: form.marketingCampaignId });
    const now = nowISO();
    const last9 = phone.slice(-9);

    const result = await db.transaction(async (tx) => {
      const [existing] = await tx.select({ id: contacts.id, consent: contacts.marketingConsent }).from(contacts).where(and(
        eq(contacts.orgId, o.id),
        sql`(right(regexp_replace(coalesce(${contacts.phone}, ''), '\\D', '', 'g'), 9) = ${last9}${email ? sql` or lower(${contacts.email}) = ${email}` : sql``})`,
      )).limit(1);

      let contactId: number;
      let isNew = false;
      if (existing) {
        contactId = existing.id;
        // A fresh, ticked consent box is an explicit yes, even after an earlier opt-out.
        if (consent && existing.consent !== "granted") {
          await tx.update(contacts).set({ marketingConsent: "granted", marketingConsentAt: now }).where(and(eq(contacts.orgId, o.id), eq(contacts.id, contactId)));
        }
      } else {
        const [row] = await tx.insert(contacts).values({
          orgId: o.id,
          kind: "customer",
          displayName: name,
          companyName: company || null,
          email: email || null,
          phone: `+${phone}`,
          source: att.source,
          sourceDetail: att.sourceDetail,
          marketingCampaignId: att.campaignId,
          marketingConsent: consent ? "granted" : "unknown",
          marketingConsentAt: consent ? now : null,
          firstLinkId: link?.id ?? null,
          assignedMemberId: form.assignMemberId,
          nextFollowUpAt: todayISO(),
          createdAt: now,
        }).returning({ id: contacts.id });
        contactId = row.id;
        isNew = true;
      }

      const lines = [`Signed up through the "${form.title}" form${isNew ? "" : " (already a contact)"}.`];
      if (heardFrom) lines.push(`Heard about us: ${heardFrom}`);
      if (link) lines.push(`Came through link: ${link.label}`);
      if (message) lines.push(`Message: ${message}`);
      if (consent) lines.push("Agreed to marketing messages.");
      await tx.insert(activities).values({ orgId: o.id, contactId, kind: "note", content: lines.join("\n"), date: todayISO(), createdAt: now });
      await tx.insert(leadFormSubmissions).values({
        orgId: o.id, formId: form.id, contactId, linkId: link?.id ?? null, newContact: isNew,
        utmSource, utmMedium: clip(input.utmMedium, 60) || null, utmCampaign: clip(input.utmCampaign, 80) || null, createdAt: now,
      });
      return { contactId, isNew };
    });

    const title = result.isNew ? "New lead from your form" : "Form sign-up from an existing contact";
    const body = `${name} signed up through "${form.title}".`;
    const href = `/contacts/${result.contactId}`;
    if (form.assignMemberId) await notifyMembers(o.id, [form.assignMemberId], title, body, href);
    else await notifyOrg(o.id, ["admin", "marketer", "sales"], title, body, href);

    return { ok: true, thankYou: form.thankYou };
  } catch (e) {
    console.error("lead form submit failed", e);
    return { error: "Something went wrong. Please try again in a minute." };
  }
}
