import Link from "next/link";

/** notFound() inside the app (a deleted invoice, a wrong id): stay in the app
 *  shell instead of dropping signed-in users onto the public 404. */
export default function AppNotFound() {
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center text-center px-4 py-12">
      <p className="text-[13px] font-medium text-[var(--color-ink-500,#6b7280)]">404</p>
      <h2 className="mt-1 text-[15px] font-semibold text-[var(--color-ink-900,#111827)]">We couldn’t find that</h2>
      <p className="text-[13px] text-[var(--color-ink-500,#6b7280)] max-w-sm mt-1">
        It may have been deleted, or the link is out of date.
      </p>
      <Link href="/home" className="mt-6 px-4 py-2 rounded-lg bg-[var(--color-accent-500)] hover:bg-[var(--color-accent-600)] text-white text-[13px] font-medium transition-colors">
        Back to Home
      </Link>
    </div>
  );
}
