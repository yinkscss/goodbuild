import { full, ground, type Look } from "./looks";

export const PLAY: Record<string, Look> = {
  // A dark room. The board is the only light in it.
  "lights-off": {
    alt: "A glowing bulb with a moth around it",
    font: "unica", canvas: "#0e0c1d", panel: "#1a1733", ink: "#f4f1ff", muted: "#aaa4cf", tint: "#2a254f", accent: "#ffe14d", on: "#1a1733", link: "#ffe98a", spark: "#ffe14d",
    layout: "room: scene next extra / dark: picture words stats list how",
    css: `.app { --btn: 0; --r: 0; background: radial-gradient(ellipse 120% 460px at 50% 270px, #4b4170, #0e0c1d); } .app header { opacity: .86; }
.room { min-height: calc(100svh - 58px); align-content: center; text-align: center; gap: 28px; } .lights { width: 100%; max-width: 460px; background: none; padding: 0; } .lights .bulb { border-radius: 50%; } .lights > div { gap: 14px; } .lights .bulb.lit { box-shadow: 0 0 46px 8px #ffe14d88; }
.next .small { justify-content: center; } .app .first { background: none; color: var(--accent); box-shadow: inset 0 0 0 2px var(--accent); }
.dark { padding-top: 0; } .dark .picture { width: 230px; justify-self: end; margin-bottom: -40px; } .app h1 { font-size: 3.2rem; line-height: .95; } .stats { display: grid; grid-template-columns: 1fr 1fr 1fr; } .stats dd { font: 400 1.7rem var(--display); } .list li { padding: 16px 0; box-shadow: 0 1px #2a254f; }
@media (min-width: 800px) { .app h1 { font-size: 5rem; } .dark .picture { margin-top: -58px; width: 260px; } }`,
  },
  // The puzzle page of a morning paper.
  "five-to-go": {
    alt: "A cup of coffee, a pencil and glasses",
    font: "playfair", canvas: "#eceae4", panel: "#f7f6f2", ink: "#161616", muted: "#4d4b47", tint: "#d9d6cd", accent: "#161616", on: "#ffffff", spark: "#ffd84d",
    layout: "mast: words / puzzle: scene next extra / column: picture stats list how",
    css: `.app { --btn: 0; --r: 0; } .app header { border-bottom: 1px solid; min-height: 50px; } .brand span { display: none; } .brand { font: 700 1.15rem var(--display); }
.mast { text-align: center; border-bottom: 5px double; padding: 12px 0 14px; } .app h1 { font-size: 3rem; line-height: .98; font-weight: 700; } .mast p { margin-inline: auto; font-family: Georgia, serif; font-style: italic; }
.sum { width: 100%; max-width: 480px; gap: 0; border: 3px solid; } .sum .goal { border-radius: 0; } .sum .tiles { gap: 0; } .sum .tiles button { border-radius: 0; box-shadow: inset 0 0 0 1px #161616; aspect-ratio: 1; font-size: 1.7rem; font-weight: 700; background: #ffffff; } .sum .tiles .up { box-shadow: inset 0 0 0 1px #161616; transform: none; }
.column .picture { width: min(270px, 80%); margin: 0 auto; mix-blend-mode: multiply; }
.next { border-top: 1px solid; padding-top: 12px; } .app .second { background: none; box-shadow: inset 0 0 0 2px; }
.column { font-family: Georgia, serif; font-size: .95rem; } .column .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0; border-block: 1px solid; } .column .stats div { padding: 8px; border-right: 1px solid; text-align: center; } .column .stats div:last-child { border: 0; } .list li { border-bottom: 1px solid #161616; padding: 9px 0; } .app h2 { font-weight: 700; }
@media (min-width: 800px) { .mast { grid-column: 1 / -1; } .app h1 { font-size: 5.4rem; } .column { border-left: 1px solid; padding-left: 32px; } }`,
  },
  // The toy itself, standing on its feet, with the box behind it.
  "four-up": {
    alt: "Two friends holding big red and yellow discs",
    font: "titan", canvas: "#ff8f78", panel: "#ffab98", ink: "#230a3a", muted: "#481b46", tint: "#ffc3b5", accent: "#1746d1", on: "#ffffff", link: "#3f0a55", spark: "#ffe14d",
    layout: "toy: picture scene / hand: next extra / box: words stats list how",
    css: full(".box") + ground(".box", "#1746d1", "#ffffff", "#d9e3ff", "#ffe14d", "--accent: #ffe14d; --on: #230a3a;") + `body { background: #1746d1; } .app { --btn: 99px; background: radial-gradient(circle at 50% 210px, #ffc3b5 0 180px, #0000 181px), #ff8f78; }
.toy { padding: 0 0 34px; position: relative; } .toy .picture { margin-bottom: -36%; } .toy .scene .cells.round { max-width: none !important; border-radius: 26px 26px 10px 10px; padding: 14px; box-shadow: inset 0 -10px 0 #0e2f96, 0 10px 0 #0e2f96; gap: 7px; position: relative; } .toy::before, .toy::after { content: ""; position: absolute; bottom: 6px; width: 54px; height: 52px; background: #0e2f96; border-radius: 8px 8px 16px 16px; } .toy::before { left: -6px; } .toy::after { right: -6px; } .cells.round .on { background: #ff4b4b; } .cells.round .on, .cells.round .spark { box-shadow: inset 0 0 0 5px #0003; }
.hand { text-align: center; } .hand .small { justify-content: center; } .app .first { box-shadow: 0 6px 0 #0e2f96; } .hand .second { box-shadow: 0 6px 0 #e0705a; }
.box { padding-block: 26px 34px; margin-top: 16px; } .app h1 { font-size: 2.8rem; line-height: 1; } .stats dd { font: 400 1.5rem var(--display); color: var(--link); } .stats { justify-content: space-between; } .list li { background: #0e2f96; border-radius: 26px; padding: 14px 18px; margin-bottom: 10px; }
@media (min-width: 800px) { .toy .scene .cells { width: 520px; } .toy .picture { width: 500px; margin: 0 auto -170px; } .app h1 { font-size: 4.4rem; } .hand { padding-top: 60px; text-align: left; } .hand .small { justify-content: flex-start; } }`,
  },
  // A school chalkboard in its wooden frame, with the knockout drawn up in chalk.
  "noughts-cup": {
    alt: "A trophy drawn in chalk",
    font: "chalk", canvas: "#2f3a3d", panel: "#3a474a", ink: "#ffffff", muted: "#d5dddb", tint: "#4d5c60", accent: "#ffe88a", on: "#2f3a3d", link: "#ffe88a", spark: "#ff9fb2",
    layout: "board: scene picture words / ledge: next extra stats list how",
    css: full(".ledge") + ground(".ledge", "#c98d55", "#210f02", "#3a1e06", "#470f00", "--accent: #210f02; --on: #ffe88a;") + `body { background: #c98d55; } .app { --btn: 8px; background: radial-gradient(ellipse at 30% 20%, #ffffff14, #0000 50%), radial-gradient(ellipse at 80% 50%, #ffffff0f, #0000 40%), #2f3a3d; border: solid #c98d55; border-width: 12px 12px 0; }
.cup .tie { background: none; border: 2px dashed #ffffffcc; border-radius: 3px; } .cup .tree > :last-child { background: none; color: var(--accent); border: 3px solid; width: 74%; } .cup .cells { gap: 0; max-width: 270px !important; } .cup .cells button { background: none; border-radius: 0; border: 0 solid #ffffff; color: #ffffff; font: 700 3rem var(--display); } .cup .cells button:nth-child(3n + 2) { border-inline-width: 4px; } .cup .cells button:nth-child(n + 4):nth-child(-n + 6) { border-block-width: 4px; } .cup .cells .spark, .cup .cells .on { color: var(--accent); }
.board .picture { width: 170px; margin: 4px auto -6px; }
.words { text-align: center; padding-bottom: 26px; } .words p { margin-inline: auto; } .app h1 { font-size: 2.7rem; font-weight: 700; } .app h2 { font-weight: 700; font-size: 1.6rem; }
.ledge { padding-block: 20px 32px; border-top: 10px solid #8a5526; } .stats { justify-content: space-between; } .list li { border-bottom: 2px solid #8a5526; }
@media (min-width: 800px) { .board { grid-column: 1 / -1; grid-template-columns: 1fr 1fr; align-items: center; } .board .scene { grid-row: span 2; } .board .picture { width: 300px; align-self: end; } .board .words { align-self: start; } .app h1 { font-size: 4.2rem; } }`,
  },
  // A fight-night poster: two colours meet on a slant, and the names shout.
  "three-lanes": {
    alt: "A red and a gold robot boxer",
    font: "passion", canvas: "#16161f", panel: "#24242f", ink: "#ffffff", muted: "#c9c9d6", tint: "#35354a", accent: "#dc1a34", on: "#ffffff", link: "#ffc52e", spark: "#ffc52e",
    layout: "poster: scene words / corner: next extra stats list how",
    css: full(".poster") + `.app { --btn: 0; --r: 0; } .app header { position: absolute; inset: 0 16px auto; z-index: 3; } .app header .brand, .app header .chip { background: #16161f; padding: 6px 12px; color: #ffffff; }
.poster { background: linear-gradient(108deg, #ffc52e 50%, #e8203a 50.2%); padding-block: 70px 0; gap: 0; } .arena { width: 100%; max-width: 560px; gap: 0 4px; } .arena .fighter { width: 124%; margin-inline: -12%; } .list .fighter { width: 58px; } .arena .vs { font: 700 4.4rem/1 var(--display); color: #ffffff; -webkit-text-stroke: 7px #16161f; paint-order: stroke fill; z-index: 1; } .arena .lanes { background: #16161f; color: #ffffff; padding: 12px; } .arena .lane i { border-radius: 0; }
.poster .words { background: #16161f; margin-inline: -16px; padding: 18px 16px 10px; text-align: center; } .app h1 { font-size: 4.3rem; line-height: .8; text-transform: uppercase; font-weight: 700; } .poster .words p { margin: 14px auto 0; }
.app h2 { font-size: 2rem; } .stats { justify-content: space-between; } .stats dd { font: 700 1.7rem/1 var(--display); color: var(--spark); } .list li { background: linear-gradient(108deg, #e8203a 7px, #24242f 7.5px calc(100% - 7.5px), #ffc52e calc(100% - 7px)); padding: 12px 20px; margin-bottom: 8px; } .list .chip { background: #35354a; }
@media (min-width: 800px) { .poster { grid-template-columns: 1fr 1fr; align-items: center; background: linear-gradient(108deg, #ffc52e 25%, #e8203a 25.2% 46%, #16161f 46.2%); padding-bottom: 40px; } .poster .words { margin: 0; text-align: left; padding-left: 60px; } .poster .words p { margin-inline: 0; } .app h1 { font-size: 6.4rem; } .corner { grid-column: 1 / -1; } }`,
  },
  // A quiz show on your phone: the question on top, four coloured buttons filling the rest.
  "quick-fire": {
    alt: "A quiz host pointing at you",
    font: "bungee", canvas: "#1a1f8f", panel: "#262cab", ink: "#ffffff", muted: "#d4d7ff", tint: "#3a41c9", accent: "#ffe03d", on: "#1a1f5a", link: "#ffe96b", spark: "#ffe03d",
    layout: "show: scene / host: picture next extra stats / seats: words list how",
    css: full(".show") + `.app { --btn: 0; --r: 0; } .show { padding-inline: 0; } .quiz { width: 100%; gap: 0; } .quiz .ask { background: none; color: #ffffff; border-radius: 0; min-height: 200px; text-align: center; font: 400 1.6rem/1.25 var(--display); padding: 10px 22px 26px; } .quiz .answers { gap: 0; } .quiz button { min-height: 132px; border-radius: 0; font-size: 1.15rem; color: #101010; } .quiz .c0 { background: #ff7d7d; } .quiz .c1 { background: #ffd23f; } .quiz .c2 { background: #4fdc8b; } .quiz .c3 { background: #6fc3ff; } .quiz .picked { outline: 7px solid #ffffff; outline-offset: -7px; }
.host { text-align: center; } .host .picture { width: 250px; margin: 0 auto -16px; mask: linear-gradient(#000 82%, #0000); } .host .small { justify-content: center; } .stats { justify-content: center; gap: 0; } .stats div { padding: 6px 16px; } .stats dd { font: 400 1.2rem var(--display); }
.app h1 { font-size: 2rem; } .app h2 { font-size: 1.2rem; } .list ul { counter-reset: q; } .list li { counter-increment: q; padding: 14px 0 14px 54px; position: relative; border-top: 4px solid #3a41c9; } .list li::before { content: counter(q); position: absolute; left: 0; top: 8px; font: 400 2.2rem var(--display); color: #ff9d9d; } .list li:nth-child(even)::before { color: #6fe6a3; }
@media (min-width: 800px) { .quiz { grid-template-columns: 1fr 1fr; align-items: stretch; } .quiz .ask { font-size: 2.6rem; text-align: left; padding: 40px max(32px, calc(50vw - 540px)); } .quiz button { min-height: 190px; font-size: 1.4rem; } .app h1 { font-size: 3rem; } }`,
  },
  // The side of a yellow Lagos bus: two black stripes, slogan lettering, wheels, tarmac.
  "danfo-dash": {
    alt: "A full yellow danfo with luggage on its roof",
    font: "alfa", canvas: "#ffc400", panel: "#ffd451", ink: "#161206", muted: "#433603", tint: "#eab000", accent: "#161206", on: "#ffc400", link: "#5c1700", spark: "#ffffff",
    layout: "bus: scene words / tarmac: picture next extra stats list how",
    css: full(".bus") + full(".tarmac") + ground(".tarmac", "#3a3c41", "#ffffff", "#d3d5da", "#ffd451", "--accent: #ffc400; --on: #161206;") + `body { background: #3a3c41; } .app { --btn: 8px; padding-bottom: 0; } .app main { gap: 0; }
.bus { --s: 230px; background: linear-gradient(#ffc400 0 calc(100% - var(--s)), #161206 0 calc(100% - var(--s) + 16px), #ffc400 0 calc(100% - var(--s) + 26px), #161206 0 calc(100% - var(--s) + 42px), #ffc400 0); padding-block: 4px 190px; position: relative; gap: 56px; } .bus .scene .road { border: 9px solid #161206; border-radius: 26px 26px 12px 12px; } .bus .words { text-align: center; } .bus .words p { display: none; } .app h1 { font-size: 1.8rem; background: #ffc400; width: fit-content; margin-inline: auto; padding: 0 12px; }
.tarmac .picture { width: min(330px, 92%); margin: -222px auto 0; position: relative; }
.tarmac { padding-block: 62px 34px; background-image: repeating-linear-gradient(90deg, #ffffff 0 42px, #0000 42px 78px); background-size: 100% 6px; background-repeat: no-repeat; background-position: 0 46px; } .stats { justify-content: space-between; } .stats dd { font: 400 1.4rem var(--display); color: var(--link); } .list li { border-top: 2px dashed #6a6d75; }
@media (min-width: 800px) { .bus .words p { display: block; margin-inline: auto; background: #ffc400; } .app h1 { font-size: 3.6rem; } .bus { --s: 358px; padding-bottom: 250px; } .tarmac { grid-column: 1 / -1; } .tarmac .picture { width: 440px; margin-top: -300px; } .tarmac > * { width: min(720px, 100%); justify-self: center; } }`,
  },
};
