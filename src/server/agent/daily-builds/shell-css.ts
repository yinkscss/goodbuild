// Shared CSS for the v2 daily-game shell (D200). Each game adds its own world on top through art.css.
export const BASE_CSS = String.raw`
html, body { margin: 0; height: 100%; overscroll-behavior: none; }
.daily, .daily * { box-sizing: border-box; }
.daily {
  --color-primary: var(--signal);
  --color-primary-foreground: var(--ink);
  --color-foreground: var(--ink);
  --color-muted-foreground: var(--muted);
  --color-accent: var(--muted);
  --color-card: var(--paper);
  --color-muted: color-mix(in srgb, var(--paper) 90%, var(--ink));
  --color-border: color-mix(in srgb, var(--paper) 72%, var(--ink));
  --color-ring: var(--ink);
  --glass: color-mix(in srgb, var(--ink) 78%, transparent);
  --bar: 0px;
  position: fixed; inset: 0; overflow: hidden;
  color: var(--ink); background: var(--surface);
  font: 500 15px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
  -webkit-tap-highlight-color: transparent;
}
/* Room for the GoodBuild badge and the preview note, which are fixed to the bottom while they show. */
body:has(#gb-bar-off:not(:checked)) .daily, body:has([data-goodbuild-preview-note]) .daily { --bar: 58px; }
.daily button, .daily input { min-height: 44px; font: inherit; }
.daily button:not(:disabled) { cursor: pointer; }
.daily :focus-visible { outline: 3px solid var(--signal); outline-offset: 2px; }
.sr-only { position: absolute !important; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.backdrop { position: absolute; inset: 0; pointer-events: none; }

/* Stage: the game fills the screen. */
.stage { position: absolute; inset: 0; display: grid; place-items: center; outline: 0; }
.arcade .stage .screen { width: 100%; }
.arcade .stage canvas { border-radius: 0 !important; box-shadow: 0 0 0 1px rgba(0,0,0,.15), 0 30px 80px rgba(0,0,0,.45); }
.tabletop .stage { place-items: stretch; overflow-y: auto; padding: calc(max(10px, env(safe-area-inset-top)) + 60px) 12px calc(max(16px, env(safe-area-inset-bottom)) + var(--bar)); }
.tabletop .stage > * { width: 100%; max-width: 560px; margin-inline: auto; }

/* HUD overlaid on the game. */
.hud { position: absolute; top: 0; left: 0; right: 0; z-index: 9; display: flex; align-items: flex-start; gap: 8px; padding: max(10px, env(safe-area-inset-top)) 12px 0; pointer-events: none; }
.hud > * { pointer-events: auto; }
.hud-score { min-width: 86px; padding: 5px 14px 6px; border-radius: 16px; background: var(--glass); color: var(--paper); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); box-shadow: 0 6px 18px rgba(0,0,0,.25); }
.hud-score small { display: block; font: 800 .62rem/1 system-ui, sans-serif; letter-spacing: .14em; text-transform: uppercase; opacity: .85; }
.hud-score b { display: block; font: 900 1.55rem/1.05 var(--heading); font-variant-numeric: tabular-nums; }
.hud-chips { display: flex; gap: 6px; flex-wrap: wrap; align-self: center; min-width: 0; }
.chip { padding: 5px 10px; border-radius: 999px; background: var(--glass); color: var(--paper); font: 800 .78rem/1.2 system-ui, sans-serif; white-space: nowrap; backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }
.power { display: inline-flex; align-items: center; gap: 5px; padding: 4px 8px 4px 4px; font-variant-numeric: tabular-nums; }
.power svg { padding: 3px; border-radius: 50%; width: 22px; height: 22px; }
.hud-buttons { margin-left: auto; display: flex; gap: 8px; }
.hud-buttons button { display: grid; place-items: center; width: 46px; height: 46px; padding: 0; border: 0; border-radius: 50%; background: var(--glass); color: var(--paper); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); box-shadow: 0 6px 18px rgba(0,0,0,.25); }
.status { position: absolute; z-index: 5; left: 0; right: 0; top: calc(max(10px, env(safe-area-inset-top)) + 58px); margin: 0; text-align: center; pointer-events: none; }
.tabletop .status { display: none; }

/* Title screen. */
.title-screen { position: absolute; inset: 0; z-index: 4; display: flex; flex-direction: column; gap: 10px; padding: calc(max(10px, env(safe-area-inset-top)) + 58px) 16px calc(max(14px, env(safe-area-inset-bottom)) + var(--bar));
  background: linear-gradient(180deg, color-mix(in srgb, var(--surface) 10%, transparent) 0%, color-mix(in srgb, var(--surface) 35%, transparent) 38%, color-mix(in srgb, var(--surface) 92%, transparent) 70%); }
.title-art { position: relative; flex: 1 1 0; min-height: 90px; }
.title-art svg { position: absolute; inset: 0; margin: auto; width: 100%; height: 100%; max-width: 360px; max-height: 300px; filter: drop-shadow(0 18px 24px rgba(0,0,0,.35)); }
.title-copy { width: min(100%, 460px); margin-inline: auto; text-align: center; }
.kicker { margin: 0 0 4px; font: 800 .74rem/1.2 system-ui, sans-serif; letter-spacing: .16em; text-transform: uppercase; color: var(--paper); opacity: .92; }
.logo { margin: 0; font: 900 clamp(2.5rem, 12.5vw, 4.6rem)/.9 var(--heading); letter-spacing: -.02em; color: var(--paper); text-wrap: balance; overflow-wrap: anywhere; }
.tagline { margin: 8px auto 0; max-width: 32ch; color: var(--paper); font-weight: 650; font-size: .95rem; }
.subject { margin: 8px 0 0; display: inline-flex; gap: 6px; align-items: center; padding: 4px 12px; border-radius: 999px; background: var(--glass); color: var(--paper); font-size: .78rem; font-weight: 800; }
.subject span { opacity: .8; font-weight: 700; }
.title-menu { width: min(100%, 460px); margin-inline: auto; padding: 14px; border-radius: 22px; background: var(--paper); color: var(--ink); box-shadow: 0 20px 50px rgba(0,0,0,.35); }
.title-menu > div:first-child { display: none; }
.title-menu > p { margin: 0; font-size: .85rem; font-weight: 700; color: var(--muted); text-align: center; }
.title-menu [data-game-play] { min-height: 58px; border-radius: 16px; background: var(--signal); color: var(--ink); font: 900 1.35rem/1 var(--heading); letter-spacing: .02em; box-shadow: 0 5px 0 color-mix(in srgb, var(--signal) 55%, var(--ink)); transform: translateY(-2px); }
.title-menu [data-game-play]:active { transform: translateY(2px); box-shadow: 0 1px 0 color-mix(in srgb, var(--signal) 55%, var(--ink)); }
.title-menu button, .title-menu [role="region"] { border-radius: 14px; }
.title-menu [role="region"] { max-height: 150px; }
.title-menu .grid:not(:has(> button + button)) > button { grid-column: 1 / -1; }
.sheet-open { width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px; border: 2px solid var(--color-border); background: transparent; color: var(--ink); font-weight: 800; }
.levels { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin: 0; padding: 0; border: 0; }
.levels legend { grid-column: 1 / -1; padding: 0 0 4px; font: 800 .7rem/1 system-ui, sans-serif; letter-spacing: .14em; text-transform: uppercase; color: var(--muted); }
.levels label { position: relative; display: grid; place-items: center; min-height: 44px; border-radius: 12px; border: 2px solid var(--color-border); font-weight: 800; cursor: pointer; }
.levels label[data-on="true"] { background: var(--ink); color: var(--paper); border-color: var(--ink); }
.levels input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
.levels label:has(input:focus-visible) { outline: 3px solid var(--signal); outline-offset: 2px; }

/* Pause, game over and the leaderboard sheet. */
.scrim { position: absolute; inset: 0; z-index: 8; display: grid; place-items: center; padding: 16px; background: color-mix(in srgb, var(--surface) 55%, rgba(0,0,0,.45)); backdrop-filter: blur(5px); -webkit-backdrop-filter: blur(5px); }
.pause-panel { width: min(100%, 360px); padding: 20px; border-radius: 22px; background: var(--paper); color: var(--ink); text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,.4); }
.pause-panel h2 { margin: 0; font: 900 2.2rem/1 var(--heading); }
.pause-panel p { margin: 8px 0 14px; color: var(--muted); font-weight: 650; }
.pause-panel button { display: block; width: 100%; margin-top: 8px; border: 2px solid var(--color-border); border-radius: 14px; background: transparent; color: var(--ink); font-weight: 800; }
.pause-panel .primary, .board-action { background: var(--signal); color: var(--ink); border-color: transparent; font-weight: 900; }
.over [aria-label="Game over"] { inset: auto 12px calc(max(12px, env(safe-area-inset-bottom)) + var(--bar)) 12px; max-height: calc(100% - 80px - var(--bar)); max-width: 460px; margin-inline: auto; background: var(--paper); border-radius: 24px; box-shadow: 0 24px 60px rgba(0,0,0,.45); }
.over [aria-label="Game over"] > div:first-child > div > p:first-child { font: 900 1rem/1 var(--heading); color: var(--ink); letter-spacing: .04em; text-transform: uppercase; }
.over [aria-label="Game over"] > div:first-child > div > p:nth-child(2) { font: 900 3.4rem/1 var(--heading); }
.over [aria-label="Game over"] > div:first-child > p { font-weight: 800; color: var(--muted); }
.result-note { margin: 0 0 8px; font-size: .86rem; font-weight: 750; }
.daily .rankings { margin-top: 10px; padding: 12px; border-radius: 16px; background: var(--color-muted); border: 0; }
.rankings h2 { margin: 0 0 6px; font: 900 1rem/1.1 var(--heading); }
.sheet { position: absolute; left: 0; right: 0; bottom: 0; max-height: 80%; overflow-y: auto; padding: 18px 16px calc(max(18px, env(safe-area-inset-bottom)) + var(--bar)); border-radius: 26px 26px 0 0; background: var(--paper); color: var(--ink); box-shadow: 0 -20px 50px rgba(0,0,0,.35); }
.sheet .rankings { margin-top: 0; }
.sheet-close { position: absolute; right: 12px; top: 10px; width: 44px; display: grid; place-items: center; border: 0; border-radius: 50%; background: var(--color-muted); color: var(--ink); }
.confetti { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.confetti i { position: absolute; top: -20px; width: 10px; height: 16px; border-radius: 2px; background: var(--signal); }
.confetti i:nth-child(3n) { background: var(--paper); }
.confetti i:nth-child(4n) { background: color-mix(in srgb, var(--signal) 50%, #ff5d8f); }

/* Board games: shared controls inside the game's own area. */
.board-shell { display: grid; gap: 10px; align-content: center; min-height: 100%; }
.board-shell h2, .board-shell p { margin: 0; }
.board-action { min-height: 52px; border-radius: 14px; font-size: 1.05rem; box-shadow: 0 4px 0 color-mix(in srgb, var(--signal) 55%, var(--ink)); }
.board-action:active { transform: translateY(2px); box-shadow: 0 1px 0 color-mix(in srgb, var(--signal) 55%, var(--ink)); }
.board-shell button:disabled { cursor: default; }

@media (prefers-reduced-motion: no-preference) {
  .bump { animation: bump .32s cubic-bezier(.3,1.6,.5,1); }
  .title-art svg { animation: float 4.5s ease-in-out infinite; }
  .title-menu [data-game-play] { animation: breathe 2.2s ease-in-out infinite; }
  .confetti i { animation: fall 2.4s cubic-bezier(.2,.6,.4,1) forwards; }
  .scrim { animation: fade .2s ease-out; }
  .sheet { animation: rise .28s cubic-bezier(.2,.9,.3,1); }
  .pause-panel, .over [aria-label="Game over"] { animation: pop .3s cubic-bezier(.3,1.5,.5,1); }
  .logo { animation: drop .6s cubic-bezier(.3,1.4,.5,1) both; }
}
@keyframes bump { 0% { transform: scale(1.35); } 100% { transform: scale(1); } }
@keyframes float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-8px); } }
@keyframes breathe { 0%, 100% { filter: brightness(1); } 50% { filter: brightness(1.08); } }
@keyframes fall { 0% { top: -20px; opacity: 1; } 100% { top: 105%; opacity: .7; transform: rotate(540deg); } }
@keyframes fade { from { opacity: 0; } }
@keyframes rise { from { transform: translateY(100%); } }
@keyframes pop { from { transform: scale(.85); opacity: 0; } }
@keyframes drop { from { transform: translateY(-24px) scale(.9); opacity: 0; } }

@media (max-height: 700px) {
  .title-art { display: none; }
  .logo { font-size: clamp(2rem, 10vw, 3rem); }
}
/* On a short phone the picture makes room while How to play or Power-ups is open. */
@media (max-width: 899px) and (max-height: 780px) {
  .title-screen:has([role="region"]) .title-art { display: none; }
  .title-screen:has([role="region"]) { justify-content: flex-end; }
}
@media (min-width: 900px) {
  .title-screen { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); grid-template-rows: 1fr auto 1fr; column-gap: 40px; padding: 80px 6vw 40px;
    background: linear-gradient(90deg, color-mix(in srgb, var(--surface) 88%, transparent), color-mix(in srgb, var(--surface) 55%, transparent)); }
  .title-art { grid-area: 1 / 1 / 3 / 2; align-self: end; }
  .title-art { align-self: stretch; }
  .title-art svg { max-height: 380px; max-width: 460px; }
  .title-copy { grid-area: 3 / 1 / 4 / 2; align-self: start; }
  .title-menu { grid-area: 1 / 2 / 4 / 3; align-self: center; }
  .logo { font-size: clamp(3rem, 5.6vw, 5.4rem); }
}
`;
