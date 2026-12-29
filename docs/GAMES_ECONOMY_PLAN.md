# Games people come back to, with a G$ store (28 Dec 2026)

**Status: level 2 approved by the owner on 28 Dec 2026 (D274). Step 1 is built (PR 315). Step 2, the contract, is written and tested on a local chain, not deployed. The rest is not started. On 29 Dec 2026 the owner chose that every play is recorded, not only saved runs (D275).** Asked for by the owner: the 28-day games have no meaningful G$ use, no stores, no power-ups, and aren't endless. Plain-English page for the owner: see the link in the session that wrote this.

## 1. What is true today (checked 28 Dec 2026)

**The 14 arcade and board games (products 2, 4 ... 28).** Read from `src/server/agent/daily-builds/`.

| Game | Ends when | Stops getting harder | Real power-ups | G$ |
|---|---|---|---|---|
| Tray Catch | 40 seconds are up, or 3 peppers | about 35 s | none (golden puff is points) | none |
| After the Bell | 3 balls missed | speed tops out within about 77 s; 3 layouts repeat | 2 (wide ruler, second ball) | none |
| Grotto Glide | 3 hits | about 33 s | none (crystal is points) | none |
| Four by the Veranda | 3 boards | fixed by level picked | none | none |
| Match the Stamp | 3 sets | 3 steps | none | none |
| Shuttle Weave | 3 crashes | about 40 s | none (ticket is points) | none |
| Garden Snake | you crash | 22 berries (speed); hedges keep coming | none (golden berry is points) | none |
| Rooftop Hop | the flood catches you | by about 41 s | none (spring roofs are part of the level) | none |
| Crate Stack | you miss | about 25 crates | none (perfect chains widen the crate) | none |
| Call the Card | 12 cards, or 3 misses | card 8 | none | none |
| Find the Gate | 3 mazes | 3 steps | none | none |
| Unscramble the Notes | 6 words, drawn from a bank of 12 | word 6 | none | none |
| Beat the Pop Quiz | 9 questions, the same 9 | fixed | none | none |
| Checkmate at the Quad | 1 game | fixed by level picked | none | none |

So: **no G$ in any of the 14: true. No stores: true. No power-ups: true for 13 of 14. Not endless: true for 8; the other 6 run until you lose, but show little new after the first minute or so.** `game-runtime.ts` already has a `powerUps` field that only one game fills in.

**The 7 G$ Play apps (products 43 to 49, D265) are different.** Lights Off, Five To Go, Four Up, Noughts Cup and Quick Fire use pots, stakes or prizes. Danfo Dash sells 3 shields for 15 G$. Three Lanes has no G$.

**On Celo (read-only, `eth_getLogs`):**
- `GoodBuildDaily`, last 25.5 days: 2,188 completed days by 346 wallets. **828 had no contract, all on even days: those are these 14 games.** Last 7 days: 318 of 1,048 builds.
- **No G$ was paid into any of the 1,360 challenge apps that have their own contract in the last 7 days** (G$ `Transfer` logs to each app's address). Apps made in the workspace, and payments that go straight to a person, aren't in that count.
- `GoodBuildTap`, last 7.3 days: 3 taps, by 3 people. Only apps built since D257 use it, and the games never do.
- G$ on Celo supports `permit` (EIP-2612): `DOMAIN_SEPARATOR` and `nonces` answer, and a bad signature is refused with "ERC20Permit: invalid signature". This answers the "UNVERIFIED" line in QUESTS_PLAN.md. A real permit payment is still untested.
- Network fee 202.5 gwei. CELO about N69.8, G$ about N0.1535 (CoinGecko).

**Two things that would make a store fail if ignored:**
1. **People can't pay.** A published game connects MetaMask, Valora, MiniPay and similar. Someone who joined GoodBuild by email has their verified wallet and G$ on goodbuildit.xyz, and can't use it in the game. The "Continue with GoodBuild" pay screen in QUESTS_PLAN.md was never built.
2. **Nobody is there to pay.** Each game is a link its builder has to share.

## 2. Outcome and levels

**Outcome:** a person opens another builder's game, plays again tomorrow, and spends some G$ there, from the verified wallet they already have.

- **L1. Games worth replaying.** Endless play and power-ups earned by playing. No money.
- **L2. L1 + the GoodBuild Arcade + a store in every game. Recommended.** One place to find and play everyone's games, already signed in, with G$ going to the builder.
- **L3. L2 + weekly cups with G$ prizes,** on scores our server has checked by replaying the run. Starts with Snake.

**Targets (ours to hit, not forecasts), 4 weeks after the store opens:** 100 verified people with plays recorded in a week, 50 purchases in a week, 30% of players back within 7 days. Today: about 0.

## 3. Endless and power-ups (L1)

**Rule: every game goes on until you lose, and something new arrives about every 45 seconds.** Losing must stay possible (the game checks need rounds to end).

Shared parts, in `game-runtime.ts` and `shell-chrome.ts`, so all 14 get them once:
- `chapters`: each names its place, its new hazard and its pace. The shell shows the name for a second. After the last, they repeat harder.
- `powers`: up to 3 a game, picked up during play or carried in from the menu. A small tray shows what is active and for how long.
- `run.boosted`: true when a bought item was used.
- Reuse `src/game/extras.ts` (D95): three daily missions, the same daily course for everyone, best-run ghost.

| Game | How it becomes endless | Power-ups |
|---|---|---|
| Tray Catch | no clock; shifts change: lunch, rain, power cut | Big tray, Slow oil, Pepper guard |
| After the Bell | generated layouts, moving papers, an exam boss every 5 sheets | Extra time, Carbon copy (both exist), Red pen that burns through |
| Grotto Glide | caves change: water, crystals, falling rock | Shield, Magnet, Slow time |
| Four by the Veranda | a ladder: each rival is stronger; 3 losses end it | Undo, Hint, Block a column |
| Match the Stamp | sets grow to 10 pairs, then trick cards: shuffle, blank, double | Peek, Extra tries, Freeze |
| Shuttle Weave | roads change: bridge, market, night rain, police stop | Shield, Fare magnet, Turbo |
| Garden Snake | seasons change the plot; moving bugs; hedges can be cut | Shears (clear hedges), Ghost body, Double fruit |
| Rooftop Hop | districts: hostel, market, towers, clouds | Rocket boots, Umbrella (slow fall), Flood stop |
| Crate Stack | wind, swinging hoist, odd-shaped crates | Wide crate, Glue, Steady hoist |
| Call the Card | reshuffles and carries on; 3 chips, one back every 10 right calls | Peek, Skip, Double points |
| Find the Gate | mazes made without end; size stops at 15, then keys, moving walls | Lantern, Extra steps, Compass |
| Unscramble the Notes | 3 lives, longer words, less time | First letter, Swap word, More time |
| Beat the Pop Quiz | 3 lives, questions never run out | 50:50, More time, Skip |
| Checkmate at the Quad | a ladder of rivals; 3 losses end it | Undo, Hint, Extra time |

- **Content to write:** at least 300 words with clues and 200 quiz questions, each quiz fact with a source and a second check (D200's rule). Sums and pattern questions made by code fill in between.
- **Snake:** hedges are added every 6 berries and never removed. Cap them.
- **Fair difficulty:** speed still has a ceiling a person can handle. New hazards make it harder, not only speed.

## 4. The store (L2)

**In every game, the same four things.** Prices are fixed by GoodBuild, so builders set nothing up.

| Item | Price | About | What it does |
|---|---|---|---|
| Second chance | 100 G$ | N15 | carry on once from where you lost |
| Power pack | 150 G$ | N23 | 5 power-ups for this game |
| New look | 300 G$ | N46 | a skin, yours for good in this game |
| Week pass | 500 G$ | N77 | a free power pack each day for 7 days, and a gold name on the board |

- Nothing under 100 G$: one purchase costs about N2 in network fees, nearly the whole price of Danfo Dash's 15 G$ shields.
- For scale: a daily reward share on 23 Dec was 934 G$.
- Power-ups are still found during play. The store sells more of them, never the only way to get them.
- Bought before a run, or on the game-over screen. **Never a wallet pop-up while playing.**
- No mystery boxes and nothing decided by chance.
- Runs that used a bought item go on the board with a "Boosted" mark, in their own tab.
- **Spending earns no reward from us,** because a builder could buy from themselves.

### One contract: `GoodBuildArcade`
A new, small platform contract, registered with S5.

- `buy(owner, gameId, itemId, quantity, maxPrice, permit...)`: moves G$ from the player **straight to the builder's wallet**. The contract holds no G$. A `permit` makes it one signature and one transaction; approve then buy stays as the fallback for wallets that can't sign one (MiniPay forbids sign-in signatures; whether it allows this one is UNVERIFIED).
- `play(builder, game, playsBefore, runs, score, boostedScore, used[])` (D275): sent by the player's own wallet at the end of every play. It counts the play, keeps the best score (normal and boosted bests apart), and takes away the items used.
- **A play is never counted twice:** the game says how many plays the contract already has, so the same send repeated is refused. The app must first check whether the earlier one landed: re-reading the count and sending again would count it twice. **A failed send isn't lost either:** `runs` is normally 1, and carries up to 50 earlier plays that couldn't be sent (no signal, a refused pop-up, no CELO). Clearing the browser before they are sent does lose them.
- A play means a finished one. Leaving halfway isn't recorded.
- Scores and play counts are what the player's browser says. Never pay anyone for them.
- **Week pass:** `buy` stores the end date. The contract works out one pack for each day of the pass from that date, less what plays have used, so there is no daily transaction.
- **Which board people see:** the Arcade and the game show the scores on Celo. Scores in app data today stay visible as "Earlier scores" and are not copied, because nobody signed them on Celo.
- A shop is just `(builder's wallet, game)`. No set-up, no "put on sale" step, no extra transaction on the build day.
- Items and prices are added by the owner's admin wallet. A price never changes under someone: `maxPrice` refuses it.
- Pause stops new purchases only. No upgrade, no withdraw, because there is nothing in it.

**Why not a store contract per game?** It would add gas to every game day, need new masters, and give the 828 finished games one more transaction each. The shared contract holds no money, which removes the usual reason to avoid sharing one. **Why not the `game-shop` kit (D95)?** Its owner is `msg.sender`, which would be `GoodBuildDaily`, so the takings would be stuck. It also sells through `transferAndCall`, which sends the transaction to the G$ token, so it wouldn't count for us (the D191 lesson).

### The GoodBuild Arcade (`/arcade`)
- A page of everyone's games: Popular this week, New, Friends' games. Tap one and it opens full screen inside goodbuildit.xyz.
- The game asks the page around it to pay or record a play. **Our page shows the sheet and signs with the person's GoodBuild wallet.** The game never touches the wallet. This does the job of the missing pay screen, for games first.
- Published apps currently refuse to be shown inside any page (`frame-ancestors 'none'`, `src/server/publish/service.ts:261`). Games would allow goodbuildit.xyz only.
- Safety: check the message's origin against the published game's address, accept only `buy` and `play`, build the transaction on our side from the item number, and show the builder's name, item and price in our own sheet.
- **Who may buy:** 18+ and no US persons (CLAUDE.md rule 7). The Arcade uses GoodBuild's existing sign-up checks before the first purchase. A store opened from the game's own link needs the same check first.
- The game's own link still works. There, the store uses the wallets it supports today, or offers "Play in the Arcade".

### What each tap touches (D256's rule)

| Tap | Contract | Counts for S5 |
|---|---|---|
| Build a game day | `GoodBuildDaily` | yes, registered |
| Finish a play | `GoodBuildArcade` | UNVERIFIED until registered |
| Buy anything | `GoodBuildArcade` | UNVERIFIED until registered |
| Taps during play | none | no: a fee each time |

**Who gets asked:** an email wallet should send without a pop-up (UNVERIFIED: `AUTH.md` and `FLOWSTATE.md` disagree, so check with a real one before step 3). MetaMask, Valora and similar wallets normally ask every time; if the person says no, that play goes with the next one. Someone with no wallet connected can play, but nothing is recorded.

### Who pays the fees
Measured on a local chain (29 Dec 2026), at 202.5 gwei and CELO at N69.8: a play is 33k gas (0.0066 CELO, about N0.46), the first play of a game 50k, a purchase 139k (0.028 CELO, about N2) with a stand-in token; the real G$ may cost more. **10 plays a person a day is a guess**, and so is 1 purchase for every 5 people.

| Players a day | Plays + purchases | CELO a day | About |
|---|---|---|---|
| 100 | 1,000 + 20 | 7.2 | N500 |
| 346 (everyone so far) | 3,460 + 69 | 24.8 | N1,730 |
| 1,000 | 10,000 + 200 | 71.7 | N5,000 |

- Not included: the transfer that tops up the person's wallet, about 0.004 CELO each time (21k gas).
- This comes from the **gas wallet**, which also pays for deploys, check-ins, votes and cash-outs, and which HANDOFF.md puts at about 40 CELO a day. **Nothing comes from the rewards wallet.**
- **At most 10 CELO a day on play fees, everyone together (owner, 29 Dec 2026).** That is about 1,500 plays sent one by one, or about 4 each for 346 players. Past it, plays wait on the phone and go together in the next covered one (up to 50 in one transaction), so they are still recorded, only later. Wallet top-up transfers count towards the 10 CELO. Each verified person also needs a limit, or a script could drain it: to be set in step 3. Streak deploys go first when the wallet is low.

## 5. Weekly cups (L3)
- A browser's score can be faked, so **no prize until the score is checked** (D63's flag).
- How: the server gives a run its seed; the game records the inputs; the server plays them back through the same engine and signs the score only if it matches. Needs a fixed time step. Snake moves square by square, so it goes first.
- A replay catches made-up scores, not a bot that plays well. So: verified people only, one entry each, small prizes, a look at the top 3 before paying.
- Free to enter. Prizes from sponsors, never from entry fees or store sales. No bought items in a cup. Never on Call the Card, which is luck.
- UNVERIFIED: no lawyer has looked at prizes for Nigeria.

## 6. The 828 games already built
- A card on the builder's page: "Your game has an upgrade." One tap swaps in the new game, keeping its name, theme, colour, link, `GAME_ID` and scores.
- Only when the saved files match what we shipped, apart from the slots. A game someone has changed is left alone, and says why.
- Never automatic, and never on a day that is signed but not yet counted: a new version changes that day's address (`repair.ts`).

## 7. Order of work, one PR each

| Step | What | Done when |
|---|---|---|
| 1 | Shared chapters, powers and board tabs; Snake, Shuttle Weave, Tray Catch. Ask the S5 organisers now if they will register the new contract | a bot plays 10 minutes and still meets something new; all current game checks pass |
| 2 | `GoodBuildArcade`: contract, attack tests, one real G$ purchase on Celo | exact match on Sourcify, the builder's wallet received the G$ |
| 3 | `/arcade` and the pay sheet, with those 3 games | an email-wallet person plays and buys on a 360 px phone, with no pop-up for the play |
| 4 | Look at the numbers for two weeks | people play and buy; if not, fix that before going on |
| 5 | The other 11 games, words and questions, with their stores | same as step 1, and each fact has a source |
| 6 | The upgrade card for old games | 10 old games upgraded with names and scores kept, then everyone |
| 7 | Decide on L3 | 100 verified people with plays recorded in a week |

Three games go all the way to a real purchase first, because the riskiest belief is that anyone will play and pay. Step 1 touches no money and can ship on its own. S5's end date is UNVERIFIED (ROADMAP plans 12 weeks), so registration is asked for at the start.

**Tests:** the "Must not break" list in `GAMES_V2_PLAN.md`; the 14 games' play, contrast and screen checks at 360, 390 and 1280 px; steady frame rate on the slow-phone run with power-ups on. For the contract: wrong price, someone else's permit, a replayed permit, using items you don't have, buying while paused, posing as another player. For the page: a message from another site, and a game asking for more than the item costs.

**Before mainnet:** the deploy and Sourcify steps need the owner's yes at the time.

## 8. Risks
- **The players are mostly the builders.** Their G$ moves between them, and no new money comes in until outside players do. The Arcade's share links are how we find out.
- **The store may still sell little.** Step 4 exists so we find out after 3 games, not 14.
- **One shared contract:** a bug would reach every game's store. It holds no money, can be paused, and only ever moves the price shown.
- **More to load:** keep each game's added code under 25 KB.

## 9. Owner's decisions
1. How far to go: L1, **L2 (recommended)** or L3.
2. Who gets the sales: **all of it to the builder (recommended)**, or 90% with 10% to sponsor weekly cups.
3. Old games: **offer the upgrade (recommended)**, or new builds only.
