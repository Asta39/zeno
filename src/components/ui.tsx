"use client";

import Link from "next/link";
import { useFormStatus } from "react-dom";
import { fmtKES } from "@/lib/money";

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-end justify-between mb-6">
      <div className="flex items-start gap-1">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
          {subtitle && (
            <p className="text-[13px] text-[var(--color-ink-400)] mt-0.5">{subtitle}</p>
          )}
        </div>
      </div>
      {action}
    </div>
  );
}

export function PrimaryLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="rounded-lg bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] text-white text-[13px] font-medium px-4 py-2 transition-colors"
    >
      {children}
    </Link>
  );
}

export function PrimaryButton({ children, onClick, className = "", ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending } = useFormStatus();
  const isLoading = pending || props.disabled;

  return (
    <button
      onClick={onClick}
      disabled={isLoading}
      className={`flex items-center justify-center gap-2 rounded-lg bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] text-white text-[13px] font-medium px-4 py-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
      {...props}
    >
      {pending && (
        <svg className="w-4 h-4 animate-spin text-white/70" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
      )}
      {children}
    </button>
  );
}

const pillStyles: Record<string, string> = {
  draft: "bg-[var(--color-ink-100)] text-[var(--color-ink-600)]",
  open: "bg-blue-50 text-blue-700",
  sent: "bg-blue-50 text-blue-700",
  partial: "bg-amber-50 text-amber-700",
  overdue: "bg-red-50 text-red-700",
  expired: "bg-[var(--color-ink-100)] text-[var(--color-ink-500)]",
  paid: "bg-emerald-50 text-emerald-700",
  accepted: "bg-emerald-50 text-emerald-700",
  converted: "bg-violet-50 text-violet-700",
  merged: "bg-violet-50 text-violet-700",
  declined: "bg-red-50 text-red-700",
  void: "bg-[var(--color-ink-100)] text-[var(--color-ink-400)] line-through",
  won: "bg-emerald-50 text-emerald-700",
  lost: "bg-red-50 text-red-700",
  uncategorized: "bg-amber-50 text-amber-700",
  pending_approval: "bg-amber-50 text-amber-700",
  categorized: "bg-emerald-50 text-emerald-700",
  reconciled: "bg-emerald-50 text-emerald-700",
  written_off: "bg-[var(--color-ink-100)] text-[var(--color-ink-400)]",
};

const pillLabels: Record<string, string> = {
  draft: "Draft",
  open: "Awaiting payment",
  partial: "Partly paid",
  paid: "Paid",
  overdue: "Overdue",
  expired: "Expired",
  accepted: "Accepted",
  converted: "Converted to invoice",
  merged: "Merged",
  declined: "Declined",
  void: "Voided",
  written_off: "Written off",
  pending_approval: "Awaiting approval",
};

// Credit notes aren't paid by the customer — they're a credit balance the
// customer draws down against future invoices, so the invoice-oriented
// "Awaiting payment"/"Partly paid"/"Paid" labels are backwards for them.
const creditNotePillLabels: Record<string, string> = {
  open: "Available",
  partial: "Partly applied",
  paid: "Fully applied",
  overdue: "Available",
};

/** `label` replaces the text while keeping the status's colour. */
export function StatusPill({ status, overdue, docType, label }: { status: string; overdue?: boolean; docType?: string; label?: string }) {
  // A quote's dueDate is its valid-until date: past it, an open quote has
  // expired (nothing is owed), so it never reads as Overdue.
  const late = overdue && (status === "open" || status === "partial");
  const s = late ? (docType === "quote" ? "expired" : "overdue") : status;
  const labels = docType === "credit_note" ? creditNotePillLabels : pillLabels;
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
        pillStyles[s] ?? pillStyles.draft
      }`}
    >
      {label ?? labels[s] ?? pillLabels[s] ?? s}
    </span>
  );
}

export function Money({ cents, className = "" }: { cents: number; className?: string }) {
  return <span className={`tnum ${className}`}>{fmtKES(cents)}</span>;
}

export function StatCard({
  label,
  hint,
  cents,
  emptyHint,
  tone = "neutral",
  compact,
}: {
  label: string;
  hint?: string;
  cents?: number;
  emptyHint?: string;
  tone?: "neutral" | "good" | "bad" | "warn";
  /** For dense grids (4+ cards per row) where money-lg's vw-based clamp
   *  doesn't know the card is narrower than the viewport and overflows —
   *  a smaller, wrapping size that always fits its own card instead. */
  compact?: boolean;
}) {
  // Glass-widget layout (matches the Home widgets): quiet label with a tone
  // dot, a thin oversized figure with small "KSh" and cents, and the hint
  // under a hairline.
  const toneColor =
    tone === "good" ? "var(--color-good)" : tone === "bad" ? "var(--color-bad)" : tone === "warn" ? "var(--color-warn)" : undefined;
  const figureColor = tone === "bad" || tone === "warn" ? toneColor : "var(--color-ink-900)";
  const neg = (cents ?? 0) < 0;
  const abs = Math.abs(cents ?? 0);
  const shillings = Math.floor(abs / 100).toLocaleString("en-KE");
  const centsPart = (abs % 100).toString().padStart(2, "0");
  // Shrink with the digit count so long amounts never overflow the card.
  const len = shillings.length + (neg ? 1 : 0);
  const size = compact ? (len <= 7 ? 24 : len <= 9 ? 21 : 18) : len <= 7 ? 34 : len <= 9 ? 29 : 25;
  return (
    <div className="card px-5 pt-4 pb-3.5 flex flex-col">
      <div className="flex items-center gap-2 text-[12.5px] text-[var(--color-ink-600)]">
        {toneColor && <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: toneColor }} />}
        <span className="truncate">{label}</span>
      </div>
      {cents !== undefined ? (
        <div className="stat-figure mt-3 flex items-baseline gap-1 min-w-0 flex-wrap" style={{ color: figureColor }}>
          <span className="text-[11.5px] font-normal tracking-normal text-[var(--color-ink-400)]">KSh</span>
          <span className="tnum leading-none" style={{ fontSize: size, fontWeight: 250, letterSpacing: "-0.035em" }}>
            {neg ? "-" : ""}{shillings}
          </span>
          <span className="text-[12.5px] font-light tracking-normal tnum text-[var(--color-ink-400)]">.{centsPart}</span>
        </div>
      ) : (
        <div className="stat-figure mt-3 leading-none text-[var(--color-ink-300)]" style={{ fontSize: size, fontWeight: 250 }}>---</div>
      )}
      {(hint || emptyHint) && (
        <div className="mt-auto pt-3">
          <div className="border-t pt-2 text-[11.5px] text-[var(--color-ink-400)]" style={{ borderColor: "rgba(20,20,24,.07)" }}>
            {cents === undefined && emptyHint ? emptyHint : hint}
          </div>
        </div>
      )}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="card px-8 py-14 text-center">
      <div className="text-[15px] font-medium">{title}</div>
      <p className="text-[13px] text-[var(--color-ink-400)] mt-1 max-w-sm mx-auto">{body}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function Th({ children, right }: { children?: React.ReactNode; right?: boolean }) {
  return (
    <th
      className={`px-4 py-2.5 text-[11.5px] font-semibold uppercase tracking-wide text-[var(--color-ink-400)] ${
        right ? "text-right" : "text-left"
      }`}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  right,
  className = "",
}: {
  children?: React.ReactNode;
  right?: boolean;
  className?: string;
}) {
  return (
    <td className={`px-4 py-3 text-[13px] ${right ? "text-right tnum" : ""} ${className}`}>
      {children}
    </td>
  );
}

export function TableCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[560px]">{children}</table>
    </div>
  );
}
