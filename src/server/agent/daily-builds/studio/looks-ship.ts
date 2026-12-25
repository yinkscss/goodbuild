import { BAR, full, ground, SHELF, TILES, type Look } from "./looks";

export const SHIP: Record<string, Look> = {
  // A ring so big it runs off the page, and everyone in it as a bead on a string.
  "ajo-ring": {
    alt: "Five hands dropping coins into one bowl",
    font: "shrikhand", canvas: "#8a2f14", panel: "#74250e", ink: "#fff2de", muted: "#f6cfae", tint: "#a2431f", accent: "#ffb545", on: "#3a1206", link: "#ffcb7d", spark: "#ffe2a8",
    layout: "circle: scene stats / mat: picture words / turn: next extra list how",
    css: BAR + SHELF + `.app { background: radial-gradient(circle at 50% 250px, #b1471f 0 190px, #9d3b19 191px 270px, #8a2f14 271px); }
.scene svg { width: min(460px, 104vw); max-width: none; margin: -4px -40px -6px; }
.stats { justify-content: center; text-align: center; gap: 8px 30px; } .stats dd { font: 400 1.35rem/1.2 var(--display); }
.words { text-align: center; } .words p { margin-inline: auto; } .app h1 { font-size: 2.5rem; }
.mat .picture { width: min(380px, 100%); margin: 0 auto; }
.next { background: #5c1c09; border-radius: 26px 26px 0 0; } .app { --btn: 99px; }
.list li { width: 138px; border-radius: 99px 99px 20px 20px; background: var(--panel); padding: 30px 12px 16px; text-align: center; } .list .meta { justify-content: center; flex-direction: column; }
@media (min-width: 800px) { .circle { grid-row: span 2; } .mat { grid-template-columns: 210px 1fr; align-items: center; } .mat .words { text-align: left; } .mat .picture { width: 230px; } .app { background: radial-gradient(circle at 30% 330px, #b1471f 0 300px, #9d3b19 301px 420px, #8a2f14 421px); } .scene svg { width: 620px; margin: 0 -40px; } .next { border-radius: 26px; padding: 24px; } }`,
  },
  // A brown paper parcel: an address label stuck on the front, tape across it, luggage tags underneath.
  "safe-trade": {
    alt: "A parcel tied with red string and sealed with wax",
    font: "typewriter", canvas: "#cf9f68", panel: "#dcb07b", ink: "#2b1a0c", muted: "#46290f", tint: "#bd8b52", accent: "#a3121c", on: "#ffffff", link: "#650a11", spark: "#ffd84d",
    layout: "label: words picture scene / tape: next extra / tags: list stats how",
    css: full(".tape") + ground(".label", "#ffffff", "#1d1b1a", "#56504a", "#a3121c", "--accent: #a3121c;") + ground(".tape", "#f1e0b4", "#2b1a0c", "#5c3d1a", "#8a0d16") + `.app { --btn: 3px; --r: 4px; background: linear-gradient(90deg, #0000 49.6%, #a97640 49.7% 50.1%, #0000 50.2%), repeating-linear-gradient(94deg, #00000008 0 2px, #0000 2px 9px), #cf9f68; }
.label { border: 3px solid #1d1b1a; padding: 0 16px 74px; rotate: -1.2deg; gap: 8px; box-shadow: 3px 4px 0 #0003; position: relative; } .label .words { border-bottom: 3px solid; padding: 14px 0; } .app h1 { font-size: 1.9rem; }
.label .picture { width: 210px; margin: -26px -26px -8px auto; rotate: 5deg; }
.label::after { content: ""; position: absolute; inset: auto 16px 14px; height: 46px; background: repeating-linear-gradient(90deg, #1d1b1a 0 2px, #0000 2px 5px, #1d1b1a 5px 9px, #0000 9px 11px, #1d1b1a 11px 12px, #0000 12px 17px); }
.tape { margin-top: 12px; padding-block: 22px; border-block: 9px solid; border-image: repeating-linear-gradient(135deg, #a3121c 0 14px, #f1e0b4 14px 28px) 9; rotate: .8deg; } .tape .next { max-width: 560px; }
.list li { background: #ffffff; margin-bottom: 14px; padding: 14px 16px 14px 48px; clip-path: polygon(24px 0, 100% 0, 100% 100%, 24px 100%, 0 calc(100% - 24px), 0 24px); position: relative; --link: #a3121c; --muted: #56504a; --panel: #f0ebe4; } .list li::before { content: ""; position: absolute; left: 15px; top: calc(50% - 9px); width: 18px; height: 18px; border-radius: 50%; background: #cf9f68; box-shadow: inset 0 0 0 3px #a3121c; }
.stats { justify-content: space-between; border-block: 2px dashed; padding: 12px 0; }
@media (min-width: 800px) { .label { grid-column: 1 / -1; display: grid; grid-template-columns: 1.1fr 300px 1fr; gap: 24px; align-items: center; } .label .picture { width: 320px; margin: -40px 0 0 -10px; } .label .words { border: 0; } .app h1 { font-size: 3rem; } .tags { grid-column: 1 / -1; } .tags .list ul { display: grid; grid-template-columns: 1fr 1fr; gap: 0 18px; } }`,
  },
  // A photocopied fan magazine: dots, cut-out words, everything pasted on at an angle.
  "fan-club": {
    alt: "A singer in pink sunglasses at the microphone",
    font: "knewave", canvas: "#ff5c9e", panel: "#ff86b6", ink: "#1f0713", muted: "#43061f", tint: "#ffa9cb", accent: "#1f0713", on: "#fff36b", link: "#4d0026", spark: "#fff36b",
    layout: "cover: picture words scene / flyer: next extra stats / zine: list how",
    css: ground(".flyer", "#fff36b", "#1f0713", "#4e3a10", "#8d0041") + `.app { --btn: 0; --r: 0; background: radial-gradient(#ff2f83 22%, #0000 24%) 0 0 / 13px 13px, #ff5c9e; }
.cover .picture { width: min(330px, 90%); margin: 0 auto -92px; } .cover .words { position: relative; }
.scene { background: #ffffff; margin: 0 -30px; padding: 26px 30px 30px; clip-path: polygon(0 6%, 12% 0, 30% 5%, 52% 1%, 74% 6%, 100% 0, 100% 90%, 84% 97%, 60% 92%, 38% 100%, 16% 93%, 0 98%); --panel: #ffffff; --tint: #ffd0e2; --muted: #43061f; --link: #1f0713; --accent: #e0106a; } .scene svg { width: 420px; rotate: -4deg; }
.app h1 { font-size: 2.5rem; line-height: 1.34; rotate: -3deg; margin: 4px 0 14px; } .app h1 { display: inline; background: #1f0713; color: #ffffff; box-decoration-break: clone; -webkit-box-decoration-break: clone; padding: 2px 10px; } .words { rotate: -2deg; } .words p { margin-top: 12px; background: #ffffff; padding: 8px 12px; width: fit-content; }
.flyer { rotate: 1.4deg; padding: 20px 18px; box-shadow: 8px 8px 0 #1f0713; margin-top: 12px; } .flyer .stats { border-top: 3px solid; padding-top: 12px; justify-content: space-between; }
.zine { margin-top: 18px; } .list li { background: #ffffff; padding: 14px 16px; margin-bottom: 16px; rotate: -1.6deg; box-shadow: 4px 4px 0 #1f071355; --panel: #ffe3ef; } .list li:nth-child(even) { rotate: 1.3deg; background: #fff36b; margin-left: 26px; } .list li:nth-child(3n) { background: #1f0713; color: #ffffff; --muted: #ffc2da; --link: #fff36b; --panel: #43061f; } .list .line strong { font: 400 1.25rem/1.2 var(--display); }
@media (min-width: 800px) { .cover { grid-column: 1 / -1; grid-template-columns: 1fr 1fr; align-items: center; } .cover .picture { grid-row: span 2; width: 460px; margin: 0; } .app h1 { font-size: 3.8rem; } .scene { margin: 0 -40px 0 0; } }`,
  },
  // An architect's drawing: white lines on blue, a frame round the sheet and a title block in the corner.
  "stage-fund": {
    alt: "A plan of a solar cargo tricycle",
    font: "chakra", text: "chakra", canvas: "#14418b", panel: "#0f3573", ink: "#f3f8ff", muted: "#c0d5f8", tint: "#27569f", accent: "#ffffff", on: "#0f3573", link: "#ffffff", spark: "#ffd23f",
    layout: "sheet: picture scene / title: words stats / work: next extra list how",
    css: `.app { --btn: 0; --r: 0; background: linear-gradient(#ffffff1c 1px, #0000 1px) 0 0 / 100% 88px, linear-gradient(90deg, #ffffff1c 1px, #0000 1px) 0 0 / 88px 100%, linear-gradient(#ffffff0d 1px, #0000 1px) 0 0 / 100% 22px, linear-gradient(90deg, #ffffff0d 1px, #0000 1px) 0 0 / 22px 100%, #14418b; }
.sheet { border: 2px solid; outline: 1px solid; outline-offset: 5px; margin: 6px; padding: 30px 8px 18px; position: relative; } .sheet::before { content: ""; position: absolute; inset: 14px 10px auto; height: 9px; border: solid; border-width: 0 1px; background: linear-gradient(#f3f8ff 0 0) center / 100% 1px no-repeat; }
.sheet .picture { width: 92%; margin: 0 auto; }
.title { gap: 0; border: 2px solid; margin: 0 6px; background: #0f3573; } .title .words { padding: 14px; border-bottom: 1px solid; } .app h1 { font-size: 2rem; font-weight: 700; } .title .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(90px, 1fr)); gap: 0; } .title .stats div { padding: 9px 12px; border-right: 1px solid; } .title .stats div:last-child { border: 0; }
.next { border-left: 6px double; padding-left: 16px; } .app .second, .app .chip { background: none; box-shadow: inset 0 0 0 1.5px #ffffff; }
.list li { border-left: 1px dashed; margin-left: 9px; padding: 10px 0 14px 24px; position: relative; } .list li::before { content: ""; position: absolute; left: -6px; top: 17px; width: 11px; height: 11px; border: 1.5px solid; background: #14418b; rotate: 45deg; } .bar { border: 1px solid; background: none; height: 10px; }
@media (min-width: 800px) { .app main { grid-template-columns: 1fr 1fr; } .sheet { grid-row: span 2; } .title { margin: 0; } .app h1 { font-size: 2.7rem; } }`,
  },
  // A payslip: the pie is cut off by the top of the page, and the figures run down a dotted ledger.
  "pay-split": {
    alt: "A pie cut into four slices",
    font: "zilla", canvas: "#d9ecdf", panel: "#eef7f0", ink: "#0f2a20", muted: "#36554a", tint: "#c0dccb", accent: "#0b5a43", on: "#ffffff", spark: "#ff8f5a",
    layout: "pie: picture / slip: words stats next extra / ledger: scene list how",
    css: full(".pie") + `.app { --btn: 6px; background: repeating-radial-gradient(circle at 100% 0, #0b5a4312 0 1px, #0000 1px 9px), #d9ecdf; } .app header { position: absolute; inset: 0 16px auto; } .app header .chip { background: #ffffff; }
.pie { height: 300px; overflow: hidden; background: #0b5a43; padding: 0; } .app header .brand { background: #ffffff; padding: 6px 12px; border-radius: 6px; } .pie .picture { width: 560px; margin: -210px 0 0 calc(50% - 280px); rotate: -14deg; }
.slip { background: #ffffff; margin-top: -46px; padding: 22px 18px; position: relative; border-top: 6px solid #ff8f5a; --panel: #eef7f0; } .app h1 { font-size: 2.1rem; font-weight: 700; } .slip .stats { display: grid; gap: 0; } .slip .stats div { display: flex; justify-content: space-between; align-items: baseline; padding: 7px 0; border-bottom: 2px dotted #0f2a2066; } .stats dt { font-size: 1rem; } .stats dd { font: 700 1.2rem var(--display); }
.list li { border-bottom: 2px dotted #0f2a2066; } .list .line strong { flex: 1; display: flex; gap: 8px; font: 700 1.1rem var(--display); } .list .line b { font: 700 1.1rem var(--display); }
@media (min-width: 800px) { .pie { height: 420px; } .pie .picture { width: 860px; margin: -400px 0 0 calc(50% - 430px); } .slip { margin-top: -90px; padding: 30px; } .app h1 { font-size: 3rem; } }`,
  },
  // A market stall: a rail of hand-painted price tags in front of a stack of crates.
  "group-buy": {
    alt: "A market stall with sacks of rice, beans and peppers",
    font: "lilita", canvas: "#ff8a2b", panel: "#ffa24f", ink: "#2a0f00", muted: "#4d1f04", tint: "#ffbb7c", accent: "#235c12", on: "#ffffff", link: "#5a1c00", spark: "#ffe03d",
    layout: "front: words picture / rail: list / stack: scene stats / join: next extra how",
    css: SHELF + BAR + full(".front") + `.app { --btn: 10px; } .app header { background: #235c12; color: #ffffff; margin-inline: calc(50% - 50vw); max-width: none; padding-inline: max(16px, calc(50vw - 540px)); } .app header .chip { background: #ffe03d; color: #2a0f00; }
.front { background: #235c12; color: #ffffff; padding-block: 4px 0; } .front .picture { width: min(440px, 100%); margin: 0 auto; } .app h1 { font-size: 2.6rem; color: #ffe03d; } .front p { color: #ffffff; }

.app main { row-gap: 0; } .rail, .stack, .join { margin-bottom: 18px; } .rail { border-top: 12px solid #7b3a10; } .rail .list h2 { margin-top: 12px; } .list ul { margin-top: 0; padding-top: 22px; } .list li { width: 190px; background: #ffe03d; padding: 26px 16px 14px; position: relative; rotate: -2deg; clip-path: polygon(50% 0, 100% 22px, 100% 100%, 0 100%, 0 22px); --panel: #ffffff; --tint: #f5c800; --link: #235c12; --accent: #235c12; } .list li:nth-child(even) { rotate: 2deg; background: #fff6d6; } .list .line strong { font: 400 1.3rem/1.1 var(--display); } .list .line b { font: 400 2rem/1.1 var(--display); }
.stack .crate { width: 100%; border-radius: 0; background: repeating-linear-gradient(0deg, #9a5320 0 58px, #7b3a10 58px 64px); border: 8px solid #7b3a10; } .crate strong, .crate span { background: #7b3a10; padding: 4px 8px; } .stats { justify-content: space-between; }
.next { background: #ff8a2b; border-top: 3px solid #7b3a10; }
@media (min-width: 800px) { .rail { grid-column: 1 / -1; } .app h1 { font-size: 4.2rem; } .front { grid-template-columns: 1fr 460px; align-items: center; } .front .picture { margin: 0; } .next { background: none; } }`,
  },
  // A workshop pegboard. Everything for hire hangs from a hook on its own tag.
  "rent-it": {
    alt: "A camera, a drill, a megaphone and an iron",
    font: "staatliches", canvas: "#2f5d62", panel: "#234a4e", ink: "#ffffff", muted: "#d3e6e6", tint: "#44777c", accent: "#ffd400", on: "#1c2b2d", link: "#ffe04d", spark: "#ff8a5c",
    layout: "board: list / clock: scene next extra / bench: picture words stats how",
    css: TILES + full(".bench") + ground(".bench", "#d89a55", "#2a1605", "#4f2c0c", "#5a1f00") + `.app { --btn: 4px; background: radial-gradient(circle, #1a3639 0 3px, #0000 3.6px) 0 0 / 26px 26px, #2f5d62; }
.board .list h2 { background: #2f5d62; width: fit-content; padding: 2px 12px 2px 0; font-size: 1.7rem; } .list ul { gap: 34px 14px; margin-top: 30px; } .list li { background: #ffd400; color: #1c2b2d; padding: 26px 12px 12px; position: relative; border-radius: 6px; --muted: #4a3d00; --link: #1c2b2d; --panel: #ffffff; } .list li::before { content: ""; position: absolute; left: calc(50% - 9px); top: -22px; width: 18px; height: 34px; border: 5px solid #d9dfe0; border-top-color: #0000; border-radius: 10px; } .list li::after { content: ""; position: absolute; left: calc(50% - 7px); top: 6px; width: 14px; height: 14px; border-radius: 50%; background: #234a4e; } .list li > * { position: relative; z-index: 1; } .list li:nth-child(3n + 2) { background: #ff8a5c; --muted: #4b1804; } .list .line strong { font: 400 1.35rem/1.05 var(--display); }
.clock { background: #234a4e; border: 6px solid #d9dfe0; border-radius: 8px; padding: 18px 16px; margin-top: 10px; } .bench { padding-block: 22px 30px; margin-top: 126px; position: relative; border-top: 14px solid #a96b2c; } .bench .picture { position: absolute; bottom: calc(100% + 13px); left: max(16px, calc(50vw - 540px)); width: min(440px, 100% - 32px); }
.app h1 { font-size: 2.9rem; line-height: 1; } .stats { justify-content: space-between; } .stats dd { font: 400 1.4rem var(--display); }
@media (min-width: 800px) { .bench { margin-top: 30px; } .app h1 { font-size: 4rem; } }`,
  },
};
