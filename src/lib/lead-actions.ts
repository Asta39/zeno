"use server";

import { db, org, trackedLinks, leadForms, bioLinks, marketingCampaigns, members, socialPosts } from "@/db";
import { and, eq, asc } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { withOrg, currentOrgId, getOrg } from "@/lib/org";
import { getAccess, type Access } from "@/lib/access";
import { assertNotDemoGuest } from "@/lib/demo";
import { logAudit } from "@/lib/audit";
import { nowISO } from "@/lib/money";
import { LEAD_SOURCES } from "@/lib/marketing";
import { appOrigin } from "@/lib/receipts/tokens";
import { LINK_MEDIUMS, randomCode, cleanCustomCode, slugify, validateDestination } from "@/lib/leads";

type Result<T = object> = ({ error?: undefined } & T) | { error: string };
const fail = (e: unknown, fallback: string) => ({ error: e instanceof Error ? e.message : fallback });

async function guard(what: string): Promise<Access> {
  const access = await getAccess();
  if (!access?.perms.has("marketing")) throw new Error("You don't have access to Marketing");
  await assertNotDemoGuest(what);
  return access;
}
const done = () => revalidatePath("/marketing", "layout");

/** The org's public address (/p/<slug>), created on first use. */
async function ensureSlug(): Promise<string> {
  const o = await getOrg();
  if (o.portalSlug) return o.portalSlug;
  const base = slugify(o.name, "business").padEnd(3, "0");
  for (let i = 0; i < 5; i++) {
    const candidate = i === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      await db.update(org).set({ portalSlug: candidate }).where(eq(org.id, o.id));
      return candidate;
    } catch {
      // taken by another business: try with a suffix
    }
  }
  throw new Error("Couldn't create your public page address. Try again.");
}

async function ownedCampaign(id: number | null | undefined) {
  if (!id) return null;
  const [c] = await db.select({ id: marketingCampaigns.id }).from(marketingCampaigns).where(and(eq(marketingCampaigns.orgId, currentOrgId()), eq(marketingCampaigns.id, id)));
  if (!c) throw new Error("Campaign not found");
  return c.id;
}

/** Insert a tracked link with a fresh random code (retrying on the rare clash). */
async function insertLink(values: Omit<typeof trackedLinks.$inferInsert, "code" | "orgId" | "createdAt">, custom?: string | null) {
  const orgId = currentOrgId();
  if (custom) {
    const [taken] = await db.select({ id: trackedLinks.id }).from(trackedLinks).where(eq(trackedLinks.code, custom));
    if (taken) throw new Error("That short code is taken. Try another.");
    const [row] = await db.insert(trackedLinks).values({ orgId, code: custom, createdAt: nowISO(), ...values }).returning();
    return row;
  }
  for (let i = 0; i < 5; i++) {
    try {
      const [row] = await db.insert(trackedLinks).values({ orgId, code: randomCode(), createdAt: nowISO(), ...values }).returning();
      return row;
    } catch (e) {
      if (i === 4) throw e;
    }
  }
  throw new Error("Couldn't create the link");
}

// ── Tracked links ───────────────────────────────────────────────────────────

export interface LinkInput {
  id?: number;
  label: string;
  destination: string;
  source: string | null;
  medium: string | null;
  marketingCampaignId: number | null;
  socialPostId?: number | null;
  code?: string | null;
}

/** Hosts this app answers on, so a pasted full link to our own page counts as ours. */
async function ownHosts(): Promise<string[]> {
  const hosts = new Set(["zenobooks.co.ke", "www.zenobooks.co.ke"]);
  try {
    hosts.add(new URL(await appOrigin()).hostname);
  } catch {}
  return [...hosts];
}

export async function saveTrackedLinkAction(input: LinkInput): Promise<Result<{ id: number; code: string }>> {
  try {
    return await withOrg(async () => {
      await guard("save a tracked link");
      const orgId = currentOrgId();
      const label = input.label.trim();
      if (!label) throw new Error("Give the link a name you'll recognise, like “IG bio, December”");
      const slug = await ensureSlug();
      const destination = validateDestination(input.destination, slug, await ownHosts());
      if (input.source && !LEAD_SOURCES.includes(input.source as (typeof LEAD_SOURCES)[number])) throw new Error("Pick a source from the list");
      if (input.medium && !LINK_MEDIUMS.some((m) => m.key === input.medium)) throw new Error("Pick where the link is used");
      const campaignId = await ownedCampaign(input.marketingCampaignId);
      if (input.socialPostId) {
        const [p] = await db.select({ id: socialPosts.id }).from(socialPosts).where(and(eq(socialPosts.orgId, orgId), eq(socialPosts.id, input.socialPostId)));
        if (!p) throw new Error("Post not found");
      }
      const values = { label, destination, source: input.source || null, medium: input.medium || null, marketingCampaignId: campaignId, socialPostId: input.socialPostId || null };
      if (input.id) {
        // The code never changes once made: it may already be printed on a poster.
        const res = await db.update(trackedLinks).set(values).where(and(eq(trackedLinks.orgId, orgId), eq(trackedLinks.id, input.id))).returning();
        if (!res.length) throw new Error("Link not found");
        done();
        return { id: res[0].id, code: res[0].code };
      }
      let custom: string | null = null;
      if (input.code?.trim()) {
        custom = cleanCustomCode(input.code);
        if (!custom) throw new Error("Short codes are 3–32 letters, numbers or dashes");
      }
      const row = await insertLink(values, custom);
      await logAudit({ action: "create", module: "marketing", recordId: row.id, recordLabel: `Tracked link ${row.code}: ${label}` });
      done();
      return { id: row.id, code: row.code };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not save the link");
  }
}

export async function setTrackedLinkActiveAction(id: number, active: boolean): Promise<Result> {
  try {
    return await withOrg(async () => {
      await guard("turn a link on or off");
      const res = await db.update(trackedLinks).set({ active }).where(and(eq(trackedLinks.orgId, currentOrgId()), eq(trackedLinks.id, id))).returning({ code: trackedLinks.code });
      if (!res.length) throw new Error("Link not found");
      await logAudit({ action: "update", module: "marketing", recordId: id, recordLabel: `Tracked link ${res[0].code} ${active ? "on" : "off"}` });
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not update the link");
  }
}

// ── Lead forms ──────────────────────────────────────────────────────────────

export interface FormInput {
  id?: number;
  title: string;
  slug?: string | null;
  intro: string | null;
  askEmail: boolean;
  requireEmail: boolean;
  askCompany: boolean;
  askMessage: boolean;
  askSource: boolean;
  consentText: string | null;
  thankYou: string | null;
  marketingCampaignId: number | null;
  assignMemberId: number | null;
}

export async function saveLeadFormAction(input: FormInput): Promise<Result<{ id: number; slug: string }>> {
  try {
    return await withOrg(async () => {
      await guard("save a lead form");
      const orgId = currentOrgId();
      await ensureSlug();
      const title = input.title.trim();
      if (!title) throw new Error("Give the form a title people will see, like “Get a quote”");
      const slug = slugify(input.slug?.trim() || title);
      if (slug.length < 2) throw new Error("The form address needs at least two letters");
      const campaignId = await ownedCampaign(input.marketingCampaignId);
      if (input.assignMemberId) {
        const [m] = await db.select({ id: members.id }).from(members).where(and(eq(members.orgId, orgId), eq(members.id, input.assignMemberId)));
        if (!m) throw new Error("Team member not found");
      }
      const [clash] = await db.select({ id: leadForms.id }).from(leadForms).where(and(eq(leadForms.orgId, orgId), eq(leadForms.slug, slug)));
      if (clash && clash.id !== input.id) throw new Error("Another form already uses that address. Change the title or address.");
      const values = {
        title, slug,
        intro: input.intro?.trim() || null,
        askEmail: input.askEmail || input.requireEmail,
        requireEmail: input.requireEmail,
        askCompany: input.askCompany,
        askMessage: input.askMessage,
        askSource: input.askSource,
        consentText: input.consentText?.trim() || null,
        thankYou: input.thankYou?.trim() || null,
        marketingCampaignId: campaignId,
        assignMemberId: input.assignMemberId || null,
      };
      let id = input.id;
      if (id) {
        const res = await db.update(leadForms).set(values).where(and(eq(leadForms.orgId, orgId), eq(leadForms.id, id))).returning({ id: leadForms.id });
        if (!res.length) throw new Error("Form not found");
      } else {
        [{ id }] = await db.insert(leadForms).values({ orgId, ...values, createdAt: nowISO() }).returning({ id: leadForms.id });
      }
      await logAudit({ action: input.id ? "update" : "create", module: "marketing", recordId: id, recordLabel: `Lead form: ${title}` });
      done();
      return { id: id!, slug };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not save the form");
  }
}

export async function setLeadFormActiveAction(id: number, active: boolean): Promise<Result> {
  try {
    return await withOrg(async () => {
      await guard("turn a form on or off");
      const res = await db.update(leadForms).set({ active }).where(and(eq(leadForms.orgId, currentOrgId()), eq(leadForms.id, id))).returning({ id: leadForms.id });
      if (!res.length) throw new Error("Form not found");
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not update the form");
  }
}

// ── Link-in-bio ─────────────────────────────────────────────────────────────

export async function saveBioSettingsAction(input: { enabled: boolean; headline: string | null; text: string | null; formId: number | null }): Promise<Result<{ slug: string }>> {
  try {
    return await withOrg(async () => {
      await guard("change the link-in-bio page");
      const orgId = currentOrgId();
      const slug = await ensureSlug();
      if (input.formId) {
        const [f] = await db.select({ id: leadForms.id }).from(leadForms).where(and(eq(leadForms.orgId, orgId), eq(leadForms.id, input.formId)));
        if (!f) throw new Error("Form not found");
      }
      await db.update(org).set({
        bioEnabled: input.enabled,
        bioHeadline: input.headline?.trim().slice(0, 80) || null,
        bioText: input.text?.trim().slice(0, 300) || null,
        bioFormId: input.formId || null,
      }).where(eq(org.id, orgId));
      await logAudit({ action: "update", module: "marketing", recordId: orgId, recordLabel: `Link-in-bio page ${input.enabled ? "on" : "off"}` });
      done();
      return { slug };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not save the page");
  }
}

/** A bio button is a tracked link (medium "bio"), so its clicks count like any other. */
export async function addBioLinkAction(input: { label: string; destination: string; source: string | null; marketingCampaignId: number | null }): Promise<Result> {
  try {
    return await withOrg(async () => {
      await guard("add a link-in-bio button");
      const orgId = currentOrgId();
      const label = input.label.trim();
      if (!label) throw new Error("Give the button a label");
      const slug = await ensureSlug();
      const destination = validateDestination(input.destination, slug, await ownHosts());
      const campaignId = await ownedCampaign(input.marketingCampaignId);
      const link = await insertLink({ label: `Bio: ${label}`, destination, source: input.source || "Instagram", medium: "bio", marketingCampaignId: campaignId, socialPostId: null });
      const existing = await db.select({ id: bioLinks.id }).from(bioLinks).where(eq(bioLinks.orgId, orgId));
      await db.insert(bioLinks).values({ orgId, trackedLinkId: link.id, label, sortOrder: existing.length });
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not add the button");
  }
}

export async function updateBioLinkAction(id: number, change: { active?: boolean; move?: -1 | 1; remove?: boolean }): Promise<Result> {
  try {
    return await withOrg(async () => {
      await guard("change a link-in-bio button");
      const orgId = currentOrgId();
      const list = await db.select().from(bioLinks).where(eq(bioLinks.orgId, orgId)).orderBy(asc(bioLinks.sortOrder), asc(bioLinks.id));
      const i = list.findIndex((b) => b.id === id);
      if (i < 0) throw new Error("Button not found");
      if (change.remove) {
        // The tracked link stays (it may be shared elsewhere); only the button goes.
        await db.delete(bioLinks).where(and(eq(bioLinks.orgId, orgId), eq(bioLinks.id, id)));
      } else if (change.active !== undefined) {
        await db.update(bioLinks).set({ active: change.active }).where(and(eq(bioLinks.orgId, orgId), eq(bioLinks.id, id)));
      } else if (change.move) {
        const j = i + change.move;
        if (j >= 0 && j < list.length) {
          const order = list.map((b) => b.id);
          [order[i], order[j]] = [order[j], order[i]];
          await db.transaction(async (tx) => {
            for (let k = 0; k < order.length; k++) await tx.update(bioLinks).set({ sortOrder: k }).where(and(eq(bioLinks.orgId, orgId), eq(bioLinks.id, order[k])));
          });
        }
      }
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not change the button");
  }
}
