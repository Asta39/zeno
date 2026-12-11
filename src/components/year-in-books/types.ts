import type { BgKey } from "./heat-field";

/** Text with **bold** runs, rendered by the player. */
export type Rich = string;

export type BigNumber =
  | { text: string }
  | { prefix?: string; value: number; decimals?: number; group?: boolean; suffix?: string };

export type Bars = { labels: string[]; values: number[]; peak: number; label: string };

export type Tile = { initials: string; c1: string; c2: string };

export type Slide =
  | { type: "intro"; bg: BgKey; kicker: string; title: string; body: Rich }
  | { type: "words"; bg: BgKey; title: string; body?: Rich }
  | {
      type: "big";
      bg: BgKey;
      split?: boolean;
      kick?: string;
      big: BigNumber;
      after?: string;
      bars?: Bars;
      chips?: Rich[];
      body?: Rich;
      /** Count rows under the number ("612 invoices raised"). */
      counts?: { value: string; label: string }[];
    }
  | { type: "list"; bg: BgKey; title: string; rows: { tile: Tile; name: string; detail: string; right?: string }[] }
  | { type: "pct"; bg: BgKey; kick: string; rows: { value: string; label: string }[] }
  | { type: "reveal"; bg: BgKey; kick: string; answer: string; body: Rich }
  | { type: "share"; bg: BgKey };

export type ShareRow = { label: string; value: string; hidden?: string };
export type ShareCard = { title: [string, string]; rows: ShareRow[]; feature?: string; gradient: string };

export type Story = {
  /** "Now playing" pill: bold part, then the quiet part. */
  pill: [string, string];
  backHref: string;
  slides: Slide[];
  share: {
    kicker: string;
    cards: ShareCard[];
    /** Org recap: offer "Hide amounts" (on by default). Personal recap has none to hide. */
    hideToggle: boolean;
    note?: string;
    /** Base URL of the PNG export for this story. */
    cardUrl: string;
  };
};
