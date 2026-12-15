import { getAccess } from "@/lib/access";
import { requirePerm } from "@/lib/guard";

/** Page guard for the Marketing hub; also says whether money figures may show. */
export async function marketingAccess() {
  await requirePerm("marketing");
  const access = (await getAccess())!;
  const money = access.perms.has("marketing_financials") || access.perms.has("financials");
  return { access, money };
}

const kes = (cents: number) => `KSh ${Math.round(cents / 100).toLocaleString("en-KE")}`;
export const fmtMoney = kes;

/** A figure tile in the Home-widget style, with an optional change line. */
export function Tile({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: React.ReactNode;
  tone?: "good" | "bad" | "warn";
}) {
  return (
    <div className="card px-5 pt-4 pb-3.5 flex flex-col">
      <div className="flex items-center gap-2 text-[12.5px] text-[var(--color-ink-600)]">
        {tone && <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: `var(--color-${tone})` }} />}
        <span className="truncate">{label}</span>
      </div>
      <div
        className="stat-figure tnum leading-none mt-3 text-[var(--color-ink-900)]"
        style={{ fontSize: value.length > 12 ? 22 : 28, fontWeight: 250, letterSpacing: "-0.035em" }}
      >
        {value}
      </div>
      {sub && (
        <div className="mt-auto pt-3">
          <div className="border-t pt-2 text-[11.5px] text-[var(--color-ink-400)]" style={{ borderColor: "rgba(20,20,24,.07)" }}>{sub}</div>
        </div>
      )}
    </div>
  );
}

/** "+12% vs last month" in the right colour; nothing when there's no base. */
export function Delta({ cur, prev, upIsGood = true, label }: { cur: number | null; prev: number | null; upIsGood?: boolean; label: string }) {
  if (cur === null || prev === null) return <span>No figure for {label}</span>;
  if (prev === 0) return <span>{cur === 0 ? `No change vs ${label}` : `Up from 0 vs ${label}`}</span>;
  const pct = Math.round(((cur - prev) / Math.abs(prev)) * 100);
  if (pct === 0) return <span>No change vs {label}</span>;
  const good = pct > 0 === upIsGood;
  return (
    <span className={good ? "text-[var(--color-good)]" : "text-[var(--color-bad)]"}>
      {pct > 0 ? "+" : ""}{pct}% vs {label}
    </span>
  );
}

export function discountLabel(p: { discountType: string | null; discountValue: number }) {
  if (p.discountType === "percent" && p.discountValue > 0) return `${p.discountValue}% off`;
  if (p.discountType === "fixed" && p.discountValue > 0) return `${fmtMoney(p.discountValue)} off`;
  return "Tracking only";
}
