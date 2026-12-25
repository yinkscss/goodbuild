import { BAR, full, ground, type Look } from "./looks";

export const OWN: Record<string, Look> = {
  // The door of a night: your pass hangs from its lanyard, and the names are on a clipboard.
  "crew-pass": {
    alt: "A crowd dancing under party lights",
    font: "righteous", canvas: "#34106b", panel: "#451a86", ink: "#fdf0ff", muted: "#dcc4fa", tint: "#5a2aa3", accent: "#ff6fd8", on: "#2b0033", link: "#ffa6ea", spark: "#5cf2ff",
    layout: "lanyard: scene / rope: next extra stats / door: words list how",
    css: `.app { --btn: 99px; background: linear-gradient(#34106b22, #34106b 600px), var(--art) center top / auto 620px no-repeat, #34106b; }
.lanyard { position: relative; padding-top: 62px; } .lanyard::before { content: ""; position: absolute; left: calc(50% - 60px); top: -70px; width: 120px; height: 150px; border: solid #5cf2ff; border-width: 0 11px; clip-path: polygon(0 0, 100% 0, 58% 100%, 42% 100%); background: linear-gradient(66deg, #0000 46%, #5cf2ff 46% 53%, #0000 53%), linear-gradient(-66deg, #0000 46%, #5cf2ff 46% 53%, #0000 53%); border: 0; } .pass { rotate: 5deg; width: min(290px, 84%); position: relative; } .pass .front { padding-top: 190px; } .pass .front strong { font-size: 2.2rem; } .pass .stub { display: grid; }
.rope { text-align: center; } .rope .small, .rope .stats { justify-content: center; } .app .first { box-shadow: 0 0 28px #ff6fd8aa; } .stats dd { font: 400 1.3rem var(--display); color: var(--spark); }
.door { background: #fdf0ff; color: #2b0b4f; border-radius: 6px; padding: 34px 18px 20px; position: relative; margin-top: 26px; --ink: #2b0b4f; --muted: #5f4384; --link: #8a0f73; --panel: #efdcf7; --tint: #e2c8ee; } .door::before { content: ""; position: absolute; left: calc(50% - 56px); top: -14px; width: 112px; height: 30px; border-radius: 8px; background: #b9b3c9; } .app h1 { font-size: 2.1rem; } .list li { border-bottom: 1px solid #2b0b4f44; padding: 10px 0; } .list .line strong { font: 400 1.2rem var(--display); }
@media (min-width: 800px) { .app { background: linear-gradient(#34106b44, #34106b 760px), var(--art) center top / max(100%, 1140px) auto no-repeat, #34106b; } .lanyard { grid-row: span 2; } .pass { width: 380px; } .app h1 { font-size: 3rem; } }`,
  },
  // A keyring toy with a tiny screen. The page is the toy: screen, then three round buttons.
  "pocket-beast": {
    alt: "A little green beast at three ages",
    font: "silkscreen", canvas: "#7fdcc6", panel: "#a5ead9", ink: "#0d332a", muted: "#1c4f43", tint: "#5fcab1", accent: "#c2360f", on: "#ffffff", link: "#7c1d02", spark: "#ffe14d",
    layout: "toy: scene stats next extra / box: words list how",
    css: ground(".toy .scene", "#c9dba0", "#1d2b12", "#3c4d26", "#1d2b12", "--accent: #44632a; --spark: #90ad5b;") + `.app { --btn: 14px; background: linear-gradient(#a8ecdc, #7fdcc6 640px); }
.toy { background: #ff7a4d; border-radius: 48% 48% 46% 46% / 30% 30% 34% 34%; padding: 62px 30px 70px; box-shadow: inset 0 -16px 0 #d8532a, inset 0 12px 0 #ffa37f; gap: 14px; position: relative; } .toy::before { content: ""; position: absolute; left: calc(50% - 26px); top: -14px; width: 52px; height: 34px; border: 8px solid #0d332a; border-bottom: 0; border-radius: 30px 30px 0 0; }
.toy .scene { border: 12px solid #0d332a; border-radius: 22px; padding: 6px; } .toy .stats { justify-content: center; text-align: center; color: #2a0b00; --muted: #4c1500; } .toy .stats dd { font: 400 1rem var(--display); } .toy .next { text-align: center; color: #2a0b00; --muted: #4c1500; } .toy .next h2 { font-size: 1.1rem; } .toy .next .small { justify-content: center; max-width: 24ch; margin-inline: auto; }
.toy .acts { display: flex; justify-content: center; flex-wrap: wrap; gap: 14px; } .app .toy .first, .app .toy .second { width: 104px; min-height: 104px; border-radius: 50%; padding: 8px; line-height: 1.12; font-size: .92rem; background: #ffe14d; color: #0d332a; box-shadow: 0 7px 0 #b98d00; } .app .toy .second { background: #fff; box-shadow: 0 7px 0 #b9d8cf; }
.pic { image-rendering: pixelated; } .scene .beast { width: 230px; margin: -30px 0 -26px; } .list .beast { width: 64px; margin: -10px -6px; }
.app h1 { font-size: 1.8rem; line-height: 1.2; } .list li { border-bottom: 4px dotted #0d332a66; }
@media (min-width: 800px) { .toy { max-width: 480px; justify-self: center; width: 100%; } .app h1 { font-size: 2.6rem; } }`,
  },
  // A cinema at night: bulbs round the marquee, the hall below it, and stubs with bitten edges.
  "front-row": {
    alt: "An old cinema, seen from the back row",
    font: "limelight", canvas: "#17060a", panel: "#2a0d14", ink: "#fff1dc", muted: "#d9b3a6", tint: "#451420", accent: "#ffcf4a", on: "#2a0d14", link: "#ffcf4a", spark: "#fff1dc",
    layout: "house: picture words / stalls: scene / door: stats next extra list how",
    css: BAR + full(".house") + `.app { --btn: 4px; background: linear-gradient(90deg, #6d0f22, #17060a 9%, #17060a 91%, #6d0f22) fixed; }
.house { padding-inline: 0; overflow: hidden; margin-top: -58px; } .house > * { grid-area: 1 / 1; } .house .picture { width: 790px; margin-left: calc(50% - 395px); } .words { text-align: center; color: #2a0d14; width: 330px; height: 176px; margin: 146px auto 0; display: grid; align-content: center; font-size: .92rem; } .words p { margin-inline: auto; } .app h1 { font-size: 2.6rem; }
.hall .screen { background: #fff1dc; color: #2a0d14; box-shadow: 0 18px 60px 6px #fff1dc55; } .hall .cells button { background: #6d1a2c; color: #fff1dc; } .hall .cells .on { background: #35131b; color: #b98f8f; } .hall .cells .spark { background: #ffcf4a; color: #2a0d14; }
.stats { justify-content: space-between; border-block: 1px solid #6d1a2c; padding: 10px 0; }
.next { background: #2a0d14; border-top: 3px solid #ffcf4a; }
.list li { color: #2a0d14; background: radial-gradient(circle at 0 50%, #0000 9px, #fff1dc 10px) left / 51% 100% no-repeat, radial-gradient(circle at 100% 50%, #0000 9px, #fff1dc 10px) right / 51% 100% no-repeat; padding: 16px 26px; margin-bottom: 10px; } .list li .meta { color: #6b3a35; } .list li .tag, .list li b { color: #8c1027; } .list strong { font: 400 1.3rem var(--display); } .list .chip { background: #8c1027; color: #fff1dc; }
@media (min-width: 800px) { .app h1 { font-size: 3.8rem; } .house .picture { width: 1300px; margin-left: calc(50% - 650px); } .words { width: 540px; height: 290px; margin-top: 242px; font-size: 1.1rem; } .next { padding: 20px; } .hall { width: min(520px, 100%); } }`,
  },
  // A football sticker album lying open: the spread takes the whole width, empty spaces and all.
  "full-set": {
    alt: "Twelve stickers",
    font: "bowlby", canvas: "#0b6e4f", panel: "#095a41", ink: "#ffffff", muted: "#d5efe5", tint: "#187c5c", accent: "#ffd02e", on: "#10271d", link: "#ffdd66", spark: "#ff5a4e",
    layout: "spread: scene / cover: words stats / swaps: next extra list how",
    css: full(".spread") + ground(".spread", "#fbfbf6", "#10271d", "#4c5a53", "#0b6e4f", "--accent: #0b6e4f; --spark: #ffd02e;") + `.app { --btn: 8px; } .spread { padding-block: 18px 26px; box-shadow: 0 10px 0 #dcdcd2, 0 18px 0 #c3c3b7; background-image: linear-gradient(90deg, #0000 47%, #00000018 50%, #0000 53%); }
.album { width: 100%; max-width: 760px; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 10px; } .album figure { border-radius: 4px; border: 5px solid #ffffff; box-shadow: 0 2px 7px #0006; background: linear-gradient(140deg, #ffe48c, #ffb36b); } .album figure:nth-child(3n + 1) { rotate: -2.5deg; background: linear-gradient(140deg, #b9ecff, #6fb5ff); } .album figure:nth-child(4n) { rotate: 2deg; background: linear-gradient(140deg, #ffc4dc, #ff85ac); } .album .need { rotate: 0deg !important; background: repeating-linear-gradient(135deg, #0000 0 7px, #0b6e4f1f 7px 8px) !important; box-shadow: none; border: 2px dashed #0b6e4f; } .album figcaption { font-size: .66rem; }
.album .pic { filter: drop-shadow(0 2px 2px #0003); } .album .need .pic { opacity: .22; filter: grayscale(1); }
.cover { margin-top: 24px; } .app h1 { font-size: 2.2rem; } .stats { justify-content: space-between; } .stats dd { font: 400 1.3rem var(--display); color: var(--accent); }
.next { background: #ffd02e; color: #10271d; padding: 18px 16px; rotate: -1deg; --ink: #10271d; --muted: #4d3f06; --link: #10271d; --accent: #10271d; --on: #ffd02e; --tint: #ffe48c; } .list li { display: grid; border-top: 3px solid #1c8765; }
@media (min-width: 800px) { .album { grid-template-columns: repeat(6, minmax(0, 1fr)); max-width: 1000px; } .app h1 { font-size: 3.4rem; } }`,
  },
  // A school exercise book: ruled lines, a red margin, blue pen, and the teacher's marks in red.
  "skill-proof": {
    alt: "Two hands repairing a phone",
    font: "patrick", text: "patrick", canvas: "#fbfdff", panel: "#edf3fd", ink: "#1b2f7a", muted: "#44538f", tint: "#d5e1f8", accent: "#1b2f7a", on: "#ffffff", link: "#b3102d", spark: "#ffd84d",
    layout: "page: words picture next extra scene stats list how",
    css: `.app { --btn: 4px; font-size: 1.16rem; line-height: 32px; background: linear-gradient(90deg, #0000 52px, #f08a9b 52px 54px, #0000 54px), linear-gradient(#0000 31px, #b9d0f2 31px) 0 58px / 100% 32px, #fbfdff; padding-left: 68px; } .app header { margin-left: -68px; margin-right: -16px; padding: 0 16px; background: #1b2f7a; color: #ffffff; max-width: none; } .app header .chip { background: #ffffff; }
.app main { max-width: 640px; display: block; margin-left: 0; } .page { gap: 24px; padding-top: 24px; } .app h1 { font-size: 2.6rem; line-height: 1.05; } .app h2 { font-size: 1.7rem; } .words p { margin-top: 6px; line-height: 1.35; }
.page .picture { width: min(320px, 100%); mix-blend-mode: multiply; }
.next { background: #fff6b8; padding: 16px; rotate: -1deg; line-height: 1.35; --tint: #ffec85; } .scene { place-items: start; margin-left: -46px; } .scene svg { width: 420px; }
.stats { border: 2px solid #b3102d; border-radius: 50% / 40%; padding: 24px 40px; width: fit-content; line-height: 1.3; color: #b3102d; --muted: #b3102d; rotate: -2deg; } .stats dd { font-size: 1.3rem; }
.list li { border-top: 2px solid; padding: 8px 0; line-height: 1.4; } .list .line b { color: #b3102d; } .how { line-height: 1.4; }
@media (min-width: 800px) { .page { position: relative; } .page .picture { position: absolute; left: 100%; top: 10px; width: 420px; } .app { padding-left: 200px; background: linear-gradient(90deg, #0000 176px, #f08a9b 176px 178px, #0000 178px), linear-gradient(#0000 31px, #b9d0f2 31px) 0 58px / 100% 32px, #fbfdff; } .app header { margin-left: -200px; margin-right: -32px; padding: 0 32px; } .scene { margin-left: 0; } .app h1 { font-size: 3.6rem; } }`,
  },
  // A white gallery: one big frame on an empty wall, small labels, a grey floor.
  "print-shop": {
    alt: "Six art prints",
    font: "instrument", canvas: "#ffffff", panel: "#f1f1f1", ink: "#121212", muted: "#595959", tint: "#e4e4e4", accent: "#121212", on: "#ffffff", spark: "#ff4b2b",
    layout: "hang: scene / plate: words stats / desk: next extra / rooms: list how",
    css: `.app { --btn: 0; --r: 0; } .app header { min-height: 74px; } .brand { font: 400 1.3rem var(--display); }
.hang .scene { padding: 26px 0 44px; margin-inline: -16px; background: linear-gradient(#ffffff 82%, #cfd2d4 82%, #e6e8e9); } .hang .wall { width: 100%; grid-template-columns: 1fr; justify-items: center; } .hang .wall > :first-child { grid-column: auto; grid-row: auto; width: 270px; } .hang .wall > :not(:first-child) { display: none; } .print { background: #ffffff; } .print { box-shadow: 0 26px 30px -18px #0007; border: 10px solid #121212; padding: 26px; }
.plate { padding: 6px 0 14px 34%; } .app h1 { font-size: 2.7rem; line-height: .98; } .plate .words p { font-size: .94rem; } .plate .stats { display: grid; gap: 4px; font-size: .9rem; } .plate .stats div { display: flex; gap: 10px; }
.desk { border-top: 1px solid; padding-top: 16px; } .app h2 { font-size: 1.9rem; } .rooms .list ul { display: grid; grid-template-columns: 1fr 1fr; gap: 34px 22px; margin-top: 22px; } .list li, .list li.has-art { display: block; padding: 0; } .list .print { border: 6px solid #121212; padding: 14px; margin-bottom: 14px; } .list li:nth-child(even) { margin-top: 40px; } .list .line { display: block; } .list .line strong { font: 400 1.3rem/1.1 var(--display); display: block; } .list .line b { font-weight: 400; } .app .chip { padding-inline: 0; background: none; text-decoration: underline; text-underline-offset: 5px; }
@media (min-width: 800px) { .hang { grid-column: 1; } .hang .scene { padding: 50px 0 90px; } .hang .wall > :first-child { width: 420px; } .plate { padding: 60px 0 0; } .app h1 { font-size: 4.6rem; } .rooms { grid-column: 1 / -1; } .rooms .list ul { grid-template-columns: repeat(4, 1fr); } }`,
  },
  // One photograph, the whole screen, with the price where the sun is.
  "golden-hour": {
    alt: "Sunset over a lagoon, with a bus on the bridge",
    font: "abril", canvas: "#3b1236", panel: "#4d1b46", ink: "#ffeeda", muted: "#f3c9b4", tint: "#692a5c", accent: "#ffa53d", on: "#33102f", link: "#ffc27a", spark: "#ffe08a",
    layout: "photo: scene words / hand: next extra stats list how",
    css: full(".photo") + `.app { --btn: 99px; } .app header { position: absolute; inset: 0 16px auto; color: #33102f; } .app header .chip { background: #ffeeda; color: #33102f; } .app header .brand { background: #ffeeda; border-radius: 99px; padding: 6px 14px; }
.photo { padding-inline: 0; gap: 0; min-height: 88svh; grid-template-rows: 1fr auto; background: linear-gradient(#0000 40%, #3b1236cc 74%, #3b1236), var(--art) center / cover; position: relative; } .sky { width: 100%; height: 100%; grid-template-columns: minmax(0, 1fr); border-radius: 0; background: none; align-content: end; justify-items: center; text-align: center; } .dusk { position: absolute; inset: 0; background: linear-gradient(#12062e, #12062e55); pointer-events: none; } .sky b, .sky span, .photo .words { position: relative; } .sky b { font-size: 4rem; line-height: 1; padding: 16px 16px 6px; } .sky span { opacity: 1; font-size: 1.05rem; }
.photo .words { padding: 10px 24px 30px; text-align: center; } .photo .words p { margin-inline: auto; } .app h1 { font-size: 2.2rem; }
.hand { padding-top: 20px; } .stats { justify-content: space-between; } .list li { border-top: 1px solid #692a5c; } .next { text-align: center; } .next .small { justify-content: center; }
@media (min-width: 800px) { .photo { background-position: center, center 34%; } .sky b { font-size: 6.5rem; } .app h1 { font-size: 3.4rem; } .hand { grid-column: 1 / -1; width: min(620px, 100%); justify-self: center; } }`,
  },
};
