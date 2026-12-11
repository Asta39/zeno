import type { Metadata } from "next";
import { Outfit, Unbounded } from "next/font/google";

const unbounded = Unbounded({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-unbounded" });
const outfit = Outfit({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-outfit" });

export const metadata: Metadata = { title: "Year in Books · Zeno", robots: { index: false } };

export default function YearInBooksLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${unbounded.variable} ${outfit.variable}`}>{children}</div>;
}
