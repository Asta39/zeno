import Link from "next/link";
import { requirePerm } from "@/lib/guard";
import { audienceLabel } from "../email/shared";

/**
 * Page guard for Marketing → SMS. SMS keeps its own `campaigns` permission
 * (someone can send texts without the rest of the Marketing hub); money
 * figures follow the Marketing rule.
 */
export async function smsAccess() {
  const access = await requirePerm("campaigns");
  const money = access.perms.has("marketing_financials") || access.perms.has("financials");
  return { access, money };
}

export const SMS_ALL_LABEL = "Everyone who hasn't opted out";

export function smsAudienceLabel(
  c: { audienceType: string; audienceKey: string | null; groupId: number | null },
  groups: { id: number; name: string }[],
  segments: readonly { key: string; name: string }[],
) {
  // Campaigns from the old SMS page kept their group only in group_id.
  const key = c.audienceKey ?? (c.audienceType === "group" && c.groupId ? String(c.groupId) : null);
  return audienceLabel(c.audienceType, key, groups, segments, SMS_ALL_LABEL);
}

const PILL: Record<string, { cls: string; label: string }> = {
  draft: { cls: "bg-[var(--color-ink-100)] text-[var(--color-ink-600)]", label: "Draft" },
  sending: { cls: "bg-amber-50 text-amber-700", label: "Sending" },
  sent: { cls: "bg-emerald-50 text-emerald-700", label: "Sent" },
  failed: { cls: "bg-red-50 text-red-700", label: "Failed" },
};

export function SmsStatusPill({ status }: { status: string }) {
  const p = PILL[status] ?? PILL.draft;
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-medium ${p.cls}`}>{p.label}</span>;
}

/** Shown while the org has no working Advanta setup. Drafts still save. */
export function SmsSetupBanner({ canSettings }: { canSettings: boolean }) {
  return (
    <div className="card p-4 mb-5 flex flex-wrap items-center gap-3 text-[13px] border-l-4" style={{ borderLeftColor: "var(--color-warn)" }}>
      <div className="flex-1 min-w-[220px]">
        <div className="font-semibold">SMS isn&apos;t set up yet</div>
        <div className="text-[var(--color-ink-500)]">
          Texts go out through your Advanta account. {canSettings ? "Add its details under Settings → SMS and switch it on." : "Ask an admin to add it under Settings → SMS."} You can write drafts meanwhile.
        </div>
      </div>
      {canSettings && <Link href="/settings/sms" className="rounded-lg bg-[var(--color-ink-900)] text-white px-3.5 py-2 text-[13px] font-medium whitespace-nowrap">Set up SMS</Link>}
    </div>
  );
}
