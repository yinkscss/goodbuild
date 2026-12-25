/**
 * What a page design is made of (D265). The kit decides how an app behaves; the designs in looks-*.ts decide what it looks
 * like, and no two apps share a page. Each is drawn from the thing the app stands in for: a ticket hall, a receipt, a till.
 */
export interface Look {
  /** An open font from Fontsource, loaded from a pinned address, with system fonts behind it. */
  font: FontName;
  /** The reading font, when it isn't the phone's own. */
  text?: FontName;
  /** canvas is the page, panel is anything on it. Every ink, muted and link is checked against both (studio.test.ts). */
  canvas: string; panel: string; ink: string; muted: string; tint: string;
  /** Buttons and big shapes, and the writing on them. */
  accent: string; on: string;
  /** Accent-coloured writing on canvas and panel, when the accent itself can't be read there. */
  link?: string;
  spark: string;
  /** Zones from top to bottom, and the parts in each: "stage: scene words / side: next list how". */
  layout: string;
  /** What the app's picture shows, for people who can't see it. */
  alt: string;
  css: string;
}

/** Every font is the same pinned Fontsource release. */
export const FONT_VERSION = "5.3.1";
/** name: [package, weights, system fonts behind it]. */
export const FONTS = {
  abril: ["abril-fatface", [400], "Didot, Georgia, serif"],
  alfa: ["alfa-slab-one", [400], "Rockwell, Georgia, serif"],
  anton: ["anton", [400], "Impact, 'Arial Narrow', sans-serif"],
  archivo: ["archivo-black", [400], "'Arial Black', sans-serif"],
  baloo: ["baloo-2", [400, 700], "'Trebuchet MS', sans-serif"],
  bowlby: ["bowlby-one", [400], "'Arial Black', sans-serif"],
  bungee: ["bungee", [400], "'Arial Black', sans-serif"],
  chakra: ["chakra-petch", [400, 700], "'Trebuchet MS', sans-serif"],
  chalk: ["cabin-sketch", [400, 700], "'Chalkboard SE', 'Comic Sans MS', sans-serif"],
  chonburi: ["chonburi", [400], "Georgia, serif"],
  cinzel: ["cinzel-decorative", [400, 700], "Georgia, serif"],
  concert: ["concert-one", [400], "'Arial Rounded MT Bold', sans-serif"],
  courier: ["courier-prime", [400, 700], "'Courier New', monospace"],
  dmserif: ["dm-serif-display", [400], "Georgia, serif"],
  gloock: ["gloock", [400], "Georgia, serif"],
  graduate: ["graduate", [400], "Rockwell, Georgia, serif"],
  grotesk: ["space-grotesk", [400, 700], "'Helvetica Neue', Arial, sans-serif"],
  instrument: ["instrument-serif", [400], "Georgia, serif"],
  kalam: ["kalam", [400, 700], "'Bradley Hand', cursive"],
  knewave: ["knewave", [400], "Impact, sans-serif"],
  lilita: ["lilita-one", [400], "'Arial Black', sans-serif"],
  limelight: ["limelight", [400], "Georgia, serif"],
  lobster: ["lobster", [400], "'Snell Roundhand', cursive"],
  luckiest: ["luckiest-guy", [400], "'Arial Black', sans-serif"],
  marker: ["permanent-marker", [400], "'Marker Felt', cursive"],
  orbitron: ["orbitron", [400, 700], "'Trebuchet MS', sans-serif"],
  oswald: ["oswald", [400, 700], "Impact, 'Arial Narrow', sans-serif"],
  passion: ["passion-one", [400, 700], "Impact, sans-serif"],
  patrick: ["patrick-hand", [400], "'Bradley Hand', cursive"],
  pixel: ["press-start-2p", [400], "'Courier New', monospace"],
  playfair: ["playfair-display", [400, 700], "Georgia, serif"],
  poller: ["poller-one", [400], "'Arial Black', sans-serif"],
  righteous: ["righteous", [400], "'Arial Rounded MT Bold', sans-serif"],
  rowdies: ["rowdies", [400, 700], "'Arial Black', sans-serif"],
  rye: ["rye", [400], "Rockwell, Georgia, serif"],
  sharetech: ["share-tech-mono", [400], "Menlo, monospace"],
  shoulders: ["big-shoulders-display", [400, 800], "Impact, 'Arial Narrow', sans-serif"],
  shrikhand: ["shrikhand", [400], "Georgia, serif"],
  silkscreen: ["silkscreen", [400], "'Courier New', monospace"],
  staatliches: ["staatliches", [400], "Impact, 'Arial Narrow', sans-serif"],
  stencil: ["saira-stencil-one", [400], "Impact, sans-serif"],
  syne: ["syne", [400, 800], "'Avenir Next', sans-serif"],
  teko: ["teko", [400, 600], "Impact, 'Arial Narrow', sans-serif"],
  titan: ["titan-one", [400], "'Arial Black', sans-serif"],
  typewriter: ["special-elite", [400], "'Courier New', monospace"],
  ultra: ["ultra", [400], "Rockwell, Georgia, serif"],
  unica: ["unica-one", [400], "'Arial Narrow', sans-serif"],
  vt323: ["vt323", [400], "'Courier New', monospace"],
  yeseva: ["yeseva-one", [400], "Georgia, serif"],
  zilla: ["zilla-slab", [400, 700], "Rockwell, Georgia, serif"],
} as const satisfies Record<string, readonly [string, readonly number[], string]>;
export type FontName = keyof typeof FONTS;

/** The next step stays under the thumb on a phone, until the page scrolls to where it lives. */
export const BAR = `@media (max-width: 799px) { .app main { display: block; } .zone { margin-bottom: 18px; } .zone:has(> .next) { display: contents; } .zone:has(> .next) > * { margin-bottom: 18px; } .next { position: sticky; bottom: 0; z-index: 3; margin-inline: -16px; padding: 12px 16px max(12px, env(safe-area-inset-bottom)); } .next .acts { grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); } }
`;
export const TILES = `.list ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(148px, 1fr)); gap: 12px; } .list .line { flex-direction: column; gap: 2px; } .list .line b { max-width: none; } .list li.has-art { display: block; } .list .art { margin-bottom: 8px; }
`;
export const SHELF = `.list ul { display: flex; gap: 12px; overflow-x: auto; overscroll-behavior-x: contain; scroll-snap-type: x proximity; margin-inline: -16px; padding: 4px 16px 12px; } .list li { flex: none; width: 168px; scroll-snap-align: center; } .list .line { flex-direction: column; gap: 2px; } .list .line b { max-width: none; } .list li.has-art { display: block; }
`;

/** Runs a zone from edge to edge of the screen, at any width. */
export const full = (zone: string) => `${zone} { grid-column: 1 / -1; margin-inline: calc(50% - 50vw); padding-inline: max(16px, calc(50vw - 540px)); }
`;
/** A part of the page on its own ground, with the inks that can be read there. studio.test.ts checks every pair. */
export const ground = (where: string, back: string, ink: string, muted: string, link: string, more = "") =>
  `${where} { background: ${back}; color: ${ink}; --ink: ${ink}; --muted: ${muted}; --link: ${link}; --panel: color-mix(in srgb, ${back} 93%, ${ink}); --tint: color-mix(in srgb, ${back} 86%, ${ink}); ${more} }
`;
