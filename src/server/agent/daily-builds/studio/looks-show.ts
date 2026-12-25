import { BAR, full, ground, type Look } from "./looks";

export const SHOW: Record<string, Look> = {
  // A salon wall: gold frames in every size, hung close together on plum.
  "clap-wall": {
    alt: "Three framed works",
    font: "poller", canvas: "#612449", panel: "#7a3460", ink: "#fff3e0", muted: "#f0cdd9", tint: "#8a4570", accent: "#f2c14e", on: "#3a102a", link: "#ffd97a", spark: "#f2c14e",
    layout: "hang: scene / gallery: list / floor: words next extra stats how",
    css: full(".hang") + full(".floor") + ground(".floor", "#c98f58", "#2a1206", "#45210a", "#501300", "--accent: #2a1206; --on: #ffe6c2;") + `body { background: #c98f58; } .app { --btn: 4px; background: repeating-linear-gradient(90deg, #0000 0 34px, #6e2b54 34px 36px), #612449; }
.hang .scene { gap: 18px; } .hang .wall { width: 100%; max-width: 640px; background: none; padding: 6px 0 0; gap: 16px 14px; } .hang .wall div { border: 11px ridge #f2c14e; background: #fff3e0; color: #2a1206; min-height: 120px; --muted: #5d3a2a; box-shadow: 0 10px 14px -6px #0008; } .hang .wall div:first-child { font: 400 1.7rem/1.05 var(--display); background: #ff9aa8; --muted: #2a1206; } .hang .wall div:last-child { background: #a8dbe0; } .hang .wall div { grid-template-rows: 1fr auto auto; align-content: stretch; padding: 0 0 10px; overflow: hidden; } .hang .wall div:first-child { grid-column: 1 / -1; grid-row: auto; } .hang .wall { grid-template-columns: 1fr 1fr; max-width: 560px; } .hang .wall .pic { width: 100%; height: 100%; min-height: 190px; aspect-ratio: auto !important; background-size: 300% auto !important; background-position-y: 50% !important; } .hang .wall span, .hang .wall small { padding: 0 10px; } .hands i { width: 24px; height: 24px; }
.gallery .list ul { columns: 2; column-gap: 12px; } .list li { break-inside: avoid; border: 6px ridge #f2c14e; background: #fff3e0; color: #2a1206; padding: 12px; margin-bottom: 12px; --muted: #5d3a2a; --link: #8a1740; --panel: #f6dcc0; } .list li:nth-child(3n + 1) { padding-block: 30px; } .list .line { display: block; } .list .line strong { font: 400 1.02rem/1.15 var(--display); } .list .line b { display: block; max-width: none; }
.floor { padding-block: 24px 36px; margin-bottom: -32px; border-top: 16px solid #fff3e0; } .app h1 { font-size: 2.2rem; line-height: 1.05; } .stats { justify-content: space-between; }
@media (min-width: 800px) { .gallery { grid-column: 1 / -1; } .gallery .list ul { columns: 4; } .app h1 { font-size: 3.4rem; } }`,
  },
  // Behind the camera: the script rolling on glass, and a red button.
  "pitch-thirty": {
    alt: "A film camera with its red light on",
    font: "teko", canvas: "#e3e6ea", panel: "#ffffff", ink: "#15171a", muted: "#4b5159", tint: "#ccd2d9", accent: "#d01224", on: "#ffffff", link: "#a80c1b", spark: "#ffd23f",
    layout: "glass: scene / desk: next extra stats / notes: picture words list how",
    css: full(".glass") + `.app { --btn: 6px; } .app header { background: #15171a; color: #ffffff; margin-inline: calc(50% - 50vw); max-width: none; padding-inline: max(16px, calc(50vw - 540px)); } .app header .chip { background: #ffffff; }
.glass { background: #15171a; padding: 0 0 26px; } .prompter { width: 100%; height: 52svh; min-height: 360px; border-radius: 0; } .prompter .words { font: 600 3.1rem/1.02 var(--display); top: 130px; text-align: center; } .prompter .words b { font: 400 1.4rem var(--display); } .prompter .clock { font: 600 3rem/1 var(--display); background: none; color: var(--spark); right: 16px; top: 0; }
.desk { text-align: center; margin-top: 4px; } .app .desk .first { width: 136px; min-height: 136px; border-radius: 50%; justify-self: center; border: 9px solid #e3e6ea; outline: 4px solid #d01224; font: 600 1.45rem/1 var(--display); } .desk .next { display: flex; flex-direction: column; } .desk .next .acts { order: -1; margin-bottom: 14px; } .desk .small, .desk .stats { justify-content: center; } .stats dd { font: 600 1.9rem/1 var(--display); }
.notes .picture { width: 170px; margin: 0 0 -10px auto; }
.app h1 { font: 600 3.6rem/.86 var(--display); } .app h2 { font: 600 2rem/1 var(--display); } .list li { background: #ffffff; padding: 14px 16px; border-left: 9px solid #15171a; margin-bottom: 8px; }
@media (min-width: 800px) { .prompter .words { font-size: 5.4rem; inset-inline: 12%; } .app h1 { font-size: 5.6rem; } }`,
  },
  // Just somewhere to write. White page, black type, one blue button.
  "thread-mill": {
    alt: "A blue thread bending into a pencil",
    font: "grotesk", text: "grotesk", canvas: "#fafcff", panel: "#ffffff", ink: "#0f1720", muted: "#56616d", tint: "#e9eef4", accent: "#0b5fd8", on: "#ffffff", spark: "#ffe14d",
    layout: "desk: words picture scene next extra / drawer: list stats how",
    css: full(".drawer") + ground(".drawer", "#e9eef4", "#0f1720", "#4a5561", "#0b52bd") + `body { background: #e9eef4; } .app { --btn: 8px; } .app h1 { font-size: 1.7rem; font-weight: 700; letter-spacing: -.03em; } .words p { color: var(--muted); font-size: .95rem; } .app h2 { font-size: 1.1rem; font-weight: 700; }
.app main { max-width: 680px; display: block; } .thread { width: 100%; gap: 0; } .thread .post { grid-template-columns: 22px 1fr; } .thread .post > b { width: auto; height: auto; background: none; color: var(--muted); align-content: start; padding-top: 12px; font-size: .9rem; } .thread .post > b::after { display: none; } .thread .box { border-radius: 0; padding: 10px 0 14px; border-bottom: 1px solid #d3dbe4; font-weight: 400; font-size: 1.2rem; } .thread textarea { font-size: 1.25rem; min-height: 116px; }
.desk .picture { width: 150px; margin: -20px 0 -10px auto; }
.next { border-left: 4px solid #0b5fd8; padding-left: 14px; margin-top: 6px; } .drawer { padding-block: 22px 40px; margin-top: 30px; margin-bottom: -32px; } .list li { background: #ffffff; padding: 16px 18px; margin-bottom: 10px; background: linear-gradient(225deg, #0000 15px, #ffffff 15.5px); position: relative; } .posts p { background: none; border-left: 3px solid var(--tint); border-radius: 0; }
@media (min-width: 800px) { .app h1 { font-size: 2.4rem; } .drawer { padding-inline: max(16px, calc(50vw - 340px)); } }`,
  },
  // The back of a dark hall: the question is up on the screen, and hands go up below.
  "live-questions": {
    alt: "An audience with hands raised",
    font: "concert", canvas: "#262b3d", panel: "#343b54", ink: "#ffffff", muted: "#c5cbe0", tint: "#47506f", accent: "#4fe0c0", on: "#0e2b27", link: "#7cf0d6", spark: "#4fe0c0",
    layout: "hall: scene picture / mic: next extra stats / seats: list words how",
    css: BAR + full(".hall") + `.app { --btn: 14px; } .hall { background: conic-gradient(from 150deg at 50% -60px, #0000 0 4deg, #ffffff1f 14deg 46deg, #0000 56deg); padding-block: 14px 26px; } .stage-q { width: 100%; max-width: 860px; background: #f7fbff; color: #161a29; border-radius: 0; min-height: 330px; padding: 24px 22px; box-shadow: 0 0 80px #ffffff55; clip-path: polygon(0 0, 100% 0, 96% 100%, 4% 100%); border-top: 10px solid #0d0f18; } .stage-q p { font: 400 2.5rem/1.08 var(--display); } .stage-q small { color: #a0123a; } .stage-q .up { padding: 0 14px 34px; } .stage-q .up i { background: #0b8a72; }
.hall { padding-bottom: 0; gap: 0; } .hall .picture { width: calc(100% + 32px); margin: -50px -16px 0; position: relative; }
.next { background: #262b3d; border-top: 2px solid var(--tint); } .stats { justify-content: space-between; }
.list li { background: #343b54; border-radius: 26px 26px 6px 6px; padding: 14px 18px; margin-bottom: 10px; --panel: #47506f; } .list .line { flex-direction: row-reverse; justify-content: flex-end; align-items: center; gap: 16px; } .list .line strong { flex: 1; } .list .line b { font: 400 1.9rem/1 var(--display); min-width: 88px; max-width: none; white-space: nowrap; } .app h1 { font-size: 2.3rem; }
@media (min-width: 800px) { .hall .picture { width: 900px; margin: -110px auto 0; } .stage-q { min-height: 470px; padding: 40px 60px; } .stage-q .up { padding-bottom: 84px; } .stage-q p { font-size: 4rem; } .app h1 { font-size: 3.4rem; } .next { border: 0; } }`,
  },
  // Two photos stuck together: grey above, colour below.
  "before-after": {
    alt: "A dry seedling, and the same plant in flower",
    font: "ultra", canvas: "#c9cbcc", panel: "#dcdedf", ink: "#1a1c1d", muted: "#42474a", tint: "#b3b7b9", accent: "#1a1c1d", on: "#ffffff", spark: "#ff5b2e",
    layout: "then: words / now: picture scene next extra / later: stats list how",
    css: full(".now") + ground(".now", "#ffce3a", "#1a1c1d", "#4d3b04", "#8a1f00", "--accent: #d13a0c; --on: #ffffff;") + `.app { --btn: 0; --r: 0; } .then { padding-block: 6px 26px; filter: grayscale(1); } .app h1 { font-size: 2.9rem; line-height: 1.04; color: #55595b; } .app main { gap: 0; }
.now { padding-block: 0 26px; } .now .scene { gap: 0; position: relative; } .now .picture { width: min(420px, 100%); margin: 14px auto 0; } .climb { width: 100%; max-width: 640px; } .ends { width: calc(100% + 32px); margin-inline: -16px; gap: 0; } .ends div { border-radius: 0; padding: 16px; background: #c9cbcc; color: #1a1c1d; font-size: 1rem; } .ends div:last-child { background: #d13a0c; color: #ffffff; } .ends b { font: 400 3rem/1.15 var(--display); }
.later { padding-top: 24px; } .stats { justify-content: space-between; } .list li { background: linear-gradient(90deg, #b3b7b9 0 12px, #ffce3a 12px 24px, #dcdedf 24px); padding: 14px 14px 14px 38px; margin-bottom: 10px; --panel: #ffffff; } .bar { background: #b3b7b9; height: 14px; } .bar i { background: #d13a0c; }
@media (min-width: 800px) { .then { grid-column: 1 / -1; padding-block: 30px 40px; } .app h1 { font-size: 6rem; } .now { grid-template-columns: 1.3fr 1fr; align-items: center; } .now .next { padding-left: 40px; } .ends { width: 100%; margin: 0; } .later { grid-column: 1 / -1; } }`,
  },
  // Index cards pinned to a blue felt board, each in its own handwriting.
  "mentor-match": {
    alt: "A teacher at a blackboard with two students",
    font: "kalam", canvas: "#3d4c96", panel: "#4d5dab", ink: "#ffffff", muted: "#dfe4ff", tint: "#6071c0", accent: "#ffd84d", on: "#1b2250", link: "#ffe58a", spark: "#ffd84d",
    layout: "pins: list / desk: picture scene next extra / note: words stats how",
    css: `.app { --btn: 5px; --r: 5px; background: radial-gradient(#ffffff0f 1px, #0000 1.6px) 0 0 / 5px 5px, #3d4c96; } .app h1, .app h2 { font-weight: 700; }
.pins .list { padding-top: 12px; } .pins .list ul { display: grid; gap: 26px; margin-top: 22px; } .pins .list li { background: linear-gradient(#0000 43px, #e5484d 43px 45px, #0000 45px), repeating-linear-gradient(#0000 0 27px, #bcd3f5 27px 28px) 0 45px, #fffef6; color: #1b2250; padding: 12px 16px 16px; position: relative; rotate: -1.3deg; box-shadow: 0 9px 14px -6px #0009; --muted: #3f4775; --link: #a3131a; --panel: #ffe58a; line-height: 28px; } .pins .list li:nth-child(even) { rotate: 1.5deg; margin-left: 22px; } .pins .list li:nth-child(3n) { margin-right: 26px; } .pins .list li::before { content: ""; position: absolute; left: calc(50% - 9px); top: -9px; width: 18px; height: 18px; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #ffb3b3, #d01224 50%); box-shadow: 2px 5px 4px #0006; } .pins .list li:nth-child(even)::before { background: radial-gradient(circle at 35% 30%, #fff2b3, #f0a800 50%); } .list .line strong { font: 700 1.3rem/28px var(--display); } .stars { color: #a3131a; }
.desk { margin-top: 14px; } .desk > .picture, .desk > .scene { grid-area: 1 / 1; width: min(420px, 100%); margin: 0 auto; justify-self: center; } .desk > .scene { align-self: stretch; padding: 0; position: relative; display: block; } .lesson { position: absolute; width: auto; inset: 11% 5% 56% 49%; display: grid; align-content: center; gap: 2px; text-align: left; color: #ffffff; font-family: var(--display); } .lesson > * { overflow: hidden; } .lesson b { font-size: min(1.18rem, 4.2vw); line-height: 1.12; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; } .lesson small { color: #ffe58a; font-size: min(.95rem, 3.6vw); line-height: 1.2; font-weight: 700; white-space: nowrap; text-overflow: ellipsis; }
.note { background: #ffd84d; color: #1b2250; padding: 22px 18px; rotate: 1deg; margin-top: 16px; --muted: #453d14; --link: #1b2250; --ink: #1b2250; } .app h1 { font-size: 2.3rem; } .stats { justify-content: space-between; }
@media (min-width: 800px) { .pins { grid-row: span 2; } .pins .list ul { grid-template-columns: 1fr 1fr; } .pins .list li { margin: 0 !important; } .app h1 { font-size: 3rem; } }`,
  },
  // A stage with the lights on: the podium fills the front of it.
  "demo-day": {
    alt: "A cheering crowd with confetti",
    font: "rowdies", canvas: "#27c9b8", panel: "#5cdccf", ink: "#06282c", muted: "#0d4247", tint: "#8ae9df", accent: "#4a1466", on: "#ffffff", link: "#4a1466", spark: "#ffe14d",
    layout: "stage: words scene picture / judges: next extra stats list how",
    css: full(".stage") + full(".judges") + ground(".judges", "#4a1466", "#ffffff", "#e8d3f3", "#ffe14d", "--accent: #ffe14d; --on: #4a1466;") + `body { background: #4a1466; } .app { --btn: 10px; } .app main { gap: 0; } .stage { background: conic-gradient(from 160deg at 50% -40px, #0000 0 2deg, #ffe14d 2deg 38deg, #0000 38deg); padding-block: 8px 0; gap: 20px; } .stage .words { text-align: center; } .stage .words p { margin-inline: auto; } .app h1 { font-size: 3.1rem; line-height: .98; font-weight: 700; }
.podium { width: 100%; max-width: 760px; gap: 0; font-size: 1rem; } .podium i { border-radius: 0; font: 700 5rem/1 var(--display); height: 150px; background: #7a2ba3; } .podium .p0 i { height: 230px; font-size: 7.4rem; background: #ff6f61; color: #06282c; } .podium .p2 i { height: 100px; background: #611f85; } .stage .picture { width: calc(100% + 32px); margin: -46px -16px 0; position: relative; }
.podium small { color: #06282c; }
.judges { padding-block: 24px 40px; margin-bottom: -32px; } .judges .stats { justify-content: space-between; } .stats dd { font: 700 1.4rem var(--display); color: var(--link); } .list li { border-top: 3px solid #7a2ba3; } .list .line strong { font: 400 1.15rem var(--display); }
@media (min-width: 800px) { .stage .picture { width: 860px; margin: -64px auto 0; } .app h1 { font-size: 5.6rem; } .podium { font-size: 1.3rem; } .judges > * { width: min(760px, 100%); justify-self: center; } }`,
  },
};

export const LAUNCH: Record<string, Look> = {
  // A launch pad at sunrise, as tall as the screen. The countdown is stencilled on the side.
  "launch-vows": {
    alt: "A rocket lifting off",
    font: "stencil", canvas: "#a9d8f5", panel: "#cbe8fa", ink: "#0f2338", muted: "#2c4660", tint: "#8fc7ea", accent: "#c8320a", on: "#ffffff", link: "#8f2003", spark: "#ff7a2f",
    layout: "sky: scene / tower: words stats / ground: next extra list how",
    css: full(".ground") + ground(".ground", "#43484f", "#ffffff", "#d6dbe1", "#ffb387", "--accent: #ff7a2f; --on: #1f0c02;") + `body { background: #43484f; } .app { --btn: 3px; background: linear-gradient(#6fb9e8, #a9d8f5 300px, #ffd9b8 620px, #a9d8f5 621px); } .app header { position: absolute; inset: 0 16px auto; }
.sky { margin-inline: calc(50% - 50vw); padding-top: 40px; position: relative; overflow: hidden; } .sky .scene { position: relative; z-index: 1; } .pad { width: 620px; max-width: none !important; margin-left: calc(50vw - 310px); } .pad > rect { fill: none; } .pad > circle { fill: none; } .pad > path { fill: #43484f; } .sky::after { content: ""; position: absolute; inset: auto 0 -20px; height: 110px; background: radial-gradient(circle at 12% 70%, #ffffff 0 52px, #0000 53px), radial-gradient(circle at 30% 80%, #ffffff 0 62px, #0000 63px), radial-gradient(circle at 72% 78%, #ffffff 0 64px, #0000 65px), radial-gradient(circle at 92% 70%, #ffffff 0 50px, #0000 51px); }
.tower { background: #ffffff; margin-inline: calc(50% - 50vw); padding: 8px 16px 22px; } .app h1 { font-size: 2.9rem; line-height: .98; } .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0; border: 3px solid; } .stats div { padding: 8px 10px; border-right: 3px solid; } .stats div:last-child { border: 0; } .stats dd { font: 400 1.3rem/1.1 var(--display); }
.ground { padding-block: 22px 40px; margin-bottom: -32px; border-top: 14px solid; border-image: repeating-linear-gradient(135deg, #ffd23f 0 16px, #16181b 16px 32px) 14; } .list li { border-left: 5px solid #ff7a2f; padding: 6px 0 6px 16px; margin-bottom: 16px; } .app main { gap: 0; }
@media (min-width: 800px) { .sky { margin: 0; } .pad { width: 100%; margin: 0; } .tower { margin: 90px 0 0; padding: 26px; } .app h1 { font-size: 4.4rem; } }`,
  },
};
