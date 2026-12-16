"use server";

import { db, socialAccounts, socialFollowerCounts, contentPillars, socialPosts, marketingAssets, marketingCampaigns, members } from "@/db";
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { randomUUID } from "crypto";
import { withOrg, currentOrgId } from "@/lib/org";
import { getAccess, type Access } from "@/lib/access";
import { assertNotDemoGuest } from "@/lib/demo";
import { logAudit } from "@/lib/audit";
import { nowISO, todayISO } from "@/lib/money";
import { notifyOrg, notifyMembers } from "@/lib/notifications";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  SOCIAL_PLATFORMS, POST_FORMATS, ASSET_KINDS, isPostStatus, canMoveTo, needsApprovalFirst, statusLabel,
  parseMetricsCsv, matchImport, type PostStatus, type MetricField,
} from "@/lib/social";

type Result<T = object> = ({ error?: undefined } & T) | { error: string };
const fail = (e: unknown, fallback: string) => ({ error: e instanceof Error ? e.message : fallback });

async function guard(what: string): Promise<Access> {
  const access = await getAccess();
  if (!access?.perms.has("marketing")) throw new Error("You don't have access to Marketing");
  await assertNotDemoGuest(what);
  return access;
}
const canApprove = (a: Access) => a.isOwner || a.perms.has("marketing_approve");
const done = () => revalidatePath("/marketing", "layout");

type OwnedTable = typeof socialAccounts | typeof contentPillars | typeof marketingCampaigns | typeof members;
async function assertOwned(table: OwnedTable, id: number, what: string) {
  const [row] = await db.select({ id: table.id }).from(table).where(and(eq(table.orgId, currentOrgId()), eq(table.id, id))).limit(1);
  if (!row) throw new Error(`${what} not found`);
}

// ── Accounts & followers ────────────────────────────────────────────────────

export async function saveSocialAccountAction(input: { id?: number; platform: string; handle: string; url?: string | null; goal?: string | null; ownerMemberId?: number | null }): Promise<Result<{ id: number }>> {
  try {
    return await withOrg(async () => {
      await guard("save a social account");
      const orgId = currentOrgId();
      if (!SOCIAL_PLATFORMS.some((p) => p.key === input.platform)) throw new Error("Pick a platform");
      const handle = input.handle.trim().replace(/^@?/, "@");
      if (handle.length < 2) throw new Error("Enter the account's handle");
      const url = input.url?.trim() || null;
      if (url && !/^https?:\/\//i.test(url)) throw new Error("The profile link should start with https://");
      if (input.ownerMemberId) await assertOwned(members, input.ownerMemberId, "Owner");
      const values = { platform: input.platform, handle, url, goal: input.goal?.trim() || null, ownerMemberId: input.ownerMemberId || null };
      let id = input.id;
      if (id) {
        const res = await db.update(socialAccounts).set(values).where(and(eq(socialAccounts.orgId, orgId), eq(socialAccounts.id, id))).returning({ id: socialAccounts.id });
        if (!res.length) throw new Error("Account not found");
      } else {
        [{ id }] = await db.insert(socialAccounts).values({ orgId, ...values, createdAt: nowISO() }).returning({ id: socialAccounts.id });
      }
      await logAudit({ action: input.id ? "update" : "create", module: "marketing", recordId: id, recordLabel: `Social account ${handle}` });
      done();
      return { id: id! };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not save the account");
  }
}

export async function archiveSocialAccountAction(id: number, archived: boolean): Promise<Result> {
  try {
    return await withOrg(async () => {
      await guard("archive a social account");
      const res = await db.update(socialAccounts).set({ archived }).where(and(eq(socialAccounts.orgId, currentOrgId()), eq(socialAccounts.id, id))).returning({ h: socialAccounts.handle });
      if (!res.length) throw new Error("Account not found");
      await logAudit({ action: "update", module: "marketing", recordId: id, recordLabel: `${archived ? "Archived" : "Restored"} ${res[0].h}` });
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not update the account");
  }
}

/** Record a follower count; a second count on the same day replaces the first. */
export async function recordFollowersAction(accountId: number, date: string, followers: number): Promise<Result> {
  try {
    return await withOrg(async () => {
      await guard("record followers");
      const orgId = currentOrgId();
      await assertOwned(socialAccounts, accountId, "Account");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayISO()) throw new Error("Pick a date that isn't in the future");
      if (!Number.isInteger(followers) || followers < 0) throw new Error("Followers must be a whole number");
      await db.insert(socialFollowerCounts).values({ orgId, accountId, date, followers })
        .onConflictDoUpdate({ target: [socialFollowerCounts.accountId, socialFollowerCounts.date], set: { followers } });
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not save the follower count");
  }
}

// ── Pillars ─────────────────────────────────────────────────────────────────

export async function savePillarAction(input: { id?: number; name: string; color: string; description?: string | null }): Promise<Result<{ id: number }>> {
  try {
    return await withOrg(async () => {
      await guard("save a content pillar");
      const orgId = currentOrgId();
      const name = input.name.trim();
      if (!name) throw new Error("Give the pillar a name");
      const color = /^#[0-9a-f]{6}$/i.test(input.color) ? input.color : "#6366f1";
      const values = { name, color, description: input.description?.trim() || null };
      let id = input.id;
      if (id) {
        const res = await db.update(contentPillars).set(values).where(and(eq(contentPillars.orgId, orgId), eq(contentPillars.id, id))).returning({ id: contentPillars.id });
        if (!res.length) throw new Error("Pillar not found");
      } else {
        [{ id }] = await db.insert(contentPillars).values({ orgId, ...values, createdAt: nowISO() }).returning({ id: contentPillars.id });
      }
      done();
      return { id: id! };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not save the pillar");
  }
}

export async function archivePillarAction(id: number, archived: boolean): Promise<Result> {
  try {
    return await withOrg(async () => {
      await guard("archive a pillar");
      const res = await db.update(contentPillars).set({ archived }).where(and(eq(contentPillars.orgId, currentOrgId()), eq(contentPillars.id, id))).returning({ id: contentPillars.id });
      if (!res.length) throw new Error("Pillar not found");
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not update the pillar");
  }
}

// ── Posts ───────────────────────────────────────────────────────────────────

export interface PostInput {
  id?: number;
  accountId: number | null;
  title: string;
  format: string | null;
  pillarId: number | null;
  caption: string | null;
  link: string | null;
  assetIds: number[];
  marketingCampaignId: number | null;
  assigneeMemberId: number | null;
  planDate: string | null;
  planTime: string | null;
  paid: boolean;
}

export async function savePostAction(input: PostInput): Promise<Result<{ id: number }>> {
  try {
    return await withOrg(async () => {
      const access = await guard("save a post");
      const orgId = currentOrgId();
      const title = input.title.trim();
      if (!title) throw new Error("Give the post a working title");
      if (input.format && !POST_FORMATS.some((f) => f.key === input.format)) throw new Error("Pick a format");
      if (input.planDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.planDate)) throw new Error("Pick a valid date");
      if (input.planTime && !/^\d{2}:\d{2}$/.test(input.planTime)) throw new Error("Pick a valid time");
      const link = input.link?.trim() || null;
      if (link && !/^https?:\/\//i.test(link)) throw new Error("The link should start with https://");
      if (input.accountId) await assertOwned(socialAccounts, input.accountId, "Account");
      if (input.pillarId) await assertOwned(contentPillars, input.pillarId, "Pillar");
      if (input.marketingCampaignId) await assertOwned(marketingCampaigns, input.marketingCampaignId, "Campaign");
      if (input.assigneeMemberId) await assertOwned(members, input.assigneeMemberId, "Assignee");
      const assetIds = [...new Set(input.assetIds.filter((n) => Number.isInteger(n)))];
      if (assetIds.length) {
        const found = await db.select({ id: marketingAssets.id }).from(marketingAssets).where(and(eq(marketingAssets.orgId, orgId), inArray(marketingAssets.id, assetIds)));
        if (found.length !== assetIds.length) throw new Error("One of the assets wasn't found");
      }
      const values = {
        accountId: input.accountId || null,
        title,
        format: input.format || null,
        pillarId: input.pillarId || null,
        caption: input.caption?.trim() || null,
        link,
        assetIds: assetIds.length ? JSON.stringify(assetIds) : null,
        marketingCampaignId: input.marketingCampaignId || null,
        assigneeMemberId: input.assigneeMemberId || null,
        planDate: input.planDate || null,
        planTime: input.planTime || null,
        paid: !!input.paid,
        updatedAt: nowISO(),
      };
      let id = input.id;
      if (id) {
        const [cur] = await db.select({ status: socialPosts.status }).from(socialPosts).where(and(eq(socialPosts.orgId, orgId), eq(socialPosts.id, id)));
        if (!cur) throw new Error("Post not found");
        // Editing an approved post sends it back for review, unless the editor can approve.
        const reopen = (cur.status === "approved" || cur.status === "scheduled") && !canApprove(access);
        await db.update(socialPosts).set({ ...values, ...(reopen ? { status: "in_review", approvedByMemberId: null, approvedAt: null } : {}) })
          .where(and(eq(socialPosts.orgId, orgId), eq(socialPosts.id, id)));
      } else {
        [{ id }] = await db.insert(socialPosts).values({ orgId, ...values, status: "idea", createdByMemberId: access.memberId, createdAt: nowISO() }).returning({ id: socialPosts.id });
      }
      await logAudit({ action: input.id ? "update" : "create", module: "marketing", recordId: id, recordLabel: `Post: ${title}` });
      done();
      return { id: id! };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not save the post");
  }
}

/** Move a post through idea → drafting → in review → approved → scheduled → posted. */
export async function movePostAction(id: number, to: string, note?: string | null): Promise<Result> {
  try {
    return await withOrg(async () => {
      const access = await guard("change a post's status");
      const orgId = currentOrgId();
      if (!isPostStatus(to)) throw new Error("Unknown status");
      const [post] = await db.select().from(socialPosts).where(and(eq(socialPosts.orgId, orgId), eq(socialPosts.id, id)));
      if (!post) throw new Error("Post not found");
      const approver = canApprove(access);
      if (!canMoveTo(to, approver)) throw new Error("Only someone who can approve posts can do that. Send it for review instead.");
      if (needsApprovalFirst(post.status, to, approver)) throw new Error("This post hasn't been approved yet. Send it for review first.");
      if (to === "in_review" && !post.caption && !post.assetIds) throw new Error("Add a caption or an asset before sending it for review");
      const patch: Partial<typeof socialPosts.$inferInsert> = { status: to as PostStatus, updatedAt: nowISO() };
      if (to === "approved") { patch.approvedByMemberId = access.memberId; patch.approvedAt = nowISO(); patch.reviewNote = note?.trim() || null; }
      if (to === "drafting" && post.status === "in_review") patch.reviewNote = note?.trim() || null;
      if (to === "posted" && !post.postedAt) patch.postedAt = `${todayISO()}T${post.planTime ?? new Date().toTimeString().slice(0, 5)}`;
      await db.update(socialPosts).set(patch).where(and(eq(socialPosts.orgId, orgId), eq(socialPosts.id, id)));

      const link = `/marketing/social/${id}`;
      if (to === "in_review") {
        await notifyOrg(orgId, ["admin"], "Post waiting for approval", `${access.memberName} sent "${post.title}" for review.`, link);
      } else if (post.status === "in_review" && (to === "approved" || to === "drafting")) {
        const who = [post.createdByMemberId, post.assigneeMemberId].filter((m): m is number => !!m && m !== access.memberId);
        const verdict = to === "approved" ? "approved" : "sent back";
        await notifyMembers(orgId, [...new Set(who)], `Post ${verdict}`, `"${post.title}" was ${verdict}${note?.trim() ? `: ${note.trim()}` : "."}`, link);
      }
      await logAudit({ action: "update", module: "marketing", recordId: id, recordLabel: `Post "${post.title}" → ${statusLabel(to)}` });
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not change the status");
  }
}

/** Record that a post went out: when, and its public link. */
export async function markPostedAction(id: number, postedAt: string, postUrl: string | null): Promise<Result> {
  try {
    return await withOrg(async () => {
      const access = await guard("mark a post as posted");
      const orgId = currentOrgId();
      const [post] = await db.select().from(socialPosts).where(and(eq(socialPosts.orgId, orgId), eq(socialPosts.id, id)));
      if (!post) throw new Error("Post not found");
      if (needsApprovalFirst(post.status, "posted", canApprove(access))) throw new Error("This post hasn't been approved yet. Send it for review first.");
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(postedAt)) throw new Error("Pick the date and time it went out");
      const url = postUrl?.trim() || null;
      if (url && !/^https?:\/\//i.test(url)) throw new Error("The post link should start with https://");
      await db.update(socialPosts).set({ status: "posted", postedAt, postUrl: url, updatedAt: nowISO() }).where(and(eq(socialPosts.orgId, orgId), eq(socialPosts.id, id)));
      await logAudit({ action: "update", module: "marketing", recordId: id, recordLabel: `Post "${post.title}" posted` });
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not save");
  }
}

export type MetricsInput = Partial<Record<MetricField | "leads", number | null>>;
const METRIC_COLUMNS = ["reach", "impressions", "views", "likes", "comments", "shares", "saves", "profileVisits", "linkClicks", "messages", "leads"] as const;

function cleanMetrics(m: MetricsInput) {
  const out: Partial<Record<(typeof METRIC_COLUMNS)[number], number | null>> = {};
  for (const k of METRIC_COLUMNS) {
    if (!(k in m)) continue;
    const v = m[k];
    if (v === null || v === undefined) { out[k] = null; continue; }
    if (!Number.isFinite(v) || v < 0) throw new Error("Results must be whole numbers of 0 or more");
    out[k] = Math.round(v);
  }
  return out;
}

export async function savePostMetricsAction(id: number, metrics: MetricsInput): Promise<Result> {
  try {
    return await withOrg(async () => {
      await guard("save post results");
      const orgId = currentOrgId();
      const res = await db.update(socialPosts).set({ ...cleanMetrics(metrics), metricsUpdatedAt: nowISO() })
        .where(and(eq(socialPosts.orgId, orgId), eq(socialPosts.id, id))).returning({ id: socialPosts.id });
      if (!res.length) throw new Error("Post not found");
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not save the results");
  }
}

export async function duplicatePostAction(id: number, accountId: number | null): Promise<Result<{ id: number }>> {
  try {
    return await withOrg(async () => {
      const access = await guard("duplicate a post");
      const orgId = currentOrgId();
      const [p] = await db.select().from(socialPosts).where(and(eq(socialPosts.orgId, orgId), eq(socialPosts.id, id)));
      if (!p) throw new Error("Post not found");
      if (accountId) await assertOwned(socialAccounts, accountId, "Account");
      const [row] = await db.insert(socialPosts).values({
        orgId, accountId: accountId || null, title: p.title, format: p.format, pillarId: p.pillarId, caption: p.caption, link: p.link,
        assetIds: p.assetIds, marketingCampaignId: p.marketingCampaignId, status: "drafting", assigneeMemberId: p.assigneeMemberId,
        planDate: p.planDate, planTime: p.planTime, paid: p.paid, createdByMemberId: access.memberId, createdAt: nowISO(), updatedAt: nowISO(),
      }).returning({ id: socialPosts.id });
      done();
      return { id: row.id };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not duplicate the post");
  }
}

export async function deletePostAction(id: number): Promise<Result> {
  try {
    return await withOrg(async () => {
      const access = await guard("delete a post");
      const orgId = currentOrgId();
      const [p] = await db.select().from(socialPosts).where(and(eq(socialPosts.orgId, orgId), eq(socialPosts.id, id)));
      if (!p) throw new Error("Post not found");
      if (p.status === "posted" && !canApprove(access)) throw new Error("Published posts keep their history. Ask someone who approves posts to remove it.");
      await db.delete(socialPosts).where(and(eq(socialPosts.orgId, orgId), eq(socialPosts.id, id)));
      await logAudit({ action: "delete", module: "marketing", recordId: id, recordLabel: `Post: ${p.title}` });
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not delete the post");
  }
}

// ── CSV import of results ───────────────────────────────────────────────────

export async function importPostMetricsAction(fd: FormData): Promise<Result<{ updated: number; added: number; skipped: number; missing: string[] }>> {
  try {
    return await withOrg(async () => {
      const access = await guard("import post results");
      const orgId = currentOrgId();
      const file = fd.get("file");
      if (!(file instanceof File) || file.size === 0) throw new Error("Choose a CSV file");
      if (file.size > 3_000_000) throw new Error("That file is over 3 MB. Export a shorter date range.");
      const accountId = Number(fd.get("accountId")) || null;
      const addUnmatched = fd.get("addUnmatched") === "on";
      if (accountId) await assertOwned(socialAccounts, accountId, "Account");
      if (addUnmatched && !accountId) throw new Error("Pick the account the export is from to add posts that aren't in Zeno yet");

      const parsed = parseMetricsCsv(await file.text());
      const posts = await db.select({ id: socialPosts.id, postUrl: socialPosts.postUrl, accountId: socialPosts.accountId, postedAt: socialPosts.postedAt })
        .from(socialPosts).where(eq(socialPosts.orgId, orgId));
      const { matched, unmatched } = matchImport(parsed.rows, posts, accountId);
      const now = nowISO();
      let added = 0;
      await db.transaction(async (tx) => {
        for (const { row, postId } of matched) {
          await tx.update(socialPosts).set({
            ...cleanMetrics(row.metrics), metricsUpdatedAt: now,
            ...(row.url ? { postUrl: row.url } : {}),
          }).where(and(eq(socialPosts.orgId, orgId), eq(socialPosts.id, postId)));
        }
        if (addUnmatched) {
          for (const row of unmatched) {
            if (!row.postedAt) continue;
            await tx.insert(socialPosts).values({
              orgId, accountId, title: row.title || "Imported post", format: row.format, status: "posted",
              planDate: row.postedAt.slice(0, 10), postedAt: row.postedAt, postUrl: row.url,
              createdByMemberId: access.memberId, createdAt: now, updatedAt: now,
              ...cleanMetrics(row.metrics), metricsUpdatedAt: now,
            });
            added++;
          }
        }
      });
      await logAudit({ action: "update", module: "marketing", recordId: null, recordLabel: `Imported results: ${matched.length} updated, ${added} added` });
      done();
      return { updated: matched.length, added, skipped: parsed.rows.length - matched.length - added, missing: parsed.missing };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not import the file");
  }
}

// ── Asset library ───────────────────────────────────────────────────────────

const ASSET_BUCKET = "marketing-assets";
const MAX_UPLOAD = 4 * 1024 * 1024 - 64 * 1024; // the server-action body limit is 4 MB

async function ensureAssetBucket() {
  const supabase = createAdminClient();
  const { error } = await supabase.storage.createBucket(ASSET_BUCKET, { public: true, fileSizeLimit: MAX_UPLOAD });
  if (error && !/already exists/i.test(error.message)) throw error;
  return supabase;
}

export async function saveAssetAction(fd: FormData): Promise<Result<{ id: number }>> {
  try {
    return await withOrg(async () => {
      const access = await guard("add a brand asset");
      const orgId = currentOrgId();
      const kind = String(fd.get("kind") || "");
      const def = ASSET_KINDS.find((k) => k.key === kind);
      if (!def) throw new Error("Pick what kind of asset this is");
      const name = String(fd.get("name") || "").trim();
      if (!name) throw new Error("Give the asset a name");
      const values: Partial<typeof marketingAssets.$inferInsert> = {};
      if (def.file) {
        const file = fd.get("file");
        if (!(file instanceof File) || file.size === 0) throw new Error("Choose a file");
        if (file.size > MAX_UPLOAD) throw new Error("Files can be up to about 4 MB here. For videos, save a Drive or Canva link instead.");
        const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8);
        const path = `${orgId}/${randomUUID()}.${ext}`;
        const supabase = await ensureAssetBucket();
        const { error } = await supabase.storage.from(ASSET_BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false });
        if (error) throw new Error(`Upload failed: ${error.message}`);
        values.url = supabase.storage.from(ASSET_BUCKET).getPublicUrl(path).data.publicUrl;
        values.storagePath = path;
        values.mime = file.type || null;
        values.bytes = file.size;
      } else if (kind === "link") {
        const url = String(fd.get("text") || "").trim();
        if (!/^https?:\/\//i.test(url)) throw new Error("The link should start with https://");
        values.url = url;
      } else {
        const text = String(fd.get("text") || "").trim();
        if (!text) throw new Error("Add the text to save");
        if (kind === "colour" && !/^#[0-9a-f]{6}$/i.test(text)) throw new Error("Enter the colour as a hex code like #1F6FEB");
        values.textValue = text;
      }
      const [row] = await db.insert(marketingAssets).values({ orgId, kind, name, ...values, createdByMemberId: access.memberId, createdAt: nowISO() }).returning({ id: marketingAssets.id });
      await logAudit({ action: "create", module: "marketing", recordId: row.id, recordLabel: `Asset: ${name}` });
      done();
      return { id: row.id };
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not save the asset");
  }
}

export async function deleteAssetAction(id: number): Promise<Result> {
  try {
    return await withOrg(async () => {
      await guard("delete a brand asset");
      const orgId = currentOrgId();
      const [a] = await db.select().from(marketingAssets).where(and(eq(marketingAssets.orgId, orgId), eq(marketingAssets.id, id)));
      if (!a) throw new Error("Asset not found");
      await db.delete(marketingAssets).where(and(eq(marketingAssets.orgId, orgId), eq(marketingAssets.id, id)));
      if (a.storagePath) {
        // The row is gone either way; a leftover file is harmless, so don't fail on it.
        await createAdminClient().storage.from(ASSET_BUCKET).remove([a.storagePath]).catch(() => undefined);
      }
      await logAudit({ action: "delete", module: "marketing", recordId: id, recordLabel: `Asset: ${a.name}` });
      done();
      return {};
    }, { requireWrite: true });
  } catch (e) {
    return fail(e, "Could not delete the asset");
  }
}
