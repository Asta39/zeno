"use server";

import { db, marketingCampaigns, promoCodes, contacts, documents, campaigns, customerGroups, contactGroupMemberships } from "@/db";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { withOrg, currentOrgId } from "@/lib/org";
import { getAccess } from "@/lib/access";
import { assertNotDemoGuest } from "@/lib/demo";
import { logAudit } from "@/lib/audit";
import { nowISO, todayISO } from "@/lib/money";
import { LEAD_SOURCES, CAMPAIGN_STATUSES, cleanPromoCode } from "@/lib/marketing";
import { loadMarketingData, segmentCustomers, SEGMENTS, type SegmentKey } from "@/lib/marketing-data";

type Result<T = object> = ({ error?: undefined } & T) | { error: string };

async function guard(what: string) {
  const access = await getAccess();
  if (!access?.perms.has("marketing")) throw new Error("You don't have access to Marketing");
  await assertNotDemoGuest(what);
  return access;
}

const fail = (e: unknown, fallback: string) => ({ error: e instanceof Error ? e.message : fallback });

// ── Campaigns ───────────────────────────────────────────────────────────────

export interface CampaignInput {
  id?: number;
  name: string;
  channel?: string | null;
  goal?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  budgetCents?: number;
  status?: string;
  notes?: string | null;
}

export async function saveMarketingCampaignAction(input: CampaignInput): Promise<Result<{ id: number }>> {
  try {
    return await withOrg(async () => {
      const access = await guard("save a campaign");
      const orgId = currentOrgId();
      const name = input.name.trim();
      if (!name) throw new Error("Give the campaign a name");
      if (input.channel && !LEAD_SOURCES.includes(input.channel as (typeof LEAD_SOURCES)[number])) throw new Error("Pick a channel from the list");
      if (input.startDate && input.endDate && input.endDate < input.startDate) throw new Error("The end date is before the start date");
      const status = CAMPAIGN_STATUSES.some((s) => s.key === input.status) ? input.status! : "active";
      // Only roles that can see marketing money set or change the budget.
      const canMoney = access.perms.has("marketing_financials") || access.perms.has("financials");
      const budgetCents = Math.max(0, Math.round(input.budgetCents ?? 0));
      const values = {
        name,
        channel: input.channel || null,
        goal: input.goal?.trim() || null,
        startDate: input.startDate || null,
        endDate: input.endDate || null,
        status,
        notes: input.notes?.trim() || null,
        ...(canMoney ? { budgetCents } : {}),
      };
      let id = input.id;
      if (id) {
        const res = await db.update(marketingCampaigns).set(values)
          .where(and(eq(marketingCampaigns.orgId, orgId), eq(marketingCampaigns.id, id))).returning({ id: marketingCampaigns.id });
        if (!res.length) throw new Error("Campaign not found");
      } else {
        const [row] = await db.insert(marketingCampaigns)
          .values({ orgId, ...values, createdByMemberId: access.memberId, createdAt: nowISO() })
          .returning({ id: marketingCampaigns.id });
        id = row.id;
      }
      await logAudit({ action: input.id ? "update" : "create", module: "marketing", recordId: id, recordLabel: name });
      revalidatePath("/marketing", "layout");
      return { id: id! };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not save the campaign");
  }
}

/** Deletes a campaign nothing points at yet; one with leads, sales, spend,
 *  codes or SMS blasts can only be marked finished, so history keeps its credit. */
export async function deleteMarketingCampaignAction(id: number): Promise<Result> {
  try {
    return await withOrg(async () => {
      await guard("delete a campaign");
      const orgId = currentOrgId();
      const [mc] = await db.select().from(marketingCampaigns).where(and(eq(marketingCampaigns.orgId, orgId), eq(marketingCampaigns.id, id))).limit(1);
      if (!mc) throw new Error("Campaign not found");
      const [c, d, p, s] = await Promise.all([
        db.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.orgId, orgId), eq(contacts.marketingCampaignId, id))).limit(1),
        db.select({ id: documents.id }).from(documents).where(and(eq(documents.orgId, orgId), eq(documents.marketingCampaignId, id))).limit(1),
        db.select({ id: promoCodes.id }).from(promoCodes).where(and(eq(promoCodes.orgId, orgId), eq(promoCodes.marketingCampaignId, id))).limit(1),
        db.select({ id: campaigns.id }).from(campaigns).where(and(eq(campaigns.orgId, orgId), eq(campaigns.marketingCampaignId, id))).limit(1),
      ]);
      if (c.length || d.length || p.length || s.length) {
        throw new Error("Contacts, documents, promo codes or SMS blasts are linked to this campaign. Mark it finished instead.");
      }
      await db.delete(marketingCampaigns).where(and(eq(marketingCampaigns.orgId, orgId), eq(marketingCampaigns.id, id)));
      await logAudit({ action: "delete", module: "marketing", recordId: id, recordLabel: mc.name });
      revalidatePath("/marketing", "layout");
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not delete the campaign");
  }
}

// ── Promo codes ─────────────────────────────────────────────────────────────

export interface PromoInput {
  code: string;
  marketingCampaignId?: number | null;
  partner?: string | null;
  discountType?: "percent" | "fixed" | null;
  /** Percent (0–100) or cents. */
  discountValue?: number;
  validFrom?: string | null;
  validTo?: string | null;
}

export async function createPromoCodeAction(input: PromoInput): Promise<Result<{ id: number }>> {
  try {
    return await withOrg(async () => {
      await guard("create a promo code");
      const orgId = currentOrgId();
      const code = cleanPromoCode(input.code);
      if (!/^[A-Z0-9_-]{3,24}$/.test(code)) throw new Error("Use 3–24 letters, numbers, dashes or underscores for the code");
      const [dupe] = await db.select({ id: promoCodes.id }).from(promoCodes).where(and(eq(promoCodes.orgId, orgId), eq(promoCodes.code, code))).limit(1);
      if (dupe) throw new Error(`${code} already exists`);
      if (input.marketingCampaignId) {
        const [mc] = await db.select({ id: marketingCampaigns.id }).from(marketingCampaigns)
          .where(and(eq(marketingCampaigns.orgId, orgId), eq(marketingCampaigns.id, input.marketingCampaignId))).limit(1);
        if (!mc) throw new Error("That campaign no longer exists");
      }
      const type = input.discountType === "percent" || input.discountType === "fixed" ? input.discountType : null;
      const value = type ? Number(input.discountValue) || 0 : 0;
      if (value < 0) throw new Error("The discount can't be negative");
      if (type === "percent" && value > 100) throw new Error("A percentage discount can't be more than 100%");
      if (input.validFrom && input.validTo && input.validTo < input.validFrom) throw new Error("The end date is before the start date");
      const [row] = await db.insert(promoCodes).values({
        orgId,
        code,
        marketingCampaignId: input.marketingCampaignId || null,
        partner: input.partner?.trim() || null,
        discountType: type && value > 0 ? type : null,
        discountValue: type && value > 0 ? (type === "fixed" ? Math.round(value) : value) : 0,
        validFrom: input.validFrom || null,
        validTo: input.validTo || null,
        createdAt: nowISO(),
      }).returning({ id: promoCodes.id });
      await logAudit({ action: "create", module: "marketing", recordId: row.id, recordLabel: `Promo code ${code}` });
      revalidatePath("/marketing", "layout");
      return { id: row.id };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not create the promo code");
  }
}

export async function setPromoCodeActiveAction(id: number, active: boolean): Promise<Result> {
  try {
    return await withOrg(async () => {
      await guard("change a promo code");
      const orgId = currentOrgId();
      const res = await db.update(promoCodes).set({ active })
        .where(and(eq(promoCodes.orgId, orgId), eq(promoCodes.id, id))).returning({ code: promoCodes.code });
      if (!res.length) throw new Error("Promo code not found");
      await logAudit({ action: "update", module: "marketing", recordId: id, recordLabel: `Promo code ${res[0].code}`, detail: active ? "Turned on" : "Turned off" });
      revalidatePath("/marketing", "layout");
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not update the promo code");
  }
}

// ── Segments → customer groups ──────────────────────────────────────────────

/** Turns a segment (or the combined win-back list) into a customer group, so
 *  an SMS campaign can target it. Re-running refreshes the same group. */
export async function saveSegmentAsGroupAction(key: SegmentKey | "win_back"): Promise<Result<{ groupId: number; members: number; name: string }>> {
  try {
    return await withOrg(async () => {
      await guard("save a segment");
      const orgId = currentOrgId();
      const keys: SegmentKey[] = key === "win_back" ? ["at_risk", "needs_attention", "lapsed"] : [key];
      const label = key === "win_back" ? "Win-back" : SEGMENTS.find((s) => s.key === key)?.name;
      if (!label) throw new Error("Unknown segment");
      const today = todayISO();
      const data = await loadMarketingData(today);
      const ids = segmentCustomers(data, today).filter((m) => keys.includes(m.segment)).map((m) => m.contact.id);
      if (ids.length === 0) throw new Error("Nobody is in this segment right now");

      const name = `Segment · ${label}`;
      let [group] = await db.select({ id: customerGroups.id }).from(customerGroups)
        .where(and(eq(customerGroups.orgId, orgId), eq(customerGroups.name, name))).limit(1);
      if (!group) {
        [group] = await db.insert(customerGroups).values({ orgId, name, createdAt: nowISO() }).returning({ id: customerGroups.id });
      }
      await db.transaction(async (tx) => {
        await tx.delete(contactGroupMemberships).where(and(eq(contactGroupMemberships.orgId, orgId), eq(contactGroupMemberships.groupId, group.id)));
        // Chunked so a large customer base stays within parameter limits.
        for (let i = 0; i < ids.length; i += 500) {
          await tx.insert(contactGroupMemberships).values(ids.slice(i, i + 500).map((contactId) => ({ orgId, contactId, groupId: group.id })));
        }
      });
      await logAudit({ action: "update", module: "marketing", recordId: group.id, recordLabel: name, detail: `${ids.length} customers` });
      revalidatePath("/marketing", "layout");
      revalidatePath("/marketing/sms");
      return { groupId: group.id, members: ids.length, name };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not save the segment");
  }
}
