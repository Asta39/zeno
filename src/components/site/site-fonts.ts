import { Outfit, Geist, Instrument_Serif } from "next/font/google";

const display = Outfit({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-display" });
const sans = Geist({ subsets: ["latin"], variable: "--font-site-sans" });
const accent = Instrument_Serif({
  subsets: ["latin"],
  style: "italic",
  weight: "400",
  variable: "--font-accent",
  preload: false,
});

/** Font CSS variables for the public site; put on the .site wrapper. */
export const siteFontVars = `${display.variable} ${sans.variable} ${accent.variable}`;
