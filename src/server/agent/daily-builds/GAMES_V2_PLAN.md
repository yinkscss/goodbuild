# Daily games v2: plan (D200)

The owner asked for the 14 daily games to look and play 10x better. Screenshot review of v1 (Dec 2026):
every game used the same stacked page (title card, boxed canvas, leaderboard card), the play area was
about half the phone, art was flat rectangles on one tile pattern, and feedback was a black text label.

## Must not break (the checks enforce these)

- Kit components stay: `GameMenu` (`[data-game-menu]` with Play and How to play, region "How to play"
  containing `how[0]`), `GameOver` ("New best!"), `PostScore` (`#board-name`, "Post score",
  "You're on the board!"), `Leaderboard` (an `li` with the posted name must be visible after posting, so
  the board is shown inside the game-over panel). No `src/game/*` kit file is overridden.
- Labels: Play, How to play, Pause, Mute sound / Unmute sound, Resume, heading "Paused" (After the Bell:
  "Break time" and a Power-ups tile), End session (chess: Resign).
- Game check clock: score rises within 2 s, first hazard within 3.5 s, every declared kind within 15 s,
  probe speed rises; board games score within ~40 random moves; nothing that is not a move sits inside
  `[data-game-area]` (the bot presses any button there).
- `gameplay-fixture.ts` labels (Column N, Turn card N, Campus maze/Open paths, brief record/Check/Correct!,
  quiz answers in the first three, chess square labels, `Good call`) stay or the fixture changes with them.
- `styles.css` keeps `--paper/--ink/--muted/--signal: #rrggbb;` with 4.5:1 pairs (contrast test).
- Difficulty pickers default to Medium and never gate Play.

## Shared shell v2 (`game-runtime.ts`)

- Full-viewport stage. The canvas or board fills the phone edge to edge (arcade canvases are 360×740
  portrait, scaled to `min(100vw, 100svh × aspect)`); a per-game backdrop fills any letterbox.
- HUD overlaid on top: score pill with a bump animation on change, best, Pause and Mute. No stacked cards.
- Title screen as a designed moment: a per-game SVG title illustration (`src/play/title.tsx`, uses the
  accent so the accent slot shows), a logo-treated title, tagline, a big Play, How to play, Leaderboard
  (opens a sheet), and Easy/Medium/Hard for the two versus games.
- Game over: score, "New best!" with confetti, Play again, post score and the top of the board in one panel.
- `src/play/fx.ts`: canvas juice (particles with gravity and shapes, rings, floating score text, screen
  shake, flash), WebAudio sound effects and a per-game music loop (sequenced bass, lead, drums), mute aware;
  haptics via `navigator.vibrate`; `prefers-reduced-motion` turns shake, flash and most particles off.

## Per game

| Day | Game | Art direction | Signature moment | Feel |
| --- | --- | --- | --- | --- |
| 2 | Tray Catch | Warm canteen at night: painted wall tiles, hanging bulbs with glow, enamel tray | Puff-puff bouncing into a stacking pile on the tray, combo meter flames up | Drag tray, wobble physics, pepper sizzle shake |
| 4 | After the Bell | Chalkboard classroom: chalk-line desk, paper stacks, chalk dust | Paper rows tearing into confetti, chalk-dust bursts | Drag ruler, ball trail, power-ups |
| 6 | Grotto Glide | Bioluminescent cave, parallax rock layers, glowing crystals | Drone headlight cone sweeping the tunnel; near-miss sparks | Hold to climb, gem combo |
| 8 | Four by the Veranda | Night veranda, lanterns, carved wooden board, glossy counters | Counters drop with bounce, winning four glows and pulses | Easy/Medium/Hard (Hard: alpha-beta, iterative deepening to depth 8+) |
| 10 | Match the Stamp | Library desk, rubber-stamped index cards with ink texture | 3D card flip, stamp "thunk" on match, combo streak | Timer bar, combos |
| 12 | Shuttle Weave | Top-down neon-dusk road, rain sheen, headlights | Speed lines and near-miss bonus | Tap sides, lane snap easing |
| 14 | Grow the Garden Snake | Paper cut-out garden with layered leaves | Snake with eyes and patterned body, berries pop seeds | Swipe/tap steering, golden berry |
| 16 | Rooftop Hop | Sunset Lagos skyline silhouettes, rooftops with tanks | Rising flood shimmer, parcel sparkle | Drag/hold sides, squash and stretch |
| 18 | Crate Stack | Market stall in isometric-ish crates, sky gradient | Perfect drop flash and streak, offcut falls and spins | Tap to drop, perfect chain |
| 20 | Call the Card | Green baize table, lamplight, real card faces | Card flip reveal with slide-in, streak multiplier | Higher/Lower, fair 52-card deck (no replacement) |
| 22 | Find the Gate | Campus map at dusk, lamplit paths, fog of war | Torch radius reveals the maze; gate light beam | Swipe or arrows, step timer |
| 24 | Unscramble the Notes | Lined notebook paper, highlighter, sticky notes | Tiles fly to slots, solved word stamps "CORRECT" | Type or tap, per-letter score |
| 26 | Beat the Pop Quiz | Campus radio studio, ON AIR sign, VU meters | Countdown ring per question, answer lights | Every fact re-verified against its source |
| 28 | Checkmate at the Quad | Carved wood board under the quad lamp, drawn pieces in SVG | Piece slides, check glow, mate banner | Easy/Medium/Hard, full rules, perft-tested, iterative deepening with a time budget |

## Computer modes

- Four by the Veranda: negamax with alpha-beta, centre-first ordering, window heuristic. Easy = depth 2
  with 40% random slips, Medium = depth 5, Hard = iterative deepening to at least depth 8 within ~400 ms.
- Checkmate at the Quad: keep the perft-verified move generator; add piece-square tables, quiescence on
  captures, MVV-LVA plus killer ordering, iterative deepening with a wall-clock budget inside the
  yielding generator. Easy = depth 1 with noise, Medium = up to depth 3 / 500 ms, Hard = up to depth 5 / 1 s.
  Draws: threefold repetition and the 50-move rule are applied automatically (players vs a computer
  never need to claim), plus stalemate and insufficient material.
