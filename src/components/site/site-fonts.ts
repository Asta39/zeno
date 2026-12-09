import { Outfit } from "next/font/google";

/** The public site uses one typeface: Outfit, for headings and body alike. */
const outfit = Outfit({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-display" });

/** Font CSS variable for the public site; put on the .site wrapper. */
export const siteFontVars = outfit.variable;
