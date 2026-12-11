import Link from "next/link";

/** Shown when there isn't enough of a year to tell (or the feature is off). */
export function YearInBooksEmpty({ title, body }: { title: string; body: string }) {
  return (
    <main style={{ position: "fixed", inset: 0, display: "grid", placeItems: "center", background: "#0B0B08", color: "#CFDC00", padding: 24, textAlign: "center", fontFamily: "var(--font-outfit), sans-serif" }}>
      <div style={{ maxWidth: 460 }}>
        <h1 style={{ fontFamily: "var(--font-unbounded), sans-serif", fontWeight: 700, fontSize: 28, letterSpacing: "-0.02em", lineHeight: 1.15 }}>{title}</h1>
        <p style={{ marginTop: 14, fontSize: 17, lineHeight: 1.5, opacity: 0.85 }}>{body}</p>
        <Link href="/home" style={{ display: "inline-block", marginTop: 24, padding: "12px 24px", borderRadius: 999, background: "#F4F1E6", color: "#111", fontWeight: 700, textDecoration: "none" }}>Back to Zeno</Link>
      </div>
    </main>
  );
}
