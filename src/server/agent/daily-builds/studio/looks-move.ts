import { full, ground, TILES, type Look } from "./looks";

export const MOVE: Record<string, Look> = {
  // The night sky is the page. The controls sit on the hill you're watching from.
  "launch-night": {
    alt: "Four friends on a hill pointing at the sky",
    font: "yeseva", canvas: "#0a0e33", panel: "#171c52", ink: "#f4f2ff", muted: "#b9bce8", tint: "#2a3078", accent: "#ffd98a", on: "#14173f", link: "#ffd98a", spark: "#ffd98a",
    layout: "night: scene words / hill: picture next extra stats list how",
    css: full(".night") + full(".hill") + ground(".hill", "#14233a", "#f4f2ff", "#b9c6dd", "#ffd98a") + `body { background: #14233a; } .app { --btn: 99px; background: linear-gradient(#050823, #1b2168 620px, #5b3f86 860px); } .app header { position: absolute; inset: 0 16px auto; } .app header .chip { background: none; }
.night { padding-inline: 0; min-height: 78svh; gap: 0; } .sky { width: 100%; border-radius: 0; background: none; } .sky svg { width: 100%; min-width: 620px; margin-left: calc(50% - max(50%, 310px)); max-width: none; } .sky .clock b { font-size: 3.2rem; } .night .words { text-align: center; padding: 14px 26px 170px; } .night .words p { margin-inline: auto; } .app h1 { font-size: 2.3rem; }
.hill { border-radius: 50% 50% 0 0 / 74px 74px 0 0; margin-top: -40px; margin-bottom: -32px; padding-block: 58px 40px; text-align: center; } .hill .picture { width: min(330px, 90%); margin: -176px auto 0; filter: brightness(.7); }
.hill .small, .hill .stats, .hill .meta { justify-content: center; } .hill .list li { padding: 14px 0; } .hill .acts.row { justify-content: center; } .hill .line { justify-content: center; } .hill .line strong { font: 400 1.25rem/1.3 var(--display); }
@media (min-width: 800px) { .night { padding-bottom: 40px; } .hill .picture { width: 460px; margin-top: -226px; } .sky .clock b { font-size: 5rem; } .app h1 { font-size: 3.6rem; } .hill > * { width: min(600px, 100%); justify-self: center; } }`,
  },
  // A drum machine: grey casing, a lit read-out, step keys, fat rubber pads.
  "beat-bank": {
    alt: "Cassettes and orange headphones",
    font: "orbitron", canvas: "#cfcdc6", panel: "#e2e0da", ink: "#1c1b1a", muted: "#4a4844", tint: "#b7b4ab", accent: "#1c1b1a", on: "#ffffff", link: "#9c2500", spark: "#ff5a1f",
    layout: "machine: stats scene next extra / crate: picture words list how",
    css: TILES + `.app { --btn: 9px; background: repeating-linear-gradient(0deg, #00000006 0 1px, #0000 1px 3px), #cfcdc6; } .app header { border-bottom: 2px solid #1c1b1a; }
.machine { gap: 12px; padding-top: 14px; } .machine .stats { background: #2b0d05; padding: 12px 16px; border-radius: 6px; box-shadow: inset 0 0 0 4px #1c1b1a, inset 0 0 26px #000; justify-content: space-between; --muted: #ffae8f; } .machine .stats dd { font: 700 1.3rem var(--display); color: #ff7a45; text-shadow: 0 0 12px #ff5a1f; }
.pad { width: 100%; background: #1c1b1a; border-radius: 6px; padding: 16px 12px; } .pad .row { grid-template-columns: 1fr; gap: 3px; } .pad .steps { gap: 4px; } .pad .steps button { min-height: 42px; border-radius: 3px; box-shadow: inset 0 -4px 0 #0006; }
.machine .acts { grid-template-columns: 1fr 1fr; gap: 12px; } .app .machine .first, .app .machine .second { min-height: 96px; border-radius: 12px; background: #3a3936; color: #ffffff; box-shadow: 0 7px 0 #1c1b1a, inset 0 0 0 2px #55534e; } .app .machine .first { background: #ff5a1f; color: #1c0a02; box-shadow: 0 7px 0 #a83206; } .app .machine .first:only-child { grid-column: 1 / -1; }
.crate { margin-top: 14px; } .crate .picture { width: 230px; margin: 0 auto -8px; } .app h1 { font-size: 1.8rem; font-weight: 700; } .app h2 { font-size: 1.1rem; font-weight: 700; } .list li { background: #1c1b1a; color: #ffffff; border-radius: 10px; padding: 14px 12px 12px; --muted: #c9c6bf; --link: #ffae8f; --panel: #3a3936; } .list li::before { content: ""; display: block; height: 46px; border-radius: 6px; margin-bottom: 10px; background: radial-gradient(circle, #1c1b1a 0 6px, #ffffff 7px 15px, #0000 16px) 0 0 / 50% 100%, #ff5a1f; } .list li:nth-child(even)::before { background-color: #f2b705; } .list li:nth-child(3n)::before { background-color: #2aa7a0; }
@media (min-width: 800px) { .app main { grid-template-columns: 1.5fr 1fr; } .pad { padding: 26px; } .pad .steps button { min-height: 60px; } .app h1 { font-size: 2.4rem; } }`,
  },
  // An arcade screen: the fight fills the top, the pad sits under your thumbs.
  "boss-bash": {
    alt: "A purple monster getting weaker",
    font: "pixel", canvas: "#1c1140", panel: "#2b1a5c", ink: "#ffffff", muted: "#c9bdf2", tint: "#43308a", accent: "#ff4f5e", on: "#1c0610", link: "#ffd84d", spark: "#ffd84d",
    layout: "screen: scene stats / pad: next extra / book: words list how",
    css: `.app { --btn: 0; --r: 0; } .app h1 { font-size: 1.5rem; line-height: 1.5; } .app h2 { font-size: 1rem; line-height: 1.6; }
.scene { margin-inline: -16px; background: linear-gradient(#0000 78%, #35c46a 78% 81%, #1c8a4a 81%), repeating-linear-gradient(90deg, #ffffff14 0 4px, #0000 4px 61px), linear-gradient(#3d2ba0, #7a3ab5 70%, #ff8a5c 78%); padding: 18px 16px 22px; } .boss { gap: 14px; } .boss .monster { width: 290px; max-width: 100%; margin: -16px 0; filter: drop-shadow(8px 8px 0 #0005); } .pic { image-rendering: pixelated; } .boss > b { font: 400 .7rem var(--display); }
.boss .hp { order: -1; border-radius: 0; border: 4px solid #fff; background: #1c1140; height: 28px; } .boss .hp i { background: repeating-linear-gradient(90deg, #ff4f5e 0 12px, #d92f45 12px 14px); } .boss .teams span { border-radius: 0; box-shadow: 4px 4px 0 #0007; }
.stats { justify-content: space-between; } .stats dd { font: 400 .8rem/1.6 var(--display); color: var(--spark); }
.app .first, .app .second { box-shadow: inset 0 -6px 0 #0005, 0 0 0 4px #000; font: 400 .76rem/1.5 var(--display); min-height: 64px; } .next .acts { gap: 14px; }
.list li { border-bottom: 4px dotted var(--tint); } .app .chip { box-shadow: 0 0 0 3px #000; }
@media (min-width: 800px) { .boss .monster { width: 420px; } .app main { grid-template-columns: 1.4fr 1fr; } .screen { grid-row: span 2; } .scene { margin: 0; padding: 40px; border: 8px solid #000; } .app h1 { font-size: 1.9rem; } }`,
  },
  // A clothbound book: gold on the cover, then the open page.
  "fork-tales": {
    alt: "A bus stopped at an old gate at night",
    font: "gloock", canvas: "#1d4b3c", panel: "#26594a", ink: "#f3efe0", muted: "#cfe0d2", tint: "#2c6350", accent: "#e3b34c", on: "#1b2a20", link: "#f0c768", spark: "#f0c768",
    layout: "cover: words / page: picture scene / shelf: next extra stats list how",
    css: `.app { --btn: 4px; --r: 6px; } .cover { border: 2px solid #e3b34c; outline: 1px solid #e3b34c; outline-offset: 5px; margin: 8px 6px 0; padding: 30px 18px; text-align: center; color: #f0c768; } .cover p { margin-inline: auto; color: #f3efe0; } .app h1 { font-size: 2.7rem; }
.page { background: #f4f6f1; margin-inline: -16px; color: #1b2a20; } .page .picture { width: min(330px, 84%); margin: 26px auto -30px; mix-blend-mode: multiply; } .book { width: min(560px, 100%); min-height: 40svh; background: none; border: 0; border-radius: 0; box-shadow: none; padding: 34px 26px; } .book p { font-size: 1.36rem; line-height: 1.5; } .book > p::first-letter { font-size: 4.1rem; line-height: .8; float: left; padding: 6px 9px 0 0; color: #1d6a50; } .book small { color: #4c5a50; }
.book .paths button { background: none; color: #14513c; border-radius: 0; padding: 10px 0; border-bottom: 1px solid #14513c; font: 400 1.08rem var(--display); } .book .paths .chip { border: 0; } .book .acts.row { gap: 18px; }
.stats { justify-content: center; text-align: center; } .shelf { text-align: center; } .app .shelf .small { justify-content: center; } .list li { border-top: 1px solid #3f7763; } .shelf .list { text-align: left; } .shelf .list h2 { text-align: center; } .how { text-align: left; } .bar { height: 3px; }
@media (min-width: 800px) { .cover { grid-row: span 2; min-height: 600px; align-content: center; } .page { margin: 0; box-shadow: 10px 10px 0 -2px #dfe5da, 20px 20px 0 -4px #cbd5c7; } .app h1 { font-size: 4rem; } }`,
  },
  // An envelope with its flap open, the card coming out of it, and stamps for the ones you've sent.
  "pop-card": {
    alt: "A paper cake and a paper bouquet",
    font: "lobster", canvas: "#d9c8ff", panel: "#eae0ff", ink: "#34105f", muted: "#573a83", tint: "#c6affa", accent: "#d61f69", on: "#ffffff", link: "#9c0f49", spark: "#ffd23f",
    layout: "desk: words scene / letter: next extra stats / stamps: list how",
    css: TILES + ground(".letter", "#ffffff", "#34105f", "#573a83", "#b01355") + `.app { --btn: 99px; background: radial-gradient(#ffffff 0 4px, #0000 5px) 0 0 / 70px 70px, radial-gradient(#ffd23f 0 4px, #0000 5px) 35px 22px / 70px 70px, radial-gradient(#ff8fb8 0 4px, #0000 5px) 14px 48px / 70px 70px, #d9c8ff; }
.words { text-align: center; } .words p { margin-inline: auto; } .app h1 { font-size: 3.1rem; line-height: 1; } .desk { gap: 22px; } .pop { z-index: 1; margin-bottom: -70px; rotate: -3deg; }
.letter { padding: 96px 18px 22px; position: relative; border-radius: 0 0 14px 14px; background-image: linear-gradient(32deg, #0000 50%, #efe7ff 50.4%), linear-gradient(-32deg, #0000 50%, #e6daff 50.4%); background-size: 50.2% 110px; background-repeat: no-repeat; background-position: 0 0, 100% 0; text-align: center; } .letter .small, .letter .stats { justify-content: center; } .app h2 { font-size: 1.8rem; }
.stamps { margin-top: 14px; } .list li { background: #ffffff; padding: 18px 14px; outline: 5px dotted #d9c8ff; outline-offset: -3px; } .list li:nth-child(3n + 1) { background: #ffe1ec; } .list li:nth-child(3n) { background: #fff3c9; }
@media (min-width: 800px) { .desk { grid-row: span 2; } .app h1 { font-size: 4.4rem; } .pop { margin-bottom: 0; } .letter { padding-top: 120px; } }`,
  },
  // A waiting room: the red number board on the wall, a paper ticket in your hand.
  "next-up": {
    alt: "Five people waiting in a salon",
    font: "vt323", canvas: "#dbe3e6", panel: "#ffffff", ink: "#15202b", muted: "#465561", tint: "#c3ced3", accent: "#0a5bb5", on: "#ffffff", spark: "#ff4a3d",
    layout: "sign: scene / ticket: next extra stats / hall: picture words list how",
    css: full(".sign") + ground(".ticket", "#fff7d6", "#15202b", "#5a4f2a", "#0a4d99") + `.app { --btn: 4px; --r: 4px; background: linear-gradient(45deg, #cdd8dc 25%, #0000 25% 75%, #cdd8dc 75%) 0 0 / 64px 64px, linear-gradient(45deg, #cdd8dc 25%, #0000 25% 75%, #cdd8dc 75%) 32px 32px / 64px 64px, #dbe3e6; } .app header { background: #ffffff; margin-inline: calc(50% - 50vw); max-width: none; padding-inline: max(16px, calc(50vw - 540px)); }
.sign { background: #161314; padding-block: 12px 16px; border-bottom: 10px solid #2d2829; } .board { width: 100%; max-width: 760px; } .board .now { background: radial-gradient(#0000 55%, #161314 58%) 0 0 / 5px 5px, #2a0a08; border-radius: 4px; padding: 14px 8px; font: 400 1.4rem var(--display); } .app .board .now b { font: 400 11.5rem/.78 var(--display); color: #ff4a3d; text-shadow: 0 0 30px #ff4a3d99; } .board .line { color: #ffffff; } .board .line .me { color: #ffd84d; } .board .line svg { --accent: #ffd84d; }
.ticket { margin: 10px 14px 0; padding: 26px 18px 34px; clip-path: polygon(0 0, 100% 0, 100% 100%, 94% calc(100% - 10px), 88% 100%, 82% calc(100% - 10px), 76% 100%, 70% calc(100% - 10px), 64% 100%, 58% calc(100% - 10px), 52% 100%, 46% calc(100% - 10px), 40% 100%, 34% calc(100% - 10px), 28% 100%, 22% calc(100% - 10px), 16% 100%, 10% calc(100% - 10px), 4% 100%, 0 calc(100% - 10px)); text-align: center; } .ticket .small, .ticket .stats { justify-content: center; } .ticket h2 { font-size: 2.6rem; line-height: .95; }
.hall .picture { width: 100%; max-width: 480px; margin: 0 auto; }
.app h1 { font-size: 3.2rem; line-height: .9; } .stats dd { font: 400 1.6rem/1 var(--display); } .hall { background: #ffffff; padding: 18px 16px; } .list li { border-top: 2px solid #c3ced3; }
@media (min-width: 800px) { .app .board .now b { font-size: 17rem; } .app h1 { font-size: 4.4rem; } }`,
  },
  // A concrete wall with a mural going up on it, and the paint at your feet.
  "wall-of-dots": {
    alt: "An artist with a spray can",
    font: "marker", canvas: "#b7bfc3", panel: "#cdd4d7", ink: "#12181b", muted: "#38444a", tint: "#9fa9ae", accent: "#b8004f", on: "#ffffff", link: "#7d0036", spark: "#ffd84d",
    layout: "mural: scene / spray: words picture / kit: next extra stats list how",
    css: full(".mural") + `.app { --btn: 6px; background: linear-gradient(#0000 calc(100% - 3px), #9aa5aa 0) 0 0 / 100% 150px, linear-gradient(90deg, #0000 calc(100% - 3px), #9aa5aa 0) 0 0 / 210px 100%, #b7bfc3; }
.mural { padding: 0; } .wall { width: 100%; max-width: 620px; gap: 0; } .wall canvas { border-radius: 0; border-block: 5px solid #12181b; } .wall .paint { background: #12181b; padding: 10px 8px 12px; gap: 8px; } .wall .paint button { min-height: 0; aspect-ratio: 1; border-radius: 50%; border: 0; box-shadow: inset 0 0 0 3px #ffffff66; } .wall .paint .on { outline-color: #ffffff; }
.spray .words { rotate: -4deg; padding: 14px 0 8px; } .app h1 { font-size: 3rem; line-height: .98; color: #b8004f; text-shadow: 3px 3px 0 #ffffff; } .spray .words p { background: #12181b; color: #ffffff; padding: 6px 12px; width: fit-content; }
.spray .picture { width: 220px; margin: -26px 0 -16px auto; }
.kit { border-top: 5px solid; padding-top: 16px; } .stats { justify-content: space-between; } .stats dd { font: 400 1.2rem var(--display); } .list li { border-top: 2px dashed; } .list .art canvas { width: 52px; }
@media (min-width: 800px) { .mural { margin: 0; grid-column: 1; grid-row: span 2; } .app h1 { font-size: 4.2rem; } }`,
  },
};
