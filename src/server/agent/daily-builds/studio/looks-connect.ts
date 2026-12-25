import { full, ground, TILES, type Look } from "./looks";

export const CONNECT: Record<string, Look> = {
  // Two halves that match: what people give on the left, the same again on the right.
  "double-up": {
    alt: "Two hands dropping coins into one jar",
    font: "archivo", canvas: "#d8f26e", panel: "#e8f9a4", ink: "#0a3024", muted: "#24503f", tint: "#c2df4e", accent: "#0a3024", on: "#d8f26e", spark: "#ff7bbd",
    layout: "pair: words / jars-row: picture scene next extra / ledger: stats list how",
    css: full(".pair") + full(".ledger") + `.app { --btn: 0; --r: 0; } .app header { position: absolute; inset: 0 16px auto; } .app header .brand { color: #d8f26e; max-width: 40%; }
.pair { padding: 0; } .pair .words { display: grid; grid-template-columns: 1fr 1fr; min-height: 330px; } .pair h1 { background: #0a3024; color: #d8f26e; padding: 78px 14px 20px; font-size: min(2.05rem, 8.1vw); line-height: 1.02; align-content: end; } .pair p { margin: 0; padding: 78px 14px 20px; align-content: end; font-weight: 650; font-size: 1.08rem; }
.jars-row .picture { width: min(300px, 80%); margin: 0 auto -14px; } .jars { width: 100%; } .key { margin-top: 10px; } .next { text-align: center; } .next .small { justify-content: center; } .app .second { background: none; box-shadow: inset 0 0 0 3px; }
.ledger { padding-inline: 0; } .ledger .stats { display: grid; grid-template-columns: 1fr 1fr; gap: 0; } .ledger .stats div { padding: 14px; } .ledger .stats div:nth-child(4n + 1), .ledger .stats div:nth-child(4n) { background: #0a3024; color: #d8f26e; --muted: #c5dba0; } .ledger .stats div:last-child:nth-child(odd) { grid-column: 1 / -1; background: #ff7bbd; color: #0a3024; --muted: #0a3024; } .ledger .stats dd { font: 400 1.6rem/1.1 var(--display); } .ledger .list, .ledger .how { padding-inline: 16px; } .list .line { display: grid; grid-template-columns: 1fr 1fr; gap: 0; } .list .line b { max-width: none; background: #ff7bbd; color: #0a3024; padding: 8px 10px; } .list .line strong { background: #0a3024; color: #d8f26e; padding: 8px 10px; }
@media (min-width: 800px) { .pair .words { min-height: 420px; } .pair h1 { font-size: 4.4rem; padding: 90px 40px 30px max(32px, calc(50vw - 540px)); } .pair p { padding: 90px 40px 30px; font-size: 1.4rem; } .jars-row { grid-column: 1 / -1; width: min(620px, 100%); justify-self: center; } }`,
  },
  // Prints pegged on a line across a deep blue-green wall. Swipe along it.
  "gift-mint": {
    alt: "A gift box with a painting inside",
    font: "chonburi", canvas: "#005a63", panel: "#00474f", ink: "#f2fffd", muted: "#bfe3e2", tint: "#127680", accent: "#ffb59e", on: "#3a1206", link: "#ffcbb9", spark: "#ffe07a",
    layout: "sky: words / washing: scene / parcel: picture next extra / people: stats list how",
    css: full(".parcel") + ground(".parcel", "#ffb59e", "#3a1206", "#5e2915", "#6b1a00", "--accent: #3a1206; --on: #ffe3d8;") + `.app { --btn: 99px; } .app h1 { font-size: 2.7rem; line-height: 1.02; }
.washing { display: block; margin-inline: calc(50% - 50vw); } .shelf { width: 100%; display: flex; gap: 26px; overflow-x: auto; overscroll-behavior-x: contain; border: 0; padding: 0 28px 20px; border-radius: 0; background: radial-gradient(ellipse 60% 26px at 50% 0, #0000 96%, #f2fffd 97% 100%, #0000 101%) 0 0 / 100% 40px no-repeat; font-size: 1rem; } .shelf > div { flex: 0 0 200px; padding-top: 24px; position: relative; } .shelf > div::before { content: ""; position: absolute; left: calc(50% - 6px); top: 10px; width: 12px; height: 34px; border-radius: 3px; background: #ffe07a; z-index: 1; }
.parcel { margin-top: 64px; padding-block: 24px 26px; background-image: linear-gradient(#f2fffd 0 0), linear-gradient(#f2fffd 0 0); background-size: 14px 100%, 100% 14px; background-position: 88% 0, 0 78%; background-repeat: no-repeat; } .parcel .next { background: #ffb59e; padding-right: 8px; max-width: 78%; } .parcel .next .acts { background: #ffb59e; }
.parcel .picture { width: 190px; margin: -84px 0 0 auto; position: relative; z-index: 1; }
.people .list ul { display: flex; flex-wrap: wrap; gap: 10px; } .people .list li { background: #00474f; border-radius: 28px; padding: 12px 20px; } .people .list .line { gap: 14px; } .people .stats { justify-content: space-between; }
@media (min-width: 800px) { .sky, .washing { grid-column: 1 / -1; } .shelf { justify-content: safe center; } .shelf > div { flex-basis: 260px; } .app h1 { font-size: 4.6rem; } .parcel { margin: 64px 0 0; grid-column: auto; padding: 30px; } .parcel .picture { width: 250px; } }`,
  },
  // An old green radar set: the scope hangs over the edge of the screen, the log prints below.
  "app-radar": {
    alt: "An old radar desk",
    font: "sharetech", text: "sharetech", canvas: "#0a3d22", panel: "#0e4b2a", ink: "#d6ffd9", muted: "#a5dcae", tint: "#1b653c", accent: "#9dffa9", on: "#06281a", link: "#9dffa9", spark: "#ffe14d",
    layout: "scope: scene / log: stats next extra list words picture how",
    css: full(".scope") + `.app { --btn: 0; --r: 0; background: repeating-linear-gradient(0deg, #00000018 0 2px, #0000 2px 4px), #0a3d22; } .app header { position: absolute; inset: 0 16px auto; }
.scope { overflow: hidden; } .radar { width: 420px; max-width: none !important; margin: 44px calc(50% - 210px) 0; } .log { border-top: 2px solid; padding-top: 14px; background: #0a3d22; position: relative; }
.log .picture { width: min(300px, 90%); }
.stats { display: grid; gap: 0; } .stats div { display: flex; gap: 8px; } .stats dt { color: inherit; font-size: 1rem; } .stats dt::after { content: ":"; } .stats dd { font-weight: 400; color: var(--spark); } .app h1 { font-size: 1.9rem; } .app h2 { font-size: 1.2rem; } .app h2::before { content: "> "; } .app .second, .app .chip { background: none; box-shadow: inset 0 0 0 1px; }
.list li { border-bottom: 1px dashed #4f9a66; display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 0 12px; } .list li > * { grid-column: 1; } .list .line strong { font-weight: 400; } .spark { grid-area: auto; }
@media (min-width: 800px) { .scope { margin: 0; grid-column: 1; height: 620px; padding: 0; } .radar { width: 780px; margin: 0 0 0 -160px; } .log { border: 0; padding-top: 80px; } .app h1 { font-size: 2.6rem; } }`,
  },
  // Sports day: a mown pitch, a scoreboard on legs, and lane three is a reaction test.
  "triple-crown": {
    alt: "A runner, a table tennis player and a chess player",
    font: "graduate", canvas: "#1b6b34", panel: "#14542a", ink: "#ffffff", muted: "#d9f0dc", tint: "#28804a", accent: "#ffffff", on: "#14542a", link: "#ffe98a", spark: "#ffd23f",
    layout: "field: picture scene / board: stats next extra / stand: words list how",
    css: ground(".board", "#17191c", "#ffffff", "#c6cad0", "#ffd23f", "--accent: #ffd23f; --on: #17191c;") + `.app { --btn: 4px; background: repeating-linear-gradient(0deg, #1b6b34 0 90px, #17602e 90px 180px); }
.field { position: relative; padding: 10px 0; } .field .scene { gap: 14px; } .field .picture { width: min(440px, 100%); margin: 0 auto -26px; } .app .scene .reflex { width: 280px; min-height: 280px; border-radius: 50%; border: 9px solid #ffffff; } .games span { border-radius: 0; background: #14542a; border-top: 5px solid #ffd23f; } .bars li { border-radius: 0; background: #14542a; }
.board { border: 8px solid #e9e9e4; border-radius: 6px; padding: 16px; position: relative; margin-bottom: 38px; } .board::before, .board::after { content: ""; position: absolute; bottom: -46px; width: 14px; height: 40px; background: #e9e9e4; } .board::before { left: 14%; } .board::after { right: 14%; } .board .stats { justify-content: space-between; } .board .stats dd { font: 400 1.9rem/1 var(--display); color: #ffd23f; }
.app h1 { font-size: 2.1rem; line-height: 1.12; } .list li { border-top: 3px solid #ffffff; }
@media (min-width: 800px) { .app h1 { font-size: 3rem; } .app .scene .reflex { width: 340px; min-height: 340px; } }`,
  },
  // Two colours, one line down the middle. Everything shared sits across it.
  "duo-studio": {
    alt: "Two people shaking hands over a jar of coins",
    font: "syne", canvas: "#ffb199", panel: "#ffd0c2", ink: "#17151c", muted: "#4a3a3a", tint: "#ffc4b3", accent: "#17151c", on: "#ffffff", spark: "#ffe14d",
    layout: "pot: picture scene words / deal: next extra stats / asks: list how",
    css: `body { background: linear-gradient(90deg, #ffb199 50%, #a9bfff 50%); } .app { --btn: 99px; background: none; } .app header .chip { background: #ffffff; }
.pot { text-align: center; } .pot .picture { width: calc(100% + 32px); max-width: none; margin-inline: -16px; } .pot .scene { margin-top: -78px; position: relative; } .duo { width: 100%; max-width: 560px; display: grid; grid-template-columns: 1fr auto 1fr; align-items: end; gap: 0 8px; font-weight: 700; overflow-wrap: anywhere; } .duo b { grid-column: 2; grid-row: 1; background: #ffffff; border-radius: 16px; padding: 8px 14px; font-size: 1.25rem; line-height: 1.15; rotate: -3deg; box-shadow: 0 6px 14px -6px #0008; } .duo b small { display: block; font-size: .76rem; } .duo span { grid-row: 1; } .duo span:last-child { grid-column: 3; } .pot .words p { margin-inline: auto; } .app h1 { font-size: 2.5rem; font-weight: 800; letter-spacing: -.02em; } .app h2 { font-weight: 800; }
.deal { background: #ffffff; border-radius: 40px; padding: 26px 20px; text-align: center; --tint: #eceaf2; --muted: #56505e; } .deal .small, .deal .stats { justify-content: center; }
.asks .list h2 { text-align: center; } .asks .list li { width: 84%; background: #ffffff; border-radius: 26px 26px 26px 4px; padding: 14px 18px; margin-bottom: 12px; --muted: #56505e; --panel: #eceaf2; } .asks .list li:nth-child(even) { margin-left: auto; border-radius: 26px 26px 4px 26px; } .how { background: #ffffff; border-radius: 20px; padding: 8px 18px; }
@media (min-width: 800px) { .pot { grid-column: 1 / -1; } .pot .picture { width: 640px; margin: 0 auto; } .app h1 { font-size: 4.6rem; } .pot .scene { margin-top: -130px; } .duo { max-width: 640px; font-size: 1.15rem; } .duo b { font-size: 2rem; } .deal { grid-column: 1; } }`,
  },
  // A record chart on the wall of a shop. The number one is the headline.
  "top-ten": {
    alt: "A giant foam finger pointing up",
    font: "anton", canvas: "#ffd91f", panel: "#ffe663", ink: "#14110a", muted: "#4d4418", tint: "#f2c500", accent: "#14110a", on: "#ffd91f", link: "#a3101d", spark: "#ffffff",
    layout: "wall: scene picture words / desk: next extra stats list how",
    css: `.app { --btn: 0; --r: 0; } .app header { border-bottom: 6px solid; margin-bottom: 6px; } .app h1 { font-size: 3.4rem; line-height: 1; text-transform: uppercase; } .app h2 { font-size: 1.9rem; text-transform: uppercase; }
.scene { place-items: stretch; } .chart { width: 100%; gap: 0; } .chart li, .chart li:first-child { background: none; border-radius: 0; padding: 6px 0; border-bottom: 3px solid; grid-template-columns: 50px 1fr auto; } .chart li > :first-child { background: none; color: inherit; font-size: 3rem; line-height: 1; text-align: left; } .chart li span:nth-child(2) { font: 400 1.3rem/1.1 var(--display); }
.chart li:first-child { grid-template-columns: auto 1fr; gap: 0 14px; } .chart li:first-child > :first-child { font-size: 10.5rem; line-height: .88; color: #c81627; grid-row: span 2; padding-right: 4px; } .chart li:first-child span:nth-child(2) { font-size: 2.5rem; line-height: 1; align-self: end; } .chart li:first-child b { align-self: start; font-size: 1.2rem; }
.wall .picture { width: 112px; margin: 6px 4px -236px auto; } .wall .words { padding-right: 116px; min-height: 238px; align-content: end; }
.next { background: #14110a; color: #ffd91f; margin-inline: -16px; padding: 22px 16px; } .app .next .small { color: #e9d98a; } .next .first { background: #ffd91f; color: #14110a; }
.stats { justify-content: space-between; } .stats dd { font: 400 1.4rem var(--display); } .list li { border-top: 3px solid; } .app .chip { background: none; box-shadow: inset 0 0 0 2.5px; }
@media (min-width: 800px) { .wall .picture { width: 170px; margin-bottom: -398px; } .wall .words { padding-right: 190px; min-height: 400px; } .next { margin: 0; padding: 24px; } .chart li:first-child > :first-child { font-size: 15rem; } .chart li:first-child span:nth-child(2) { font-size: 3.6rem; } }`,
  },
  // A plate from a botany book, with the leaves pressed underneath.
  "remix-tree": {
    alt: "An old flame tree and its roots",
    font: "dmserif", canvas: "#eef4d8", panel: "#dfeabf", ink: "#1f3313", muted: "#4a5e39", tint: "#cfdfa6", accent: "#2f6b1f", on: "#ffffff", link: "#285c1a", spark: "#f7a8b8",
    layout: "plate: picture words scene / leaves: list / press: next extra stats how",
    css: TILES + `.app { --btn: 0 18px 0 18px; } .plate .scene { margin-inline: -16px; background: radial-gradient(ellipse at 50% 60%, #ffffff, #0000 68%); } .plate .picture { width: min(560px, 100%); margin: 0 auto; mix-blend-mode: multiply; } .tree { width: 100%; max-width: 620px; min-height: 270px; } .plate { text-align: center; } .plate .words p { margin-inline: auto; font-style: italic; } .app h1 { font-size: 2.6rem; line-height: 1; } .app h2 { font-size: 1.6rem; }
.leaves .list h2 { text-align: center; } .list li { background: #2f6b1f; color: #ffffff; border-radius: 4px 72px 4px 72px; padding: 30px 22px 26px; min-height: 180px; display: grid; align-content: center; --muted: #dcebcb; --link: #ffe28a; --panel: #245718; --tint: #4b8a38; } .list li:nth-child(even) { border-radius: 72px 4px 72px 4px; background: #b5495f; --muted: #ffffff; --link: #ffffff; --panel: #97374b; --tint: #cc6a7d; } .list .line strong { font: 400 1.2rem/1.1 var(--display); }
.press { border: 1px solid #2f6b1f; padding: 20px 16px; } .stats { justify-content: space-between; } .stats dd { font: 400 1.4rem var(--display); }
@media (min-width: 800px) { .plate { grid-row: span 2; } .app h1 { font-size: 4rem; } }`,
  },
};
