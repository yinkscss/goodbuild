import { BAR, full, ground, TILES, type Look } from "./looks";

export const GROW: Record<string, Look> = {
  // A screen-printed invitation in flat blocks. The date is the picture.
  "show-up": {
    alt: "Friends playing football",
    font: "shoulders", canvas: "#fff9ee", panel: "#ffe9c9", ink: "#1d0d3f", muted: "#54467a", tint: "#ffd9a3", accent: "#4a1fb8", on: "#ffffff", spark: "#ffd23f",
    layout: "when: scene picture / who: words / reply: next extra stats list how",
    css: ground(".who", "#9fe5c4", "#1d0d3f", "#3b3063", "#4a1fb8") + `.app { --btn: 0; --r: 0; } .app header { background: #ff6b3d; margin-inline: calc(50% - 50vw); max-width: none; padding-inline: max(16px, calc(50vw - 540px)); } .app header .chip { background: #1d0d3f; color: #ffffff; } .app main { gap: 0; }
.when { margin-inline: calc(50% - 50vw); } .invite { width: 100%; border-radius: 0; background: #1d0d3f; color: #ffffff; } .invite .top { background: #ff6b3d; color: #1d0d3f; grid-template-columns: 1fr; gap: 0; padding: 0 16px 20px; } .invite .date { background: none; color: #1d0d3f; text-align: left; padding: 0; font: 800 2rem/1 var(--display); display: grid; grid-template-columns: auto 1fr; align-items: end; column-gap: 14px; } .invite .date b { color: #1d0d3f; font: 800 15.5rem/.76 var(--display); grid-row: 1 / span 2; letter-spacing: -.04em; padding-top: 16px; } .invite h3 { font: 800 2.6rem/1 var(--display); margin: 16px 0 8px; } .invite .faces { padding: 16px; min-height: 74px; } .invite .faces span { border-radius: 0; background: #ffffff; width: 38px; height: 38px; color: #4a1fb8; }
.when { background: #1d0d3f; gap: 0; } .when .picture { width: min(440px, 94%); margin: 0 auto -18px; }
.who { margin-inline: calc(50% - 50vw); padding: 24px 16px; } .app h1 { font: 800 3rem/.92 var(--display); } .reply { padding-top: 24px; } .app h2 { font: 800 1.9rem/1 var(--display); } .stats { justify-content: space-between; } .stats dd { font: 800 1.7rem/1 var(--display); } .list li { border-top: 6px solid #1d0d3f; }
@media (min-width: 800px) { .when { grid-column: 1 / -1; } .invite .top { grid-template-columns: auto 1fr; gap: 50px; align-items: end; padding-inline: max(32px, calc(50vw - 540px)); } .invite .date b { font-size: 24rem; } .invite h3 { font-size: 5rem; } .invite .faces { padding-inline: max(32px, calc(50vw - 540px)); } .when .picture { width: 560px; } .who { margin: 0; align-self: stretch; padding: 40px 32px; } .app h1 { font-size: 5rem; } .reply { padding: 40px 0 0 32px; } }`,
  },
  // One long till receipt on a checked tablecloth. The page is the receipt.
  "split-it": {
    alt: "A table of shared food",
    font: "courier", text: "courier", canvas: "#ffffff", panel: "#ffffff", ink: "#1d1b1a", muted: "#5a5552", tint: "#ececec", accent: "#1d1b1a", on: "#ffffff", link: "#a11d1a", spark: "#ffe27a",
    layout: "table: picture / paper: words scene stats next extra list how",
    css: `body { background: #d8453f; } .app { --btn: 0; --r: 0; background: repeating-linear-gradient(0deg, #ffffff66 0 26px, #0000 26px 52px), repeating-linear-gradient(90deg, #ffffff66 0 26px, #0000 26px 52px), #d8453f; } .app header { background: #ffffff; margin: 14px auto 0; padding: 0 16px; max-width: 460px; }
.app main { max-width: 460px; display: block; } .table .picture { width: calc(100% + 32px); margin: 8px -16px -30px; } .paper { position: relative; background: #ffffff; padding: 8px 18px 40px; gap: 18px; clip-path: polygon(0 0, 100% 0, 100% calc(100% - 12px), 95% 100%, 90% calc(100% - 12px), 85% 100%, 80% calc(100% - 12px), 75% 100%, 70% calc(100% - 12px), 65% 100%, 60% calc(100% - 12px), 55% 100%, 50% calc(100% - 12px), 45% 100%, 40% calc(100% - 12px), 35% 100%, 30% calc(100% - 12px), 25% 100%, 20% calc(100% - 12px), 15% 100%, 10% calc(100% - 12px), 5% 100%, 0 calc(100% - 12px)); }
.words { text-align: center; border-block: 2px dashed; padding: 14px 0; } .app h1 { font-size: 1.7rem; font-weight: 700; }
.receipt { width: 100%; clip-path: none; padding: 0; font-family: var(--display); } .receipt .parts button { border-radius: 0; background: #fff; box-shadow: inset 0 0 0 1.5px #1d1b1a; color: #1d1b1a; } .receipt .parts .paid { background: #1d1b1a; color: #fff; }
.stats { display: grid; gap: 2px; border-top: 2px dashed; padding-top: 12px; } .stats div { display: flex; justify-content: space-between; } .stats dt { color: inherit; font-size: 1rem; }
.next, .list, .panel { border-top: 2px dashed; padding-top: 14px; } .app .chip { box-shadow: inset 0 0 0 1.5px; } .list li { padding: 7px 0; }
@media (min-width: 800px) { .table .picture { width: 620px; margin-left: -80px; } }`,
  },
  // The front of the club: an arched door, a rope across it, and your place in the line in gold.
  "skip-ahead": {
    alt: "A doorman holding open a velvet rope",
    font: "cinzel", canvas: "#13294b", panel: "#1c3761", ink: "#fdf6e3", muted: "#c9d3e4", tint: "#2c4b7d", accent: "#f0c564", on: "#13294b", link: "#f5d488", spark: "#f0c564",
    layout: "entrance: scene / rope: picture next extra stats / carpet: words list how",
    css: full(".carpet") + ground(".carpet", "#8e1230", "#ffffff", "#ffdbe1", "#ffdc8f", "--accent: #f0c564; --on: #13294b;") + `body { background: #8e1230; } .app { --btn: 2px; } .entrance { padding-top: 16px; }
.ladder { width: 100%; max-width: 460px; gap: 0; } .ladder .door { border-radius: 50% 50% 0 0 / 180px 180px 0 0; min-height: 230px; border: 7px solid #f0c564; border-bottom: 0; background: linear-gradient(90deg, #0000 calc(50% - 2px), #f0c564 0 calc(50% + 2px), #0000 0), radial-gradient(circle at calc(50% - 20px) 74%, #f0c564 0 6px, #0000 7px), radial-gradient(circle at calc(50% + 20px) 74%, #f0c564 0 6px, #0000 7px), #0a1830; display: grid; place-items: center; font: 700 1.5rem/1.15 var(--display); padding: 40px 34px; } .ladder .door { color: #fdf6e3; text-shadow: 0 0 8px #0a1830, 0 0 8px #0a1830, 0 0 8px #0a1830; }
.ladder .rung { background: none; border-radius: 0; border-bottom: 1px solid #2c4b7d; padding: 10px 6px; } .ladder .rung.me { background: none; color: var(--accent); transform: none; padding-block: 0; border-block: 2px solid; margin-block: 6px; grid-template-columns: auto 1fr auto; font-size: 1.3rem; } .ladder .rung.me b { font: 700 6.4rem/1.1 var(--display); }
.rope { position: relative; padding-top: 66px; text-align: center; } .rope::before { content: ""; position: absolute; inset: -6px 0 auto; height: 58px; border: solid #c81e42; border-width: 0 0 13px; border-radius: 0 0 50% 50% / 0 0 100% 100%; } .rope::after { content: ""; position: absolute; inset: -8px 0 auto; height: 62px; background: linear-gradient(#f0c564 0 0) 0 0 / 11px 100% no-repeat, linear-gradient(#f0c564 0 0) 100% 0 / 11px 100% no-repeat; } .rope .small, .rope .stats { justify-content: center; }
.rope .picture { width: 230px; margin: 0 auto -10px; }
.carpet { padding-block: 26px 40px; margin-bottom: -32px; } .app h1 { font-size: 2.3rem; font-weight: 700; } .app h2 { font-weight: 700; } .list li { border-top: 1px solid #c4546d; }
@media (min-width: 800px) { .ladder .door { min-height: 330px; font-size: 2.2rem; } .app h1 { font-size: 3.6rem; } .carpet { padding-top: 40px; } }`,
  },
  // A tear-off wall calendar. Today is the only thing on the sheet.
  "seven-straight": {
    alt: "A running flame with a determined face",
    font: "oswald", canvas: "#a8c5cf", panel: "#c3d8df", ink: "#14242b", muted: "#2f464f", tint: "#8fb2be", accent: "#c4171f", on: "#ffffff", link: "#8b0d14", spark: "#ffc53d",
    layout: "sheet: scene next extra / below: picture stats words list how",
    css: ground(".sheet", "#ffffff", "#14242b", "#4d5e66", "#c4171f") + `.app { --btn: 4px; } .sheet { margin: 18px 6px 0; padding: 74px 16px 22px; border-radius: 4px; background-image: radial-gradient(circle at 25% 26px, #a8c5cf 0 9px, #0000 10px), radial-gradient(circle at 75% 26px, #a8c5cf 0 9px, #0000 10px), linear-gradient(#c4171f 52px, #0000 52px); box-shadow: 0 4px 0 #dfe6e9, 0 8px 0 #ffffff, 0 12px 0 #cdd8dc, 0 16px 0 #ffffff, 0 22px 26px #0005; position: relative; } .sheet::before { content: ""; position: absolute; left: 22%; top: -14px; width: 56%; height: 34px; border: 5px solid #14242b; border-bottom: 0; border-radius: 40px 40px 0 0; clip-path: polygon(0 0, 100% 0, 100% 60%, 0 60%); }
.goal { font: 700 1.6rem/1.15 var(--display); order: 2; } .flames { width: 100%; gap: 6px 4px; } .flames div { font: 700 1.05rem var(--display); } .flames div svg { width: 70%; } .flames .today { grid-column: 1 / -1; order: -1; background: none; font: 700 15rem/.96 var(--display); color: #c4171f; position: relative; } .flames .today svg { position: absolute; width: 64px; right: 6%; top: 24px; }
.sheet .next { border-top: 2px dashed #a8c5cf; margin-inline: -16px; padding: 18px 16px 0; text-align: center; } .sheet .next .small { justify-content: center; }
.below { margin-top: 10px; } .below .picture { width: 200px; margin: 0 auto; } .app h1 { font-size: 2.6rem; font-weight: 700; } .app h2 { font-weight: 700; } .stats { justify-content: space-between; } .stats dd { font: 700 1.4rem var(--display); } .list li { border-top: 3px solid #14242b; }
@media (min-width: 800px) { .sheet { grid-column: 1; } .app main { grid-template-columns: 1fr 1.1fr; } .app h1 { font-size: 4.4rem; } }`,
  },
  // The front of a kiosk: striped awning, goods on the shelves with price tags, stamp card on the counter.
  "kiosk-till": {
    alt: "A shopkeeper behind her counter",
    font: "luckiest", canvas: "#bfe6f2", panel: "#ffffff", ink: "#10271d", muted: "#3c5548", tint: "#dff0e6", accent: "#0b6b41", on: "#ffffff", spark: "#ffc845",
    layout: "sign: words / keeper: picture / shop: list / counter: scene next extra stats how",
    css: TILES + `body { background: #e8c48d; } .app { --r: 20px; background: linear-gradient(#bfe6f2 0 460px, #e8c48d 460px); } .app main { gap: 0; }
.sign { background: #0b6b41; color: #fff; margin-inline: -16px; padding: 18px 16px 62px; text-align: center; mask: radial-gradient(circle at 50% calc(100% - 26px), #000 25px, #0000 26px) 50% 0 / 52px 100% repeat-x, linear-gradient(#000 0 0) 0 0 / 100% calc(100% - 26px) no-repeat; background: repeating-linear-gradient(90deg, #ffffff 0 52px, #0b6b41 52px 104px) calc(50% - 26px) 100% / auto 48px repeat-x, #0b6b41; } .sign p { margin-inline: auto; } .app h1 { font-size: 2.4rem; }
.keeper { margin-top: -30px; z-index: -1; } .keeper .picture { width: min(400px, 100%); margin: 0 auto; }
.shop { background: #f7e3bd; border: 10px solid #8b5a2b; border-top: 0; padding: 18px 12px; z-index: -1; } .app { isolation: isolate; } .list h2 { text-align: center; padding-top: 16px; }
.list li { background: #fff; border-radius: 12px 12px 0 0; border-bottom: 9px solid #8b5a2b; padding: 14px 12px 12px; } .list .line strong { font: 400 1.12rem/1.15 var(--display); } .list .line b { background: #ffc845; color: #10271d; padding: 3px 10px; align-self: start; rotate: -3deg; }
.list .chip { background: #0b6b41; color: #ffffff; }
.counter { background: #8b5a2b; margin-inline: -16px; padding: 22px 16px; color: #fff; } .counter .stats dt, .app .counter .small { color: #ffe9c9; } .counter .stamps { color: #10271d; rotate: -1.5deg; border-radius: 6px; } .counter .stamps h3 { font-weight: 400; } .counter .first { background: #ffc845; color: #10271d; } .counter .stats { justify-content: space-between; }
@media (min-width: 800px) { .app { background: linear-gradient(#bfe6f2 0 560px, #e8c48d 560px); } .app main { grid-template-columns: 1.3fr 1fr; } .sign, .keeper { grid-column: 1 / -1; margin-inline: 0; } .keeper .picture { width: 480px; } .counter { margin: 0; align-self: stretch; } .shop { align-self: stretch; padding-top: 30px; } }`,
  },
  // An old map, scorched at the edges, that fills the screen. The clues are written down the side.
  "treasure-trail": {
    alt: "An old hand-drawn map",
    font: "rye", canvas: "#e9cd8f", panel: "#f3dea9", ink: "#3a1f08", muted: "#5d3a17", tint: "#d8b56c", accent: "#96260c", on: "#fff4d9", link: "#86200a", spark: "#ffcf4a",
    layout: "map-top: scene words / satchel: next extra stats list how",
    css: full(".map-top") + `.app { --btn: 5px 14px 6px 12px; background: radial-gradient(ellipse 74% 56% at 50% 50%, #0000 70%, #7a431466 100%) fixed, radial-gradient(circle at 20% 24%, #d8b56c, #0000 26%), radial-gradient(circle at 84% 62%, #d8b56c, #0000 30%), #e9cd8f; }
.map-top { padding-inline: 0; gap: 0; } .map-top .map { background: var(--art) center / 100% 100% no-repeat; } .map > path:nth-of-type(-n + 3) { display: none; } .map-top .map { width: 100%; max-width: 900px; min-width: 460px; margin-inline: -35px; } .map-top .words { padding: 4px 24px; text-align: center; } .map-top .words p { margin-inline: auto; } .app h1 { font-size: 2.5rem; line-height: 1.08; }
.next { border: 3px solid #3a1f08; border-radius: 200px 14px 225px 12px / 14px 225px 12px 200px; padding: 18px; } .stats { justify-content: space-around; text-align: center; } .stats dd { font: 400 1.3rem var(--display); }
.list li { padding: 14px 0 14px 54px; position: relative; border-bottom: 3px dashed #96260c88; } .list li::before { content: ""; position: absolute; left: 6px; top: 18px; width: 30px; height: 30px; background: linear-gradient(45deg, #0000 40%, #96260c 41% 59%, #0000 60%), linear-gradient(-45deg, #0000 40%, #96260c 41% 59%, #0000 60%); }
@media (min-width: 800px) { .map-top { grid-template-columns: 1.4fr 1fr; align-items: center; padding-inline: max(32px, calc(50vw - 540px)); } .map-top .map { margin: 0; } .map-top .words { text-align: left; } .app h1 { font-size: 3.8rem; } .satchel { grid-column: 1 / -1; } }`,
  },
  // A chat. Your side, their side, and the box you type in at the bottom.
  "shout-swap": {
    alt: "Two people with megaphones",
    font: "baloo", canvas: "#8fa3ff", panel: "#b3c0ff", ink: "#10123d", muted: "#2b2f66", tint: "#a3b3ff", accent: "#10123d", on: "#ffffff", spark: "#ffe14d",
    layout: "chat: words picture scene stats / box: next extra / past: list how",
    css: BAR + ground(".next", "#ffffff", "#10123d", "#4b4f7d", "#2a34c9") + `.app { --btn: 99px; } .app h1, .app h2 { font-weight: 700; line-height: 1; } .app header { background: #ffffff; margin-inline: calc(50% - 50vw); max-width: none; padding-inline: max(16px, calc(50vw - 540px)); }
.chat .picture { width: 220px; margin: 0 0 -20px auto; }
.words { background: #ffffff; width: 88%; border-radius: 26px 26px 26px 6px; padding: 18px 20px; margin-top: 16px; } .words p { color: #35386b; } .app h1 { font-size: 2.1rem; }
.swap { width: 100%; grid-template-columns: 1fr; gap: 12px; } .swap .side { width: 82%; min-height: 0; border-radius: 26px 26px 26px 6px; padding: 16px 20px; font-size: 1.15rem; background: #ffe14d; color: #10123d; } .swap .side small, .swap .side:first-child small { color: #10123d; } .swap .side:last-child { justify-self: end; border-radius: 26px 26px 6px 26px; font-size: 1.15rem; padding: 16px 20px; } .swap .arrows { display: none; }
.stats { justify-content: center; text-align: center; } .next { border-radius: 26px 26px 0 0; } .list li { background: #b3c0ff; border-radius: 22px 22px 22px 6px; padding: 12px 18px; margin: 0 14% 10px 0; --panel: #ffffff; } .list li:nth-child(even) { margin: 0 0 10px 14%; border-radius: 22px 22px 6px 22px; background: #ffffff; --panel: #e4e8ff; }
@media (min-width: 800px) { .app h1 { font-size: 3.2rem; } .next { border-radius: 26px; padding: 26px; } }`,
  },
};
