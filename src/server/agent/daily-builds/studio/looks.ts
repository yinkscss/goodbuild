/**
 * One page design per quest app (D265). The kit decides how an app behaves; this file decides what it looks like, and no
 * two apps share a page. Each is drawn from the thing the app stands in for: a ticket hall, a receipt, a kiosk, a chart.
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
  css: string;
}

/** Every font is the same pinned Fontsource release. */
export const FONT_VERSION = "5.3.1";
/** name: [package, weights, system fonts behind it]. */
export const FONTS = {
  anton: ["anton", [400], "Impact, 'Arial Narrow', sans-serif"],
  courier: ["courier-prime", [400, 700], "'Courier New', monospace"],
  gloock: ["gloock", [400], "Georgia, serif"],
  limelight: ["limelight", [400], "Georgia, serif"],
  luckiest: ["luckiest-guy", [400], "'Arial Black', sans-serif"],
  pixel: ["press-start-2p", [400], "'Courier New', monospace"],
  shrikhand: ["shrikhand", [400], "Georgia, serif"],
} as const satisfies Record<string, readonly [string, readonly number[], string]>;
export type FontName = keyof typeof FONTS;

/** The next step stays under the thumb on a phone, until the page scrolls to where it lives. */
const BAR = `@media (max-width: 799px) { .app main { display: block; } .zone { display: contents; } .zone > * { margin-bottom: 18px; } .next { position: sticky; bottom: 0; z-index: 3; margin-inline: -16px; padding: 12px 16px max(12px, env(safe-area-inset-bottom)); } .next .acts { grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); } }
`;
const TILES = `.list ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(148px, 1fr)); gap: 12px; } .list .line { flex-direction: column; gap: 2px; } .list .line b { max-width: none; } .list li.has-art { display: block; } .list .art { margin-bottom: 8px; }
`;
const SHELF = `.list ul { display: flex; gap: 12px; overflow-x: auto; overscroll-behavior-x: contain; scroll-snap-type: x proximity; margin-inline: -16px; padding: 4px 16px 12px; } .list li { flex: none; width: 168px; scroll-snap-align: center; } .list .line { flex-direction: column; gap: 2px; } .list .line b { max-width: none; } .list li.has-art { display: block; }
`;

export const LOOKS: Record<string, Look> = {
  // A ring so big it runs off the page, and everyone in it as a bead on a string.
  "ajo-ring": {
    font: "shrikhand", canvas: "#8a2f14", panel: "#74250e", ink: "#fff2de", muted: "#f6cfae", tint: "#a2431f", accent: "#ffb545", on: "#3a1206", link: "#ffcb7d", spark: "#ffe2a8",
    layout: "ring: scene stats words / turn: next list how",
    css: BAR + SHELF + `.app { background: radial-gradient(circle at 50% 250px, #b1471f 0 190px, #9d3b19 191px 270px, #8a2f14 271px); }
.scene svg { width: 460px; max-width: none; margin: -12px -40px -6px; }
.stats { justify-content: center; text-align: center; gap: 8px 30px; } .stats dd { font: 400 1.35rem/1.2 var(--display); }
.words { text-align: center; } .words p { margin-inline: auto; } .app h1 { font-size: 2.5rem; }
.next { background: #5c1c09; border-radius: 26px 26px 0 0; } .app { --btn: 99px; }
.list li { width: 138px; border-radius: 99px 99px 20px 20px; background: var(--panel); padding: 30px 12px 16px; text-align: center; } .list .meta { justify-content: center; flex-direction: column; }
@media (min-width: 800px) { .app { background: radial-gradient(circle at 30% 330px, #b1471f 0 300px, #9d3b19 301px 420px, #8a2f14 421px); } .scene svg { width: 620px; margin: 0 -40px; } .next { border-radius: 26px; padding: 24px; } }`,
  },
  // A cinema at night: bulbs round the marquee, the hall below it, and stubs with bitten edges.
  "front-row": {
    font: "limelight", canvas: "#17060a", panel: "#2a0d14", ink: "#fff1dc", muted: "#d9b3a6", tint: "#451420", accent: "#ffcf4a", on: "#2a0d14", link: "#ffcf4a", spark: "#fff1dc",
    layout: "front: words scene / door: stats next list how",
    css: BAR + `.app { --btn: 4px; background: linear-gradient(90deg, #6d0f22, #17060a 9%, #17060a 91%, #6d0f22) fixed; }
.words { text-align: center; padding: 22px 18px 18px; border: 9px dotted #ffcf4a; background: #a3142c; border-radius: 10px; } .words p { margin-inline: auto; } .app h1 { font-size: 2.6rem; }
.hall .screen { background: #fff1dc; color: #2a0d14; box-shadow: 0 18px 60px 6px #fff1dc55; } .hall .cells button { background: #6d1a2c; color: #fff1dc; } .hall .cells .on { background: #35131b; color: #b98f8f; } .hall .cells .spark { background: #ffcf4a; color: #2a0d14; }
.stats { justify-content: space-between; border-block: 1px solid #6d1a2c; padding: 10px 0; }
.next { background: #2a0d14; border-top: 3px solid #ffcf4a; }
.list li { color: #2a0d14; background: radial-gradient(circle at 0 50%, #0000 9px, #fff1dc 10px) left / 51% 100% no-repeat, radial-gradient(circle at 100% 50%, #0000 9px, #fff1dc 10px) right / 51% 100% no-repeat; padding: 16px 26px; margin-bottom: 10px; } .list li .meta { color: #6b3a35; } .list li .tag, .list li b { color: #8c1027; } .list strong { font: 400 1.3rem var(--display); } .list .chip { background: #8c1027; color: #fff1dc; }
@media (min-width: 800px) { .app h1 { font-size: 3.6rem; } .next { padding: 20px; } .hall { width: min(520px, 100%); } }`,
  },
  // An arcade screen: the fight fills the top, the pad sits under your thumbs.
  "boss-bash": {
    font: "pixel", canvas: "#1c1140", panel: "#2b1a5c", ink: "#ffffff", muted: "#c9bdf2", tint: "#43308a", accent: "#ff4f5e", on: "#1c0610", link: "#ffd84d", spark: "#ffd84d",
    layout: "screen: scene stats / pad: next / book: words list how",
    css: `.app { --btn: 0; --r: 0; } .app h1 { font-size: 1.5rem; line-height: 1.5; } .app h2 { font-size: 1rem; line-height: 1.6; }
.scene { margin-inline: -16px; background: linear-gradient(#0000 78%, #35c46a 78% 81%, #1c8a4a 81%), repeating-linear-gradient(90deg, #ffffff14 0 4px, #0000 4px 61px), linear-gradient(#3d2ba0, #7a3ab5 70%, #ff8a5c 78%); padding: 18px 16px 22px; } .boss { gap: 14px; } .boss svg { width: 300px; filter: drop-shadow(8px 8px 0 #0005); } .boss > b { font: 400 .7rem var(--display); }
.boss .hp { order: -1; border-radius: 0; border: 4px solid #fff; background: #1c1140; height: 28px; } .boss .hp i { background: repeating-linear-gradient(90deg, #ff4f5e 0 12px, #d92f45 12px 14px); } .boss .teams span { border-radius: 0; box-shadow: 4px 4px 0 #0007; }
.stats { justify-content: space-between; } .stats dd { font: 400 .8rem/1.6 var(--display); color: var(--spark); }
.app .first, .app .second { box-shadow: inset 0 -6px 0 #0005, 0 0 0 4px #000; font: 400 .76rem/1.5 var(--display); min-height: 64px; } .next .acts { gap: 14px; }
.list li { border-bottom: 4px dotted var(--tint); } .app .chip { box-shadow: 0 0 0 3px #000; }
@media (min-width: 800px) { .app main { grid-template-columns: 1.4fr 1fr; } .screen { grid-row: span 2; } .scene { margin: 0; padding: 40px; border: 8px solid #000; } .app h1 { font-size: 1.9rem; } }`,
  },
  // One long till receipt on a checked tablecloth. The page is the receipt.
  "split-it": {
    font: "courier", text: "courier", canvas: "#c62f2b", panel: "#ffffff", ink: "#1d1b1a", muted: "#5a5552", tint: "#ececec", accent: "#1d1b1a", on: "#ffffff", link: "#a11d1a", spark: "#ffe27a",
    layout: "paper: words scene stats next extra list how",
    css: `.app { --btn: 0; --r: 0; background: repeating-linear-gradient(0deg, #ffffff66 0 26px, #0000 26px 52px), repeating-linear-gradient(90deg, #ffffff66 0 26px, #0000 26px 52px), #d8453f; } .app header { background: #ffffff; margin: 14px auto 0; padding: 0 16px; max-width: 460px; }
.app main { max-width: 460px; display: block; } .paper { background: #ffffff; padding: 8px 18px 40px; gap: 18px; clip-path: polygon(0 0, 100% 0, 100% calc(100% - 12px), 95% 100%, 90% calc(100% - 12px), 85% 100%, 80% calc(100% - 12px), 75% 100%, 70% calc(100% - 12px), 65% 100%, 60% calc(100% - 12px), 55% 100%, 50% calc(100% - 12px), 45% 100%, 40% calc(100% - 12px), 35% 100%, 30% calc(100% - 12px), 25% 100%, 20% calc(100% - 12px), 15% 100%, 10% calc(100% - 12px), 5% 100%, 0 calc(100% - 12px)); }
.words { text-align: center; border-block: 2px dashed; padding: 14px 0; } .app h1 { font-size: 1.7rem; font-weight: 700; }
.receipt { width: 100%; clip-path: none; padding: 0; font-family: var(--display); } .receipt .parts button { border-radius: 0; background: #fff; box-shadow: inset 0 0 0 1.5px #1d1b1a; color: #1d1b1a; } .receipt .parts .paid { background: #1d1b1a; color: #fff; }
.stats { display: grid; gap: 2px; border-top: 2px dashed; padding-top: 12px; } .stats div { display: flex; justify-content: space-between; } .stats dt { color: inherit; font-size: 1rem; }
.next, .list, .panel { border-top: 2px dashed; padding-top: 14px; } .app .chip { box-shadow: inset 0 0 0 1.5px; } .list li { padding: 7px 0; }`,
  },
  // A record chart on the wall of a shop. The number one is the headline.
  "top-ten": {
    font: "anton", canvas: "#ffd91f", panel: "#ffe663", ink: "#14110a", muted: "#4d4418", tint: "#f2c500", accent: "#14110a", on: "#ffd91f", link: "#a3101d", spark: "#ffffff",
    layout: "wall: scene words / desk: next stats list how",
    css: `.app { --btn: 0; --r: 0; } .app header { border-bottom: 6px solid; margin-bottom: 6px; } .app h1 { font-size: 3.4rem; line-height: 1; text-transform: uppercase; } .app h2 { font-size: 1.9rem; text-transform: uppercase; }
.scene { place-items: stretch; } .chart { width: 100%; gap: 0; } .chart li, .chart li:first-child { background: none; border-radius: 0; padding: 6px 0; border-bottom: 3px solid; grid-template-columns: 50px 1fr auto; } .chart li > :first-child { background: none; color: inherit; font-size: 3rem; line-height: 1; text-align: left; } .chart li span:nth-child(2) { font: 400 1.3rem/1.1 var(--display); }
.chart li:first-child { grid-template-columns: auto 1fr; gap: 0 14px; } .chart li:first-child > :first-child { font-size: 10.5rem; line-height: .88; color: #c81627; grid-row: span 2; padding-right: 4px; } .chart li:first-child span:nth-child(2) { font-size: 2.5rem; line-height: 1; align-self: end; } .chart li:first-child b { align-self: start; font-size: 1.2rem; }
.next { background: #14110a; color: #ffd91f; margin-inline: -16px; padding: 22px 16px; } .app .next .small { color: #e9d98a; } .next .first { background: #ffd91f; color: #14110a; }
.stats { justify-content: space-between; } .stats dd { font: 400 1.4rem var(--display); } .list li { border-top: 3px solid; } .app .chip { background: none; box-shadow: inset 0 0 0 2.5px; }
@media (min-width: 800px) { .next { margin: 0; padding: 24px; } .chart li:first-child > :first-child { font-size: 15rem; } .chart li:first-child span:nth-child(2) { font-size: 3.6rem; } }`,
  },
  // The front of a kiosk: striped awning, goods on the shelves with price tags, stamp card on the counter.
  "kiosk-till": {
    font: "luckiest", canvas: "#bfe6f2", panel: "#ffffff", ink: "#10271d", muted: "#3c5548", tint: "#dff0e6", accent: "#0b6b41", on: "#ffffff", spark: "#ffc845",
    layout: "sign: words / shop: list / counter: scene next stats how",
    css: TILES + `.app { --r: 20px; background: linear-gradient(#bfe6f2 0 460px, #e8c48d 460px); } .app main { gap: 0; }
.sign { background: #0b6b41; color: #fff; margin-inline: -16px; padding: 18px 16px 62px; text-align: center; mask: radial-gradient(circle at 50% calc(100% - 26px), #000 25px, #0000 26px) 50% 0 / 52px 100% repeat-x, linear-gradient(#000 0 0) 0 0 / 100% calc(100% - 26px) no-repeat; background: repeating-linear-gradient(90deg, #ffffff 0 52px, #0b6b41 52px 104px) calc(50% - 26px) 100% / auto 48px repeat-x, #0b6b41; } .sign p { margin-inline: auto; } .app h1 { font-size: 2.4rem; }
.shop { background: #f7e3bd; border: 10px solid #8b5a2b; border-top: 0; padding: 18px 12px; margin-top: -26px; z-index: -1; } .app { isolation: isolate; } .list h2 { text-align: center; padding-top: 16px; }
.list li { background: #fff; border-radius: 12px 12px 0 0; border-bottom: 9px solid #8b5a2b; padding: 14px 12px 12px; } .list .line strong { font: 400 1.12rem/1.15 var(--display); } .list .line b { background: #ffc845; color: #10271d; padding: 3px 10px; align-self: start; rotate: -3deg; }
.counter { background: #8b5a2b; margin-inline: -16px; padding: 22px 16px; color: #fff; } .counter .stats dt, .app .counter .small { color: #ffe9c9; } .counter .stamps { color: #10271d; rotate: -1.5deg; border-radius: 6px; } .counter .stamps h3 { font-weight: 400; } .counter .first { background: #ffc845; color: #10271d; } .counter .stats { justify-content: space-between; }
@media (min-width: 800px) { .app { background: linear-gradient(#bfe6f2 0 560px, #e8c48d 560px); } .app main { grid-template-columns: 1.3fr 1fr; } .sign { grid-column: 1 / -1; margin: 0; } .counter { margin: 0; align-self: stretch; } .shop { align-self: stretch; padding-top: 30px; } }`,
  },
  // A clothbound book: gold on the cover, then the open page.
  "fork-tales": {
    font: "gloock", canvas: "#1d4b3c", panel: "#f4f6f1", ink: "#f3efe0", muted: "#c5d6c8", tint: "#2c6350", accent: "#e3b34c", on: "#1b2a20", link: "#f0c768", spark: "#f0c768",
    layout: "cover: words / page: scene / shelf: next stats list how",
    css: `.app { --btn: 4px; --r: 6px; } .cover { border: 2px solid #e3b34c; outline: 1px solid #e3b34c; outline-offset: 5px; margin: 8px 6px 0; padding: 30px 18px; text-align: center; color: #f0c768; } .cover p { margin-inline: auto; color: #f3efe0; } .app h1 { font-size: 2.7rem; }
.page { background: #f4f6f1; margin-inline: -16px; color: #1b2a20; } .book { width: min(560px, 100%); min-height: 60svh; background: none; border: 0; border-radius: 0; box-shadow: none; padding: 34px 26px; } .book p { font-size: 1.36rem; line-height: 1.5; } .book > p::first-letter { font-size: 4.1rem; line-height: .8; float: left; padding: 6px 9px 0 0; color: #1d6a50; } .book small { color: #4c5a50; }
.book .paths button { background: none; color: #14513c; border-radius: 0; padding: 10px 0; border-bottom: 1px solid #14513c; font: 400 1.08rem var(--display); } .book .paths .chip { border: 0; } .book .acts.row { gap: 18px; }
.stats { justify-content: center; text-align: center; } .shelf { text-align: center; } .app .shelf .small { justify-content: center; } .list li { border-top: 1px solid #3f7763; } .list .meta { justify-content: center; } .how { text-align: left; } .bar { height: 3px; }
@media (min-width: 800px) { .cover { grid-row: span 2; align-self: stretch; align-content: center; } .page { margin: 0; box-shadow: 10px 10px 0 -2px #dfe5da, 20px 20px 0 -4px #cbd5c7; } .app h1 { font-size: 4rem; } }`,
  },
};
