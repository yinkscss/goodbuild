# Handoff: Stage 1 build status

Written 4 Nov 2026 at the end of the first build session (claude.ai), for whoever continues in Claude Code. Read CLAUDE.md and docs/BUILD_PROMPT_STAGE1.md first; this file only covers where things stand.


## G$-funded Claude routes (2 Jan 2027)
- Owner wants both DeepSeek and Claude, not an architecture that is constrained by the original D281 rollout. Existing strong text work can route through a pinned Sonnet seller before direct Claude; the separate Opus second-reader route remains optional. No change to user credit prices, sponsored tiers, keys or wallet operations.
- Each Claude route requires an explicit enable, its own distinct capped gateway key and a verified peer pin. Default off; no production setting changed. See `docs/DEPLOY.md` for eligibility checks, live catalog observations, budget and activation/rollback.
- Some Sonnet sellers meet the current trust, health and price criteria; their rights to offer Claude and their data-handling terms are not established. The prior Opus review seller exceeds its previous caps; Banter is a candidate, but model quality and upstream authorization are unverified. Do not bypass the gates.
- Verification uses only synthetic test inputs; actual eligible seller multi-turn tool and contract tests are still required before activation.

## Rank 11–20 hackathon prize claims (1 Jan 2027, D287, branch `claude/hackathon-claims-20270101`)
- Migration 0067 and `src/server/hackathon/prize-claims.ts`: exact final snapshot pinned and independently matched against production, immutable awards and idempotent requests, confirmed receipt reconciliation. No live awards created yet.
- Owner-only page: `/hackathon/admin/prize-claims`. Opens requests manually, exports the ten awards, verifies a manually provided receipt. Claim card on `/home/hackathon` and its tabs, visible only to the winning account after opening.
- Separate owner-only `/hackathon/admin/prize-batches` top-ten preparation: exact batch amounts, full rank 3 hold, live read-only daily reserve forecast, no signing or transfers. Existing daily wallet infrastructure lacks a shared cross-ledger nonce/reserve outbox; do not enable any send path until that migration is independently tested.
- **Off by default.** Only open when owner is ready; no automatic sender, no payment operation. Configure `HACKATHON_PRIZE_PAYOUT_SENDER` with the explicitly approved public Celo address when reconciling.
- **Not verified:** live claim requests, real receipts, production deployment, or funding. Local tests use synthetic accounts and fake Celo receipts. No production funds were moved.

## Easier live app browsing (31 Dec 2026, D286, branch `claude/open-start-app-browser-20261231`)
- `src/server/publish/directory.ts` classifies by the known template, searches and sorts all active public rows, returns only 18 cards. `published-apps.tsx` shares the view across Open stats and /apps, and makes the six-card landing section compact.
- `/stats.json` stays complete; unpublished and disabled apps remain excluded. Unknown template IDs stay in Other apps. No private project ID or template identifier is sent into the cards.
- Checked with the published-app directory, publication visibility and public stats unit tests. A local browser proof uses 2,796 synthetic, isolated PGlite fixture apps.
- **Not verified:** deployed site, until CI passes and the owner approves the merge.

## Owner messages say how much to top up (31 Dec 2026, D285, branch `claude/owner-topup-alerts`)
- `src/server/alerts/gas-topup.ts` (gas estimate and message), `fundingMessage`, `potGap` and `alertIfShort` in `daily-build/bank.ts`, the morning gas check in `held-sweep.ts`, the community group guard in `support/ticket.ts`. No migration, no new setting.
- Checked read-only with live numbers on 31 Dec 2026, nothing sent. Telegram confirmed that the owner chat is private and that the bot can reach it.
- **Not verified:** the new messages arriving in the real Telegram chat.

## A second reader for contracts that hold money (30 Dec 2026, D284, branch `claude/opus-contract-review`)
- `src/server/agent/contract-review.ts` (question, answer, client, saved result), the step after the contract-test step in `runner.ts`, the warning in `deploy/service.ts`. The answer is saved in the build's call list, so a restarted build doesn't ask twice.
- **Off until the distinct key, explicit enable and validated peer pin are configured** (docs/DEPLOY.md, AI credits).
- **Found on the way, not fixed:** `GoodStaking` loses the rewards that stream while nobody is staking. They stay in the contract for good. People's stakes are safe.

## The chess time test no longer depends on the machine (30 Dec 2026, D283, branch `claude/chess-test-steady`)
- `game-rules.test.ts` only: "Medium and Hard answer within their time budgets" runs on a pretend clock. `chess.ts` is unchanged.
- **Same weakness, not changed:** "Hard searches at least depth 8 inside its time budget" (four-in-a-row, same file) still times the real search. It reached exactly 8 in the run that failed.
- **Not verified:** nothing measures how long one position takes on a real phone.

## AI credits bought with G$ (29 Dec 2026, D281, branch `claude/gd-ai-credits`)
- `src/server/agent/ai-credits.ts` (credits first, then DeepSeek), `src/server/ai-credits/topup.ts` (balance, limits, telling GoodDollar), `/api/ai-credits`, `/hackathon/admin/ai-credits`, pause rules in `provider-status.ts`, the skipped look in `runner.ts`. Server: service `ai-credits` in `deploy/docker-compose.yml`, `deploy/setup-ai-credits.sh`, steps in `docs/DEPLOY.md`. No migration. Preview: `/dev/preview?daily=ai-credits|ai-credits-full`.
- Checked read-only on 29 Dec 2026: GoodDollar's vault accepts a simulated payment of 100,000 G$ naming a buyer and refuses one that names none, and GoodDollar funds the same AntSeed contract the gateway spends from.
- **Switched on in production on 30 Dec 2026** (owner's yes). GoodBuild's own client, run inside the live worker, got a tool call from a free seller in 1.9 seconds, and usage kept DeepSeek's name, so billing is unchanged. A simulated payment of 45,600 G$ (about 5 dollars) to the real credits wallet was accepted. No credits bought yet.
- Checked live the same day with the gateway in a throwaway container, under the same restrictions as in `docker-compose.yml`: it starts in about 80 seconds and uses about 390 MB, the script's limits and key commands work, and GoodBuild's own client got a correct tool call and a follow-up answer in about 1.5 seconds each, from a free seller, with no credits.
- **Not verified:** a whole build through a seller, a paid seller, a real G$ payment, and the wallet backup.

## Generated contracts are tested harder (29 Dec 2026, D280, branch `claude/contract-testing`)
- `scripts/evm-test.mjs` (repeated runs, clock, untested functions), `scripts/solidity/goodbuild/Test.sol` (`warp`, `bound`), `src/server/agent/test-strength.ts` (deliberate mistakes), the one pass in `runner.ts` (steps `strength` and `strength:fix`), `exploit-gate.ts` and error `tests_failed` at a mainnet deploy, guide `contract-tests`. Off switch: `CONTRACT_TEST_STRENGTH=off`. No migration.
- Tests: `test-strength.test.ts`, `test-strength-turn.test.ts`, `own-tests-gate.test.ts`.
- **Not verified:** the new test guide and the extra pass with the live model, what the pass adds to a real build's time and cost, and the new message in a real browser session.

## `pnpm walk` uses the app like a person (29 Dec 2026, D282, branch `claude/walk-check`)
- `scripts/walk.mjs` (build, throwaway server, report), `scripts/walk/walker.mjs` (browser, stand-in wallet, the checks every step gets), `scripts/walk/paths.mjs` (the feature map: add a step here with a new screen), `src/walk/feature-map.test.ts` (fails when a page is missing from the map), `.github/workflows/walk.yml` (its own job, not required). `PGLITE_DIR` in `src/server/db/client.ts` lets it use its own database. No migration.
- Report: `.data/walk/latest/report.html`. Options are at the top of `scripts/walk.mjs`. In an agent's sandbox the browser can't start, so run it outside.
- **Not verified:** what each report lists under "What this doesn't prove". Sharing and remix (`/s/[code]`) aren't walked yet.
- Also fixed: the side menu's "28-day build" link in `app-shell.tsx` (React error 418 on every signed-in page). Don't read a runtime variable in a prebuilt part of a page.
- **"The app didn't build" only on your own computer?** macOS deletes old temp files but leaves their folders, so `goodbuild-publish-runtime-*` in the temp folder can be half empty and is still used. `build.test.ts` fails the same way. Delete that folder. The walk uses its own temp folder, so it isn't affected.
- **Out of date:** the scripted builder's tip jar (`demoModel`) writes its contract first, which the server now refuses for a first build, so the demo ends in "Your app isn't finished yet". The walk builds a plain website instead.

## GoodCash members can sign in, switched off for now (29 Dec 2026, D279, branch `claude/goodcash-signin-3c63a3`)
- One partner list in `src/lib/auth/partners.ts` (GoodDrops and GoodCash), read by `magic-auth.tsx`, `connect-modal.tsx`, `/api/auth/verify`, `service.ts` and the wallet labels. Tests: `magic-partners.test.tsx`, `partners.test.ts`. No migration.
- **Next, in its own pull request: a new sign-in sheet for everyone, with no switch** (`connect-modal.tsx`): the ways in, then the partner's email, then the code. On phones it sits on the bottom edge and lifts above the keyboard. Look at every state at `/dev/preview?state=modal` (development only).
- **To switch GoodCash on:** GoodCash confirmed its key. It still has to finish its safety check and allow our domains (`docs/partners/goodcash-signin.md`). Then set `NEXT_PUBLIC_GOODCASH_SIGNIN=1` on the server and run a full deploy. It is a build value, so a restart isn't enough.
- **New in production builds:** `NEXT_PUBLIC_GOODDROPS_SIGNIN` and `NEXT_PUBLIC_GOODDROPS_MAGIC_KEY` now reach the build. If either was ever set in `.env.production`, it starts to work with this deploy.
- **Open:** GoodCash asked if every payment shows the amount and who gets it. Not today; the partner guide lists each payment.
- **Not verified:** a real GoodCash sign-in, the top-up signature on Base with a GoodCash wallet, and "Continue with GoodBuild" on goodcash.xyz.

## The Arcade contract, which records every play (29 Dec 2026, D275, branch `claude/games-arcade-contract`)
- Step 2 of [GAMES_ECONOMY_PLAN.md](GAMES_ECONOMY_PLAN.md). `contracts/GoodBuildArcade.sol` (`play` and `buy`), `src/lib/arcade/contract.ts` (what the app will use), `scripts/deploy-arcade.mjs` (dry run unless `--send`). Nothing in the app calls it yet.
- `src/server/arcade/arcade-contract.test.ts`: a play sent twice, items you don't have, wrong price, someone else's or a used signature, buying while paused, pass days to the second.
- `LocalChain` (tests only) now has a clock tests can move (`now`), and each transaction pays for its own first reads, so gas is realistic.
- **Not verified:** a real chain, the real G$ token, a real email wallet. Not audited, not deployed.
- **Rule for step 3:** on `AlreadyCounted`, or when a send's result is unknown, check whether the earlier transaction landed before sending again. Re-reading the count and resending would count the play twice.
- **Play fees:** at most 10 CELO a day for everyone together (owner, 29 Dec 2026). To build in step 3, with a limit for each person.
- **Before step 3:** whether an email wallet shows a pop-up for each play; the S5 organisers asked about registering the contract.

## Three games go on until you lose, with power-ups (28 Dec 2026, D274, branch `claude/endless-games`)
- Step 1 of [GAMES_ECONOMY_PLAN.md](GAMES_ECONOMY_PLAN.md): Tray Catch, Shuttle Weave, Garden Snake. The shared part is `shell-endless.ts` (published as `src/play/endless.ts`): a stage every 45 seconds, then the stages again with a second twist, and power-ups that start on pickup. To make another game endless: set `endless: true` and `powerUps` in its spec; export `STAGES` (at least two) and `POWERS`; spread `...endless()` into `fresh()`; call `advance` first in `step`; call `duePower` to drop a power-up, `pickUp` when it is collected, and `has` or `spend` where its effect applies; draw with `drawPower` and `drawBanner`. `lane-racer.ts` is the example to copy.
- `endless.test.ts` plays the published engines without a browser. A robot that can't lose checks ten minutes of new stages, and that no crash (Weave) or pepper (Tray) was impossible to avoid. A robot that plays like a person checks the pace. New games built from now on get this; games already started keep their saved files. No migration, no money, no contract.
- **Pace, from robots:** middle run in seconds: Shuttle Weave 69 (52 for a clumsier robot), Tray Catch 119, Garden Snake 86.
- **Slow phones:** in a headless browser slowed four times, in a stage with two twists, Shuttle Weave ran at 14 frames a second (the old version ran at 17 to 20), Tray Catch 34, Snake 46. That browser draws without a graphics chip, so a real phone should do better, but none has been tried.
- **Not verified:** real people playing, and a real slow phone.
- **Next:** step 2, the `GoodBuildArcade` contract (D275, above).

## The helper bot remembers the conversation (29 Dec 2026, D277, branch `claude/bot-memory`)
- `src/server/community-bot/memory.ts` (what a conversation is, last wallet), `recentTurns`, `saveExchange` and `forgetOldTurns` in `store.ts`, `standalone` in `interpret.ts`, `say` and `reply` in `bot.ts`, `react` in `telegram.ts`. Table `bot_messages` in the bot's own database, made on start; no app migration. The bot restarts with the deploy.
- Tests: `memory.test.ts` (the 29 Dec chat, follow-ups, private and group kept apart). The three queries were run on a real local Postgres 16.
- **Not verified, check before merging:** the new sorting and answering prompts have never run with the live DeepSeek model (tests use stand-in replies). Also not seen: a thumbs-up in the real group (Telegram refuses it quietly if the group doesn't allow reactions).


## Hackathon winners are announced on 31 Dec (28 Dec 2026, D273, branch `claude/hackathon-winners-31-dec`)
- Copy only: the timeline in `src/components/hackathon/content.ts` and `src/app/hackathon/page.tsx`. The close and the ranking are unchanged. No migration.
- **Not automatic:** nothing announces the winners by itself. Someone has to post them once voting closes at midnight WAT.

## "Already sent" no longer shows as a failure (27 Dec 2026, D272, branch `claude/already-sent-transactions`)
- `src/lib/auth/already-sent.ts` (`sendOrFindSent`, `findSentTx`, `AlreadySentError`), used by both send helpers in `wallet-transactions.ts`, so every wallet flow gets it. Callers changed: `use-daily-run.ts`, `use-buy-credits.ts`, both cash outs, `flowstate-vote.tsx`, `deploy/errors.ts`. New log code `MP-SENT`. No migration.
- Checked read-only on Celo: the lookup returns the hash of the real transaction from the report.
- **Not verified:** a live email-wallet send that gets "already known", why Magic sends twice, and the new branch in the two cash outs (no test drives a wallet failure there).

## Airtime orders are saved and followed (27 Dec 2026, D271, branch `claude/airtime-order-records`)
- `src/server/partners/airtime-orders.ts` (save, sweep, alert, lookup), table `airtime_orders` in `daily-build-schema.ts`, `startAirtimeSweep` in `scripts/worker.ts`, `remember` in `src/app/api/airtime/_shared.ts`. Look up a complaint with `pnpm airtime:orders 0xWALLET`. Migrations `0065_airtime_orders.sql` (one new table) and `0066_airtime_alert_claim.sql` (one new column).
- Checked read-only on Celo: the payment lookup finds a real payment's transaction, and `paid` reads true for it.
- **Not verified:** the worker confirming a real order with Jara, a real refund being recorded, and the Telegram alert in production.

## Contracts that can lose people's money are refused (26 Dec 2026, D270, branch `claude/contract-safety-checks-a732b4`)
- `src/server/agent/money-checks.ts` (`moneyIssues`, `otherChains`), called from `checkContracts` (`report.money`, errors for a mainnet project), `exploitGate` (`unsafe`), `recordDeployment` (`moneyProblems`) and `publishApp` (`deployedMoneyProblems`). Error code `money_at_risk` in deploy and publish, card in `deploy-modal.tsx`. Money rules for the builder in `CONTRACT_RULES` (`prompt.ts`). No migration.
- Tests: `money-checks.test.ts` (each mistake written several ways, each next to a sound contract), `money-gate.test.ts` (gate, record, publish). To add a rule, add both kinds of fixture. A hit on a sound contract or on a GoodBuild product blocks people with no way past it.
- **Not verified:** the new builder rules on a real AI build, and the refusal card in a real browser session.

## Held credits get their own card (26 Dec 2026, D269, branch `claude/credits-held-card`)
- `creditsHeld` in `src/server/credits/holds.ts` (which apps hold the credit, and whether our AI account is why), `creditsHeld` on the workspace state, `use-workspace.ts` (checks every 20 seconds, then sends the waiting message), `src/components/workspace/credits-held.tsx`. Free credits count too (`creditRefusal` in `cap.ts`). Preview: `/dev/preview?credits=held|held-running`. No migration.
- **Not verified:** on a real phone, and with a real held message in production.

## Cash out opens sooner (26 Dec 2026, D268, branch `claude/cashout-minimum`)
- `DAILY_CASHOUT_MIN_NAIRA` defaults to 780 (was 1,000) in `src/server/daily-build/rules.ts`, and the higher of that floor and GoodCash's live minimum applies. Which one is higher depends on the G$ price: on 26 Dec 2026 it was GoodCash's 5,190 G$. Help note `docs/kb/06` and the helper bot's live facts say the same. No migration.
- Rewards stay in each builder's own wallet; GoodCash's batch payouts to banks are not used.
- **Not verified:** a real cash out near the new minimum.

## Weekly levels up to Level 8, and building past day 28 (25 Dec 2026, D267, branch `claude/level-two-2ecd9b`)
- **Rules:** `src/lib/streak-levels.ts` (levels, amounts), `nextLevelDays` in `rules.ts`, the draw in `quests.ts` and `service.ts` (`todaysQuest` ends only when every app is built).
- **Pot for Level 5 and up:** `potNeed`, `splitReady`, `potShareGd` in `bank-store.ts`; open, grow and split in `bank.ts`. Owner page `/hackathon/admin/reward-bank`. Migration `0064_weekly_levels_pot.sql` (only adds columns).
- **Page:** new-level card and the row of levels in `streak-view.tsx` and `reward-bank.tsx`, days 29 to 56 in `challenge.tsx`. Preview: `/dev/preview?daily=level-up|day-28|day-28-no-pot|round-two|round-two-back|bank-admin`.
- **Telegram post:** `docs/posts/weekly-levels.txt`, sent with `scripts/community-post.ts` (a dry run unless `--send`). Not sent. It names Levels 5 to 8, so set the pot first, and get the owner's yes on the exact words.
- **Timing:** the first people reach day 28 on 1 January 2027. Without this release they can't build on 2 January and lose their streak.
- **To switch on:** on the reward bank page, the owner enters 150,000 G$ for Level 5 and up (amount decided 25 Dec 2026). 0 keeps it off.
- **Not verified:** a real pot on mainnet, and a real phone.

## 50 quest apps, a daily feel and the GitHub challenge (24 Dec 2026, D265 and D266, branch `claude/daily-fifty`)
- **Apps:** `src/server/agent/daily-builds/studio/` (products 29 to 78), draw in `src/server/daily-build/quests.ts`, pictures in `public/daily/`. Tests: `pnpm test:quests` (`STUDIO_ONLY=lights-off`, `STUDIO_PART=1/3`, `DAILY_SCREENS=1` for pictures).
- **Daily page:** `src/components/daily/challenge.tsx`, shared types in `src/lib/daily/quest-types.ts`. Preview: `/dev/preview?daily=path|done|home|deep|github|github-first|github-easy|github-ready|github-now|reward`.
- **GitHub challenge:** `src/server/daily-build/github-challenge.ts`, `/api/daily/github`, `src/components/daily/github-card.tsx` (connect first, then an ask that grows with the days built since: `askFor`), the repository's files in `src/server/github/tree.ts`. Migration `0060_daily_github.sql`.
- **Looks and pictures:** `studio/looks-*.ts` (one page design per app), `studio/art.ts` and `public/daily/art/` (Codex pictures, prepared with `scripts/quest-art.mjs`).
- **Owner step, masters:** `pnpm daily:masters` alone is a dry run and sends nothing. To deploy, run `DEPLOYER_KEY_FILE=… CONFIRM_MAINNET=yes pnpm daily:masters -- --send` (spends CELO), then commit the updated `src/server/daily-build/masters.json`. Until then these days deploy whole contracts.
- **Rolling back:** set `DAILY_QUEST_APPS=off`. Don't go back to an older release: it can't build products 29 to 78, and it shows anyone who built one of them as finished. Waiting for open days to close doesn't change that.
- **Migration `0061_github_one_link.sql`:** one link per GitHub repository. If two apps were linked to the same name, it removes the older link first (GoodBuild's note only; nothing on GitHub changes, and the app can be linked again).
- **Migrations `0062_daily_github_ids.sql` and `0063_github_attempts_by_id.sql`:** they keep GitHub's own id for a repository being made, and the Celo check-in of each app in the GitHub challenge.
- **Not verified:** any of the 50 on Celo mainnet, the GitHub challenge against real GitHub (tests use a stand-in), and a real phone.

## One tap moves every vote to GoodBuildIt (22 Dec 2026, D262)
- `prepareFlowstateMove` and `confirmFlowstateVote` in `src/server/flowstate/service.ts`, `plan.ts` (shared planner), `move_all` in `/api/hackathon/flowstate`, `flowstateMoveArgs` in `src/lib/flowstate/config.ts`, the dialog and the line under its button in `flowstate-vote.tsx`, a /terms section, `docs/kb/07`. No migration.
- **Not verified:** a real vote on mainnet from a wallet whose points were all on other projects.

## Streak levels (24 Dec 2026, D264, branch `claude/streak-levels`)
- Longer streaks get a bigger part of the reward bank: 1, 1.5, 2 and 2.5 parts, one level every 7 days. Rule in `src/lib/streak-levels.ts`, split in `src/server/daily-build/bank.ts`, screens in `src/components/daily/reward-bank.tsx`.
- `daily_banks.levels` is fixed when a bank opens, so a deploy never changes an open bank. Migration 0059.

## The daily reward bank (22 Dec 2026, D261, branch `claude/daily-reward-bank`)
- `src/server/daily-build/bank-store.ts` (reading, what is set aside, what people see), `bank.ts` (open, grow, split, send, pay back, alert, `bankFunding`, `setBank`), run every minute from `held-sweep.ts`. `service.ts` `payBankDay` and `walletShort` claims. Migration `0058_daily_reward_bank.sql`. Card `src/components/daily/reward-bank.tsx`; owner page `/hackathon/admin/reward-bank`; bot facts in `rewards-check.ts`.
- Tests: `bank.test.ts` (also run on real Postgres with `TEST_DATABASE_URL`). Preview: `/dev/preview?daily=home-bank-before|home-bank-open|home-bank-in|home-bank-shared|home-bank-none|bank-admin`.
- **To switch on:** an admin wallet presses the button on the owner page. **Not verified:** a real bank on mainnet.

## Bonuses paused (22 Dec 2026, D260, branch `claude/pause-bonuses`)
Referral pay (server setting `REFERRAL_PAY_DAY_FRIENDS=0`), the X post bonus and the hackathon bonus (off by default in code) are paused to save the rewards wallet. Build rewards and the X follow bonus still pay. Bring them back with the settings in D260.

## The reward window (21 Dec 2026, D258, branch `claude/reward-window`)
- `rules.ts` (`rewardWindow`, `inRewardWindow`, window and stipend settings), `service.ts` (`payDay` judges the window and carries owed ₦100s, `OWED_REASONS`, `dailyStatus` returns `window`, `owedNaira`, `heldBefore`), migration `0056` (adds `finished_at`, converts held rewards to ₦100), `reward-window.tsx` (card and live line), bot `rewards-check.ts`/`live.ts`, `docs/kb/06`.
- Tests: `service.test.ts` ("the reward window"). Preview: `/dev/preview?daily=home-window|window|window-closed`.
- **Not verified:** a real in-window payout carrying owed ₦100s on mainnet.

## The Grow quest: friends unlock Grow-day pay (21 Dec 2026, D259, branch `claude/five-friends`)
- `src/server/daily-build/grow.ts` (settings, `growGate`, `recordFriend`, `growStatus`), the `app_friends` table (migration `0057_app_friends.sql`, also adds the `friend` check-in kind), `payDay` holds a Grow day with `waiting_friends` and `releaseGrowDays` pays it (after a new friend, and again on each streak page load). Friend page `src/app/f/[slug]/page.tsx` with `src/components/grow/friend-steps.tsx`; API `/api/friends/[slug]` (GET, POST with the tap hash) and `/api/daily/grow`. Grow card on the streak page (`src/components/grow/grow-card.tsx`). Fee cover: `{ kind: "friend" }` in `/api/credits/checkin-gas`.
- Tests: `src/server/daily-build/grow.test.ts` (limits, hold, sweep skips it, release pays it, off and early days pay as before), `src/components/grow/grow-card.test.tsx`.
- **To switch on:** run the migration, then set `DAILY_GROW_FROM` (e.g. `2026-12-27`, the next Grow day). **Not verified:** a real friend tap on mainnet; the page in a browser with a live account.

## Contracts and apps send every tap through GoodBuildTap (21 Dec 2026, D257, branch `claude/tap-templates`)
- `contract-templates.ts` (new `GoodBuildContext.sol`, every template inherits it and uses `_msgSender()`), the 28 products' contracts (`daily-builds/*.ts`), `checks.ts` (refuses `msg.sender` for "who is calling" in template contracts), `prompt.ts` (contract rules), `runner.ts` (every contract project gets GoodBuildContext), `wallet-template.ts` (`routed()`: `writeContract` goes through tap when the app trusts it), `kits/game-blocks.ts`. `contract-abis.json` regenerated.
- Tests: `src/server/tap/tap-templates.test.ts` (a GoodPoll contract on a chain with Celo's id: a tap is the person, no posing as someone else, other chains trust nobody, the build refuses `msg.sender`). Daily-build, agent and deploy suites pass except `pointer.test.ts` "masters.json stays in step", which passes once the new masters are listed.
- **New masters on Celo (21 Dec 2026, gas wallet):** tip-jar `0x78acc8A877c4f5D5aE61396271524a97f80FB0c2`, savings-circle `0x58E486574f4D98B1654c6A4d1B9f7c403756f944`, crowdfund `0xBc87Fe0a02F1793bdE7DFe88c371a3466389C1D2`, bounty-board `0xde067428009BD13702968C68C2A0d36B1BC688b1` (and their pot templates), all exact match on Sourcify, all trust GoodBuildTap. `masters.json` lists them. Merge after #296.
- **Not verified:** a real app day through tap on mainnet; MiniPay through tap.

## GoodBuildTap: every app tap goes through a GoodBuild contract (21 Dec 2026, D256, branch `claude/tap-router`)
- `contracts/GoodBuildTap.sol`, compiled by `scripts/compile-credits.mjs` (`compileTap`), deploy with `scripts/deploy-tap.mjs` (dry run by default; mainnet needs `CONFIRM_MAINNET=yes`). Test apps: `scripts/solidity/goodbuild/TapTestApps.sol`. No migration, nothing in the app uses it yet.
- Tests: `src/server/tap/tap-contract.test.ts` (7, local EVM: the app sees the person, a direct call still works, no posing as someone else, CELO passes through, errors pass back, refuses apps that don't trust it, tokens, wallets and itself). **Live on Celo:** tap `0x3b13ccd124366de0320ed336c402c0ead5e145ed` (proxy; logic `0x64d6…37b8`; ProxyAdmin `0x943A…E4fa` owned by the owner's admin wallet), exact match on Sourcify (`scripts/verify-tap.mjs`). Checked on mainnet: a test app (`0x67a8e36c149657512133556d5aa2e18b50930c86`) tapped through it saw the real sender, and `Tapped` was emitted (tx `0x257dafe3d56bdbb8f9bd663d964c4f07baa40df424118dc8a45dac7aa47a0674`). **Not verified:** that S5 counts a tap sent to it. **Owner step:** register `0x3b13ccd124366de0320ed336c402c0ead5e145ed` with S5.

## Pointer masters live on Celo (21 Dec 2026, D254, branch `claude/streak-masters-live`)
- `src/server/daily-build/masters.json` lists the 4 masters and their pot templates (all exact match on Sourcify). `scripts/daily-masters.ts`: nonce from mined transactions, reads retried at the receipt block. Run `--send` only with `gas_grants` off.
- **Not verified:** the first real pointer app day (days 1, 7, 9, 13) on mainnet: 45-byte pointer, about 0.3M gas, counted as source-checked on /stats.

## A pool of 50 quests for the 28-day build: the random draw, step 1 (21 Dec 2026, D253, branch `claude/quests-50`)
- `src/server/daily-build/quests.ts` (types by day number, Grow/Show targets, the seeded draw), `service.ts` (`todaysQuest`, `questsOn`; `dailyStatus` now returns `position`, `daysDone`, `quest`), UI labels in `streak-view.tsx`, `today-card.tsx`, `daily-home.tsx`, `use-daily.ts`. Migration `0055_daily_draws` (`pnpm db:migrate`). Switch: `DAILY_QUESTS=off` puts back the old one-after-another order.
- Plan for the rest (Own, Connect, Grow, Show, Move, launch day, the GoodBuild pass, the public board): `docs/QUESTS_PLAN.md`.
- Tests: `quests.test.ts`, `service.test.ts` ("the quest draw"), `streak-view.test.tsx`. Checked: the preview screens (`/dev/preview?daily=path|done|deep|fresh`) at 360 and 390 px, no sideways scroll. **Not verified:** on production rows; a signed-in real flow; a real mainnet day built from a drawn product; someone who started a product before the deploy finishing it after. The migration runs on its own before the web container starts (`migrate` service).

## Pointer apps for the 28-day app days (21 Dec 2026, D252, branch `claude/streak-pointer-apps`)
- `src/server/daily-build/pointer.ts` (creation code, `masterFor`, `POINTER_SETUP`), `masters.json` (empty: pointer days are off until the owner deploys the masters), `service.ts` (`prepareDay` picks a pointer, `completeDay` records `master`), `deploy/verify.ts` (`verifyPointer`, `sourcifyHasMatch`), `verify-sweep.ts`, `daily-build/verify.ts`, `scripts/daily-masters.ts` (`pnpm daily:masters`). Contracts: `app-contracts.ts` (pool), `crowdfund.ts`, `savings-circle.ts`. Migration `0054_daily_pointer_master` (`pnpm db:migrate`).
- Tests: `pointer.test.ts` (local EVM through GoodBuildDaily: gas, the person's own working app, attacks on setUp, fallbacks, /stats counts). **Not verified:** a pointer day on mainnet; Celo Blockscout and Celoscan showing a pointer with the master's source. **Owner steps (Daniel's yes):** deploy the masters (`CONFIRM_MAINNET=yes pnpm daily:masters -- --send`), commit `masters.json`, then Sourcify (`CONFIRM_SOURCIFY=yes pnpm daily:masters -- --verify`).

## Gas top-ups sized closer to the real fee (20 Dec 2026, D251, branch `claude/gas-topup-size`)
- `src/lib/celo-fees.ts` (`celoFeeCap`: base fee x 5/4 + tip, was x 2; `CELO_FALLBACK_CAP`), used by `wallet-transactions.ts`, `checkin-grant.ts`, `use-claim-checkin.ts`. `deploy-grant.ts`: exact-estimate margin 1.3, was 1.5.
- Tests: `wallet-transactions.test.ts`, `checkin-grant.test.ts`, `deploy-grant.test.ts` (new: top-up still covers 1.2 x gas at the cap), `use-claim-checkin.test.tsx`. **Not verified:** the 6 wallets that set their own cap above our cover (may need their own CELO); a real streak day, deploy, check-in or vote on mainnet with the new cap, from an email wallet, MetaMask or Valora; the saving on the gas wallet (check a week of its outflow after deploy).

## Approving is the on-chain tap; confirm card for old approvals (20 Dec 2026, D250, branch `claude/grow-your-app`)
- Approve sends `claim("approve")` first, then saves with the hash (`vote-list.tsx`, `/api/hackathon/projects`, `src/server/hackathon/approval-tap.ts`). Win-back card `src/components/hackathon/confirm-approvals-card.tsx` on Home and the vote page, API `/api/hackathon/approval-taps`, `approval-winback.ts`. Fee cover per approval in `checkin-grant.ts` and `/api/credits/checkin-gas`. Migration `0053_approval_tap` (`pnpm db:migrate`).
- Tests: `approval-tap.test.ts`, `approval-winback.test.ts`, `vote-list-tap.test.tsx`. **Not verified:** a real approval on mainnet with an email wallet, MetaMask and MiniPay; the fee cover for a second and third approval; the confirm card on a phone. After deploy, check `select count(*) filter (where tx_hash is not null), count(*) from hackathon_approvals where created_at > <deploy time>`.
## Telegram community helper bot (20 Dec 2026, D249, branch `claude/telegram-helper-bot`)
- Code: `src/server/community-bot/` (bot, gate, live facts, search store, safety, welcome, Telegram client), `scripts/community-bot.ts` (`pnpm community-bot`), `scripts/kb-ingest.ts` (`pnpm kb:ingest`), `scripts/kb-eval.ts` (`pnpm kb:eval [--answers]`). Help notes: `docs/kb/*.md`. New containers `kb-postgres` and `community-bot` in `deploy/docker-compose.yml`; new dependency `@huggingface/transformers`. No migration of the app's database.
- Tests: `community-bot.test.ts` (27). Eval on the server, 50/50, on a self-written question set: see `docs/kb/eval/last-run.md`. Production read on 20 Dec: gas wallet at 0.066 CELO, so the bot reports free fees as empty until it is topped up. **Not verified:** in the real group with real members, the Jev question on real chat, a live fee-state change posted to the group, the daily unanswered digest.
- **Live (20 Dec):** @GoodBuildHelperBot, privacy mode off in BotFather (needed to see untagged questions). Tested in a private test group: tagged answer, `/fees`, handoff, secret-words warning, untagged question, normal chat ignored. Not tested: the join welcome (needs a second person to join).
- **In the group (20 Dec):** GOODBUILTIT (now a supergroup, id `-1005660843677`), bot is admin with delete messages only, `COMMUNITY_CHAT_IDS` set to that id.
- **Owner step left:** write the G$ to CELO steps into `docs/kb/05-free-network-fees.md` and remove `(draft)` from that heading.

## Check-ins report their start and where they hang (19 Dec 2026, D246, branch `claude/checkin-stalls`)
- `src/components/credits/use-claim-checkin.ts`: `shown` at start for kinds without a card, a time limit per step (`CHECKIN_STEP_MS`), fees and balance read over http, the latest auth through a ref. No migration.
- Tests: `use-claim-checkin.test.tsx` (start report, a hanging step ends as `failed`, the latest wallet is used). **Not verified:** a real mainnet deploy followed by its check-in, with an email wallet and with MetaMask. Check `checkin_events` for `deploy` rows after the deploy.
## Streaks survive the empty gas fund of 18 Dec (19 Dec 2026, D245, branch `claude/outage-streak-grace`)
- Grace days in `src/server/daily-build/rules.ts` (`DAILY_GRACE_DAYS`, default `2026-12-18`), apology card `src/components/daily/streak-saved.tsx` on Home and the streak page. No migration, no database writes.
- Tests: `rules.test.ts` (grace day), `streak-saved.test.tsx`. Previews: `/dev/preview?daily=home-saved`, `?daily=saved`. **Not verified:** against production rows.
- **Owner step:** top up the gas wallet (about 40 CELO a day).

## Share and remix (15 Dec 2026, D238, branch `claude/share-remix-f157f7`)
- Share icon in the workspace top bar (`share-modal.tsx`), public page `/s/[code]` (`src/app/s/[code]/page.tsx`, `src/components/share/share-actions.tsx`), server `src/server/share.ts`, routes `/api/projects/[id]/share` (GET/POST/DELETE), `/api/share/[code]/remix`, `/api/share/[code]/preview`. Migration `0049_share_remix` (`pnpm db:migrate`).
- Tests: `share.test.ts` (privacy of the copy, pinned version, chain, limits, hackathon marking), `share-actions.test.tsx`, `share-modal.test.tsx`. **Not verified:** in a browser against a real build, the share-page preview on the production preview hosts, on a real phone.

## Ended sessions handled in one place; gas top-ups heal themselves (14 Dec 2026, D236, branch `claude/login-wallet-credits`)
- Ended sessions: `src/lib/auth/session-expiry.ts` (fetch watch) + `resumeSession` in `magic-auth.tsx`; the sign-in sheet opens with "Sign in again" (`AuthApi.sessionEnded`, optional). No migration.
- Gas: `grant.ts` re-signs stuck transfers at the same nonce (max 3), sets aside dropped ones, one retry per plan (`#2`), daily votes counted apart; `sponsorDeployFee(..., exactGas)` used by the daily build.
- Tests: `grant.test.ts`, `deploy-grant.test.ts`, `session-expiry.test.ts`, `magic-auth.test.tsx`. **Not verified:** on Celo, on a real phone, against production rows (queries in D236).

## Login fix, wallets on the approval step, "Get your free credits" (12 Dec 2026, D231, branch `claude/login-wallet-and-credits`)
- Sessions: a day-old session rotated in a Server Component signed people out. Now only rotated where the cookie can be written, with a 2-minute grace for the old cookie (`src/server/auth/service.ts`, `http.ts`).
- Approval step 1 offers "Continue with email" and "Connect a wallet" (`vote-list.tsx`).
- Home shows "Get your free credits" (`FreeCreditsCard welcomeOnly`) until the 40-credit welcome is paid; the vote it runs goes 100% to GoodBuildIt. Welcomes are outside the free budget and are always the full 40.
- **Not verified:** rotation on production, a live GoodBuild-only vote.

## Referral pay is automatic, ₦300 of G$ per friend (7 Dec 2026, D217, branch `claude/referral-auto-pay`)
- Each friend who finishes the steps pays the inviter ₦300 of G$ from the rewards wallet (`src/server/ambassador/pay.ts`, built on `payKeyed` in `daily-build/bonus.ts`). There is no minimum and no request. Limits: `REFERRAL_PAY_DAILY_MAX`, `REFERRAL_PAY_DAY_FRIENDS` (200 a day, outside the G$ day cap, D218), `REFERRAL_PAY_BUDGET_NAIRA`.
- Old earnings: requests not yet accepted are closed and paid at ₦300; accepted ones stay at 5,000 G$ for the owner. The admin page has "Pay waiting referrals". There is no migration.
- Not verified: a real payment on Celo, and the production backlog.

## ₦75 a day for posting on X about your build (7 Dec 2026, D216, branch `claude/tweet-incentive-jira-fix-4d7ee2`)
- Bonus card row "Post about your build on X" (`src/components/daily/bonus-card.tsx`, `ShareRow`): three ready-made posts open X filled in, then a screenshot upload to `/api/daily/bonus/share`. Server: `src/server/daily-build/share.ts` on the shared screenshot engine in `follow.ts`; kind `share_x` in `bonus.ts`, keyed per GoodDollar day. Status gains `sharePaidToday`, `sharePending`, `shareApp`. Migration `0048_screenshot_claim_kind` (`pnpm db:migrate`). Owner reviews both kinds at `/hackathon/admin/follow-claims`.
- Tests: `bonus.test.ts` (share describe), `bonus-card.test.tsx`. **Not verified:** the vision check on real X screenshots, the row on a phone.

## App use, funnel and coming back on /stats; mainnet verification retries (7 Dec 2026, D213, branch `claude/close-mentor-gaps`)
- `src/server/stats/app-activity.ts` (Celoscan counts per mainnet contract, table `contract_activity`), `src/server/deploy/verify-sweep.ts` (retry with backoff, `deployments.verify_attempts`/`verify_checked_at`), both run from `scripts/worker.ts`. `loadPublicStats` gains `funnel`, `retention`, `builds.buildsFailed`, `mainnet.appUsage` and `contracts[].usedByOthers`; `/stats` shows them. Migration `0046_app_activity_verify_retry` (`pnpm db:migrate`). Hackathon and landing copy fixes.
- Tests: `app-activity.test.ts`, `verify-sweep.test.ts`, `public-stats.test.ts`. **Not verified:** live Celoscan reads, the sweep on production rows, the page with real data.

## The streak cashes out through GoodCash (4 Dec 2026, D210, branch `claude/streak-cashout-goodcash`)
- The 28-day cash-out sheet now uses GoodCash (one `transferAndCall`, fees shown line by line, minimum read live). Paycrest + `GoodBuildCashout` stay in the code behind `CASHOUT_PROVIDER=paycrest` (default `goodcash`, runtime). Code: `src/server/cashout/goodcash.ts`, `src/lib/cashout/streak-goodcash.ts`, `src/components/daily/cash-out.tsx`, `/api/cashout/{summary,quote,banks,account,start,status}`; migration `0041` (`streak_cashouts`, `cashout_accounts.provider`). Previews: `/dev/preview?cashout=ready|quoting|edit|short|not-verified|fees-changed|wallet|converting|paid|refunded|expired|...`. **Not verified:** a real live cash out, `GOODCASH_WEBHOOK_SECRET` on the server, saved Paycrest banks must be re-added.

## Your name and picture, and the name question before the 28-day build (4 Dec 2026, D204, branch `claude/profile-name-avatar`)
- Migration `0041_profile_name_avatar` (two nullable columns on `users`; run `pnpm db:migrate` on deploy). `GET/PATCH /api/me/profile`, `src/lib/profile.ts` (rules and schema), `src/components/profile/*` (picker, editor dialog, save hook), `src/components/daily/name-gate.tsx` (the question), edits in `mobile-nav.tsx` `ProfileSheet` and `wallet-button.tsx`. `AuthApi.updateProfile` is new: any test double of `AuthApi` needs it.
- Preview every state: `/dev/preview?header=profile-named` (also `profile-unnamed`, `profile-edit-name`, `profile-picker`, `profile-save-fails`, `named`) and `/dev/preview?onboard=arrive` (also `day`, `named`, `fails`). The preview fakes the PATCH, so it saves with no database.

## Streak first and a simple 28-day page (4 Dec 2026, D205, branch `claude/streak-page-simple`)
- Home shows the streak card first; `/home/daily` is streak + earnings, one "Start day N" card, a strip of days and "See all 28" (`src/components/daily/streak-view.tsx`). Fixed the phone overflow (an auto-width grid column). A name gate (#226) belongs on Build today (the real start) and can also wrap `StartDayButton`. No migration.
- Overflow check: `BASE_URL=... node scripts/check-overflow.mjs` (previews: `/dev/preview?daily=...`) and `--live` with `GB_SESSION` from `scripts/demo-session.mjs` against a dev server with `DAILY_BUILD=on`. **Not checked on a real phone.**

## The daily build's fast path and the bounded owner-review exemption (4 Dec 2026, D206, branch `claude/daily-fast-path`)
- Changes are applied in code (`src/server/daily-build/edits.ts`), the AI only rewrites a value code can't apply (`slot-ai.ts`, 20 s). Contract hash stored in `daily_sources` (migration 0040); `src/server/daily-build/source.ts` and `shipped.ts`; gate in `src/server/deploy/service.ts`. All 28 previews in `public/daily/*.jpg`. Products with a publisher, owner or founder take the person's wallet as a constructor argument (`${DEPLOYER}`, filled from the session in `prepareDay`), because GoodBuildDaily deploys them. Tests: `edits.test.ts`, `fast-path.test.ts`, `owner.test.ts` (CREATE2 through GoodBuildDaily in a local EVM). Not verified on a real mainnet day.

## Airtime for G$ in the cash-out sheet (4 Dec 2026, D203, branch `claude/jara-airtime-flow`)
- "Buy airtime" step in `src/components/daily/airtime.tsx`, routes `/api/airtime/{quote,confirm,status}`, runtime switch `airtime` in `/api/cashout/summary` (needs `JARA_PARTNER_KEY`; `JARA_PARTNER=off` hides it). Paid through Jara's JaraPartnerPay (approve, then pay; D215). No migration. Tested with a mocked Jara and a fake wallet; **not run against Jara's real API or a real purchase**. Setup: docs/PARTNERS.md. Preview: `/dev/preview?airtime=form|done|refunded|...`.

## One-tap cash out (4 Dec 2026, D201, branch `claude/one-tap-cashout`)
- `GoodBuildCashout` (G$ to exactly Paycrest's USDC in one transaction, via GoodDollar's Mento broker and Uniswap v3), `src/server/cashout/one-tap.ts`, `/api/cashout/{summary,account,start,status}`, and the new sheet in `src/components/daily/cash-out.tsx`. Migration `0039_one_tap_cashout` (saved bank per person). Contract tested on a local EVM; **not deployed**.
- **Owner steps:** on the server, `cd /opt/goodbuild/deploy && CASHOUT_ADMIN=0xf0449277E30CC9063147bfB9Ecdf036BF9d41531 ./launch-cashout.sh`, then `--send`. It sets `CASHOUT_CONTRACT_42220` and restarts web. Needs `PAYCREST_API_KEY` and `PAYCREST_API_SECRET`.
- Preview every state: `/dev/preview?cashout=ready` (and `add-bank`, `confirm`, `short`, `wallet`, `converting`, `paid`, `refunded`).

## Daily games v2 (4 Dec 2026, D200, branch `claude/daily-games-v2`)
- All 14 games rebuilt on one immersive shell with per-game art, sound, haptics and Easy/Medium/Hard for Four and chess. Tests: `daily-builds.test.ts`, `game-rules.test.ts` (perft). Screens: `DAILY_SCREENS=1 DAILY_SCREENS_DIR=... vitest run screens.test.ts`. Not played by a human on a real phone yet.

## The 28-day build, live behind switches (4 Dec 2026, D197, branch `claude/daily-build`)
- `GoodBuildDaily` contract (tested on a local EVM, **not deployed**), daily completions and G$ payouts (`src/server/daily-build/`), `/home/daily`, Home card, `/showcase`, Paycrest cash out. Migration `0038_daily_build`.
- **Off until:** `DAILY_BUILD=on` (pages and flow), `daily_rewards` app setting `on` (payouts), `PAYCREST_API_KEY`/`PAYCREST_API_SECRET` set (cash out).
- **Owner steps:** merge #216 and #217 first. Then on the server: `cd /opt/goodbuild/deploy && DAILY_ADMIN=<main wallet> ./launch-daily.sh` (dry run), then `--send`; `docker compose up -d web` picks up `REWARDS_WALLET_KEY_FILE`; register the contract and the rewards wallet with the S5 organisers; set the Paycrest webhook to `https://goodbuildit.xyz/api/paycrest/webhook`.
- Design review without a database: `/dev/preview?daily=home|path|day|reward`.

## Phone header: menu, logo, your picture (3 Dec 2026, D195, branch `claude/mobile-header-drawer`)
- `MobileTopBar` (`src/components/home/mobile-nav.tsx`): menu drawer, centred logo, avatar that opens a profile sheet. Avatars in `public/avatars/`, picked by `avatarFor`. The prompt box's attach, Enhance and network move behind a + on phones. No migration. Unit tests only; **not checked on a real phone.**
- The daily build (D196) is decided but not built.

## Credit flow for people who don't read (30 Nov 2026, D184, branch `claude/credit-flow-ux`)
- One out-of-credits card with one button, a bottom sheet on phones, a credits chip in the phone header, a refused message that sends itself after paying, the server restarting a waiting build (stopped in the last 6 hours) when credits land, and a 20-credit overdraft so a running part finishes.
- Tests: `holds.test.ts` (overdraft, resume after a deposit, waiting next part), `out-of-credits.test.tsx`, `credits-pause.test.tsx`. Screenshots at 360px and 390px checked locally.
- Not checked: a real G$ payment end to end, MiniPay.

## Builds go to the wrong part, and stop between parts (29 Nov 2026, D182, branch `claude/one-shot-build`)
- Fixes: no Multiplayer step on a non-game app from Jev alone; a request's own words pick its part; a chip's plain name ("Payments on Celo") picks its part; after a part passes, the next one starts by itself (`continueMilestones`, off with `AUTO_CONTINUE_MILESTONES=0`).
- Tests: `delivery.test.ts` (the Music Milestone Fund's own signals) and `build-recovery.test.ts` (D182 auto-continue).
- Not checked in a browser or against live Jev.
- D183: a mainnet build of money-holding code writes the exploit tests the deploy needs, so the deploy isn't stopped (`ContractCheckOptions.mainnet`; test in `gb02.test.ts`).

## Build checklist stuck on Step 1 (29 Nov 2026, D181, branch `claude/fix-build-progress-stall-08be3e`)
Seen live: the workspace sat on "Step 1 of 7" with an empty preview for 9+ minutes while the build ran; a reload showed Step 2.
- **Cause (commit 8e0837f3a, Jev port, 25 Nov):** with a Jev decision, a written file moved the checklist only when the builder passed `step`; the name match (`planStepFor`) was switched off. Builders often leave `step` out, so the cursor never moved. Now `writtenPlanStep` (`runner.ts`) uses the number if given, else the file name, always.
- **Checked and fine:** the live stream (replay and live use the same reducer; the page follows a second job, guarded by `follow-job.test.tsx`). The credits chip reads server state, so it only moves on a refresh at the end of a build; that is by design, not the stall.
- **Not found:** a clear cause for slower builds. The two new awaits (Jev call 15 s, provider checks 10-20 s) are time-limited. **To check after deploy:** the `tokens:` and timing lines in the worker log for one game build.
- No migration.

## Payouts read Requested / Approved, smoother cash out (28 Nov 2026, D180, branch `claude/referral-cashout-feature-a86161`)
- Labels only (`payoutStatusText`): Requested = waiting, Approved = admin sent the G$ (stored `paid`). Approved opens a top card with **Cash out now**; the dialog remembers the last bank; the wallet reconnects through `ensureWallet()`. No migration.
- **UNVERIFIED:** in a browser, with a real wallet, and against live GoodCash.

## Jev classification replaces keyword routing (25 Nov 2026, D174, branch `claude/regex-jev-classification-d8ee9d`)
- On whenever `TYPESAFE_API_KEY` is set (`JEV_ROUTING=0` forces the old rules). `shadow` logs Jev next to the old rules without changing anything; `1` lets Jev decide. Needs `TYPESAFE_API_KEY`.
- Eval: `NODE_USE_ENV_PROXY=1 node --import tsx --require ./scripts/worker-preload.cjs scripts/jev-eval.ts --record [--corpus docs/evals/jev/heldout.json] --out-dir .data/jev-eval`, then open `index.html`. Replay without `--record` needs no key. Changing a question re-keys the recordings, so record again.
- **Next:** run shadow on a real cohort, read the `jev_shadow` log lines, add real prompts to the held-out file, then switch to `1` and delete the old keyword lists (CI check `scripts/check-routing-regex.mjs` lists what is left).
- Type-check, browser and kit tests fail in some sandboxes the same way on the base commit.

## One hackathon to 31 Dec (24 Nov 2026, D170, branch `claude/unified-hackathon-consolidation-06b240`)
- FUTMinna and Kadpoly are merged into the main hackathon. There is one leaderboard, the prize is the 1,000,000 G$ pool, and everything closes at the end of 31 Dec. The campus pages redirect to the main ones, and the switch is gone.
- **Migration 0035** moves campus signups, projects, approvals and rank history to `million-2027`.
- **Before deploying:**
  - Download the FUTMinna and Kadpoly CSVs from the **live** `/hackathon/admin` now. This branch removes those buttons, and after the merge the split is gone.
  - Run this on the production database. Empty means it's safe; any row would make the migration stop the deploy:
    `SELECT user_id, array_agg(hackathon) FROM hackathon_entries WHERE hackathon IN ('million-2027','futminna-2026','kadpoly-2026') GROUP BY user_id HAVING count(*) > 1;`
- **Claim window:** everyone can now claim credits and referral payouts until 31 Dec (main and FUTMinna stopped at 10 Dec before). They draw on the same 15,000-credit budget and referral pot, so decide whether to raise `HACKATHON_BUDGET_CREDITS`.
- **Needs the owner:** confirm the DRAFT date "submit by 24 Dec" in `src/components/hackathon/content.ts`. (Winners are announced 31 Dec, D273.)
- **UNVERIFIED:** the migration on the live database (watch for the "more than one hackathon" guard), and the in-app tabs while signed in.

## A shared project link opens the project and its steps (24 Nov 2026, D169, branch `claude/project-vote-page`)
- `VoteList` shows `ProjectView` for `?vote=ID`; steps are shared with the pop-up through `ApprovalSteps`. Unit tests only, not checked in a browser.

## The full steps for anything given (24 Nov 2026, D168, branch `claude/split-invite-and-vote`)
- Docs only: signing up or getting anything needs sign in, GoodDollar and the FlowState vote. `/r/CODE` keeps all three steps; project approvals already did.

## DeepSeek plans and builds contracts from audited templates (21 Nov 2026, D165, branch `claude/elegant-pasteur-j73em3`)
- **Models:** the spec step and the contracts phase run on DeepSeek. The first plan thinks `high`, later plans and contracts `low`. All fixes run on DeepSeek; Sonnet gets only the one retry after the same problems came back (`fixTierV2`). No Haiku.
- **Templates:** `src/server/agent/contract-templates.ts` holds 9 abstract OpenZeppelin-based contracts (token, NFT, staking, escrow, vesting, votes token, governor, poll, savings). The spec names one per contract. They are written to `contracts/goodbuild/` (read-only for the builder) and the builder's contract inherits one.
- **Checks:** a contract that redeclares an OpenZeppelin or template base is refused. On testnet, exploit tests are asked only for the app's own money code; the mainnet gate is unchanged.
- **Spec step:** 5 rounds plus a "write it now" nudge with 2 more.
- No migration, no setting. **To check after deploy:** a savings and a DAO build; watch for `contracts: templates ...` and the `tokens by step:` line in the worker log.

## What a person sees while it builds (21 Nov 2026, D164, branch `claude/wizardly-mendel-yayvkq`)
Plan: [BUILD_CLARITY_PLAN.md](BUILD_CLARITY_PLAN.md). Mock: [GoodBuild Build Clarity](https://claude.ai/artifact/Qp4xxF5J7o4oiEXPpkLHsC).
- **Checklist:** in Build mode, the plan shows as a checklist with GoodBuild's own last step, and one trail line under the working step that fades when that part is done (`PlanProgress`, `TrailLine` in `turn-view.tsx`; `Step.plan`, `planStepFor` in `runner.ts`).
- **Plain words:** steps (`src/lib/plain-steps.ts`), errors and milestone names (`src/lib/plain-words.ts`).
- **A finished build** is a "Ready to try" headline, a short list of what works and what comes later, one "Next" button and one quiet footer (`FinishedBuild`). The list is the builder's: `suggest_next` takes `works` and `later`, saved as `record.outcome`.
- **One problem card, one button, "Fix it for me":** it retries from the saved files with the preview's crash as a `note`. A retry the repair allowance doesn't cover runs on credits straight away; the cost shows only beside the prompt box.
- **Undo this change** on the newest build. **What GoodBuild remembers** is listed under the chat, each item with Forget.
- **No migration.** Turns saved before have no `Step.plan`, and keep plain step rows.
- **To check after deploy:** on a few real builds, does the checklist move through the steps, or stay on step 1 until the checks? Name matching is UNVERIFIED.

## The wallet milestone is plug and play (21 Nov 2026, D163, branch `claude/elegant-pasteur-j73em3`)
- `useWallet()` now gives the network (`chainId`, `onRightNetwork`, `wrongNetwork`, `switchNetwork()`), and `ConnectButton` offers "Switch to <network>".
- `src/lib/goodbuild/gooddollar.ts` gives the real G$ address for the project's network and `useGdBalance()`.
- The type check no longer misreads valid wallet code.
- A fix doesn't chase leftover notes and takes at most 12 rounds.
- The build refuses typed-in addresses.

## The builder fixes its own mistakes and spends fewer tokens (21 Nov 2026, D162, branch `claude/elegant-pasteur-j73em3`)
After the failed savings-goals run. Plan: [BUILDER_RELIABILITY_PLAN.md](BUILDER_RELIABILITY_PLAN.md).
- **Tokens:** every build's log ends with a token report by step and model, also saved on the turn.
- **Short conversations:** fix attempts, the fix after the visual check and the contracts phase each run in a short conversation of their own.
- **Smaller context:** long check output and long file reads are cut as they arrive; long passes trim their older rounds; design pictures are sent to the first calls only; good edits in a batch are kept.
- **Visual check:** runs on DeepSeek at high detail, on every build the checker opens.
- **Type errors:** get one fix and never block.
- **Same error twice:** one fresh attempt that tries another way.
- **Plain words** on the failure card and the steps.
- **Wallet milestone:** told the wallet layer already works.
- **Planner:** never offers password sign-in.

`VISUAL_REVIEW` and `TYPE_CHECK` do nothing now. No migration. **To check after deploy:** read the `tokens:` lines in the worker's log on a few real builds.

## Live values in every app: one shared refresh and a refresh button (20 Nov 2026, D159, branch `claude/vigilant-cerf-4ogmnl`)
Generated apps now update by themselves after a confirmed transaction, a saved-data write, a wallet switch and the tab coming back, and contract reads also on one slow shared timer per tab (15 s, 60 s when idle, none when hidden, jittered), so other people's changes show without a reload. Saved data never polls on the timer. New: `src/lib/goodbuild/live.ts` (GoodBuild-owned), `RefreshButton` (`src/components/ui/refresh-button.tsx`), `useRead` keeps the old value while `refreshing`. A build rule in the prompt, and a check that notes (never blocks) reads in `useEffect`, page reloads and a missing refresh button: watch the worker log for `! live values:`. Untouched `hooks.ts`/`chain.ts` upgrade on the next turn. No migration. **UNVERIFIED** with a real model, on a real phone, in MiniPay, and the RPC load with many tabs.

## Unique names for the 28-day build (4 Dec 2026, D202, branch `claude/daily-unique-names`)

Each person now gets their own app name, contract name (for example `LanternPoll7f3a`) and address for every daily product, from curated Nigerian-campus word lists that keep the product's kind. The day page shows it as the name part of the sentence (still editable); starting the day saves the product under it and renames the deployed contract everywhere (`src/server/daily-build/names.ts`, `rename.ts`, `naming.ts`). No migration. Tests: `names.test.ts`, `rename.test.ts` (compiles and tests renamed products), `service.test.ts`.

## One-tap FlowState vote split with GoodCash (8 Dec 2026, D222; was all to GoodBuildIt under D199)

The invite, hackathon, project approval, and free-credits flows use the same vote dialog. It splits the wallet's available FlowState points 50/50 between GoodBuildIt and GoodCash (`0xfb5d…0599`) in one vote transaction, falling back to GoodBuildIt only when the split can't happen. Previously allocated points stay on the ballot, and the app can confirm a pending transaction sent by the earlier split flow. No migration is required.

## Kadpoly hackathon (23 Nov 2026, D167, branch `claude/kadpoly-hackathon-version-625135`)
A third hackathon, for Kaduna Polytechnic: `/hackathon/kadpoly` and in-app `/home/hackathon/kadpoly`.
- **Same as FUTMinna:** the setup and voting, built from the same shared campus page.
- **Prize:** the top 3 by approvals win full tuition for the session, and places 4 and 5 are waitlisted.
- **Close:** 31 Dec. Each event now has its own close date, and Kadpoly members keep and can claim their credits until then.
- **No migration.**
- **Budget:** the shared default is now 15,000 credits. **Needs the owner:** if `.env.production` sets `HACKATHON_BUDGET_CREDITS`, change it to 15000 (it overrides the default).
- **Rising Star:** Kadpoly gets weeks 4–6, running to 31 Dec.
- **UNVERIFIED** with real sign-ins.

## FUTMinna hackathon (20 Nov 2026, D160, branch `claude/futminna-hackathon`)
A separate hackathon for FUTMinna students: `/hackathon/futminna` and in-app `/home/hackathon/futminna` (with a switch between the two hackathons). Its own entries, approvals, leaderboard (top 5 shortlist, no G$ estimates) and signup CSV; the main hackathon's signup and credit claim, so one grant per person. Each builder enters one hackathon. `DEFAULT_BUDGET_CREDITS` is now 10,000. People who register from a FUTMinna page are FUTMinna members, and their hackathon opens on FUTMinna (D161). No migration. **Needs the owner:** if `.env.production` sets `HACKATHON_BUDGET_CREDITS`, change it to 10000 (it overrides the default). **UNVERIFIED** with real sign-ins on the live site.

## Harness v2, PR 1: Sonnet plans and writes contracts, the builder checks its own work (19 Nov 2026, D152, branch `claude/elegant-pasteur-j73em3`)
**On for every user since 20 Nov 2026** (hard-coded; `HARNESS_V2` no longer does anything). What it does:
- a spec call on Sonnet writes `src/spec.json` (pages, direction, contracts, acceptance flows);
- Sonnet writes and tests the contracts, which are compiled before DeepSeek writes the front end;
- the first fix goes to the model that wrote the failing files;
- the builder runs `run_tests` and `open_app` itself within a 4-minute check budget;
- limits are 90 calls and 40 rounds, and older file bodies are trimmed from the history between phases;
- strong calls cache their tail;
- the design rules are about direction, the motion and dashboard kits are the builder's choice, and `require` is allowed.

No migration. **Also live for everyone:** Sonnet cache writes are now billed at Anthropic's 1.25x rate. (Since 20 Nov 2026 it needs no setting; see D162 for what changed after the first live run.) Watch the worker log for `harness: v2`, `spec:`, `phase: contracts`, `phase: front end` and `fix attempt 1 on the`. **UNVERIFIED** with real models. **PR 2 (same branch):** the spec's acceptance flows run in the run check and through the builder's `run_acceptance`; `ACCEPTANCE=warn` by default (watch `acceptance:` lines), `enforce` after the canary. **PR 3 (same branch):** 13 vetted packages (zustand, immer, zod, react-hook-form, recharts, @dnd-kit, matter-js, howler, react-markdown, fuse.js, papaparse, nanoid) that only v2 builds may add, with a `packages` guide; the publish runtime grows by them. **UNVERIFIED:** each package in the Sandpack preview (CodeSandbox's packager is blocked here): in the canary, build one app that uses recharts and @dnd-kit and check the preview loads.

## Low credits pause a build and keep its files; big plans get more passes (19 Nov 2026, D138, branch `claude/gallant-cori-0am2pm`)
A paid build no longer stops on a call it can't afford at full size: the call moves to the fast model, then to a lower output limit, and only pauses when not even that fits. A paused build is saved as a draft (`needs_fix`, `paused: "credits"`) with a **Continue** button that picks up from its files. GoodBuild fills the MiniPay kit's MINI_APP from the plan, and missing-wiring errors get the fast model first. No migration. **UNVERIFIED** with a real model. Then (PR 2) Continue shows its cost and the composer warns before a build bigger than the balance; and (PR 3) a build whose reply says the plan isn't finished gets up to 2 more passes (`MORE_BUILD_PASSES`, 0 turns it off), a model stream silent for 2 minutes is retried (`MODEL_IDLE_MS`), and the chat's Thinking clock keeps running through quiet steps. Watch the worker log for `the builder said the plan isn't finished`.

## Invite links and a one-tap vote (19 Nov 2026, D155, branch `claude/referral-vote`)
Home has an "Invite friends" card with a `/r/CODE` link. The landing page walks a friend through sign in, GoodDollar verify and a one-tap vote; a confirmed vote pays both 10 credits (3 friends max per inviter, one per GoodDollar identity, shared 1,000-credit pot). The vote dialog everywhere is now one tap for all available points (no slider). **Needs the owner:** run migration 0030 with the deploy. **UNVERIFIED:** the whole flow in a browser and against real Celo, FlowState and GoodDollar; the full test run has 15 failing files in the build-checker tests (they need the npm registry, unrelated).

## Free credits only for verified people (18 Nov 2026, D123, branch `claude/funny-sagan-3j9e56`)
Season 5. No free build credits until GoodDollar's Identity contract shows a root. Then 40 credits once per root, posted automatically, and a refill of 10 credits a day (5 a week, 5 a month), only on a day the person has claimed their G$ UBI, only when they have under 10 credits, and only if they built or deployed in the last 30 days. GoodDollar's day runs noon to noon UTC. Unspent free credits expire after 30 days (hourly sweep in `pnpm worker`). The budget is 5,000 a month and 1,250 a week. Planning is free: 2 plans a day unverified, 5 verified. Grants are ledger entries, so builds run as paid with holds. `FREE_POLICY=legacy` switches back to D28/D30. **Needs the owner:** set `FREE_POLICY_START` to the deploy time (the monthly budget defaults to the owner's 5,000 credits), and note that the minimum to start a build is now 10 credits (`PAID_MIN_START_MICRO`), so one refill can start one (D123). New settings: DEPLOY.md.

## Credits wait 30 blocks and credit once per quote ref (14 Nov 2026, D111, branch `claude/dazzling-lovelace-oixst4`)
Fixes GB-13 from the 14 Nov security sweep. All five claims reproduced as failing tests first. A purchase is credited once per (chain, quote ref), whatever transaction or log index it arrives with, so a reorg copy or a re-paid quote can't credit twice. Credit waits until the event is 30 blocks deep (about 30 s), so the browser now waits about 30 s after mining. The scan checkpoint stays 1,800 blocks behind head, so a lagging node can't make it skip a payment, and one malformed log is logged and skipped. **Migration 0021** (additive: a nullable `ref` column and a partial unique index) runs with the deploy. **Needs the owner:** after the deploy, run `scripts/credits-reconcile.ts` and expect 9 events credited once, 0 duplicates and 0 refs with more than one entry. Every other sweep finding is untouched.

## Mainnet gate: "passed" means the tests ran (14 Nov 2026, D110, branch `claude/fix-gb04-gb05`)
Fixes GB-04 and GB-05 from the 14 Nov security sweep. The exploit gate records `passed` only when each required exploit test, as its own public function that asserts something real, is in the results of a real test run and passed; zero executed tests with money-holding code is a refusal. Comments and strings never count (`stripSolidity`), so a comment can't make a contract a known vault and skip the owner's review. A `*.t.sol` file anywhere is a test, never deployable. `custodyOf` now reads libraries, free functions, constructors and modifiers, resolves bases through the compiler's linearized inheritance (aliases, OpenZeppelin receivers), and knows the ERC-1363 hooks; `Address.functionCall*` is refused by the guardrails. Case (f), a pot funded by plain `transfer`, is flagged only when the contract reads its own token balance and sends tokens (known limit in D110). No migration. **Merging to `main` deploys to production.** Old `deploy_reviews` rows still say `passed` on the old meaning. Every other sweep finding (GB-06 onward) is untouched.

## Slow deploys don't re-sign (13 Nov 2026, D108, branch `claude/relaxed-feynman-flexlp`)
Fixes GB-03, the last finding from GoodDollar's security review. A deploy transaction Celo hasn't confirmed is kept and checked (receipt, mempool, nonce) before any new signature; the modal shows Waiting on Celo with Check again, and Deploy again anyway behind a warning. No migration.

## Mainnet contract checks (13 Nov 2026, D107, branch `claude/relaxed-feynman-flexlp`)
Fixes GB-02 from GoodDollar's security review. Deploy-time security guardrails for every contract; money-holding contracts found from the compiled code (not names) need exploit tests, and outside the known vault/DAO shapes the owner's review on mainnet; mainnet records need a passed gate (`deploy_reviews`, migration 0020). **Needs the owner:** run migration 0020 with the deploy. GB-03: D108.

## Credits scan fix (13 Nov 2026, D106, branch `claude/relaxed-feynman-flexlp`)
Fixes GB-01 from GoodDollar's security review: a paid G$ credit purchase could go uncredited if the tab closed. The scan now keeps its own checkpoint (migration 0019), the browser re-sends saved payments, and the add-credits dialog has **Missing a payment?** Deployed and reconciled on 13 Nov: the scan caught up from block 82304791, all 9 on-chain payments credited once, none missed (D106). GB-02 and GB-03 are still open.

## GitHub sync (11 Nov 2026, D96, branch `claude/nice-mayer-dlol5t`)
A GitHub logo in the workspace top bar and a Settings → GitHub tab. Connect once (OAuth, `public_repo`), then one tap creates a public repo for the app and pushes it to `main`; every new version (turn, revert, network switch) is pushed after that. One way, never a force push: if `main` has commits GoodBuild didn't write, sync pauses and the person chooses to replace. Design and limits: D96. **Needs the owner:** create a GitHub OAuth App (callback `https://goodbuildit.xyz/api/github/callback`) and set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in `.env.production`, then `up -d web worker`; run migration 0017. **UNVERIFIED:** everything against real GitHub (tests use a mocked `fetch`).

## Hackathon page (12 Nov 2026, D98, branch `claude/nifty-einstein-da5v5l`)
A public page at `/hackathon` for the 1,000,000 G$ hackathon. Registration reuses sign-in and GoodDollar verification, then claims 20 credits, plus 30 after a first Celo deploy, one grant per GoodDollar root (D99). Migration 0018 runs with the deploy. Details: [HACKATHON.md](HACKATHON.md).

## Start here (5 Nov 2026)
**Live:** https://goodbuildit.xyz, on one VPS with Cloudflare in front. How it runs, how to reach it and what not to break: [DEPLOY.md](DEPLOY.md). Merging a PR to `main` deploys it, so every merge is a release.

**Working live:** email sign-in (Magic), a real AI build, deploying from an email wallet on Celo Sepolia with a Sourcify match (the fix was Magic's content security policy, see DEPLOY.md; the explicit gas in PR #11 wasn't what solved it), publishing to `<slug>.goodbuildit.xyz`, the firewall, and auto-deploy. Testnet only; mainnet is off.

**App data (D31, merged in PR #19 and deployed by the workflow on 5 Nov 2026; not yet exercised on the live site):** published apps can save data for their visitors, and since D34 (PR #28) the builder writes each app's rules, forms work without a wallet, and owners read what visitors send in the Backend window. Design, limits and what isn't verified: [APP_DATA.md](APP_DATA.md).

**Template gallery (8 Nov 2026, D60, PR on branch `claude/templates-gallery-d7e5db`):** 41 landing-page templates with real screenshots, one click builds from a server-side brief. Design, licences and open items: [TEMPLATES.md](TEMPLATES.md). **UNVERIFIED:** a real AI build from a template (no provider keys or Magic key were available in the build session); the brief reaching the model and the click-to-sign-in path are tested.

**Run check (9 Nov 2026, D67, branch `claude/web-builder-harness-review-2a9263`):** every build is opened in a headless browser on the server, and crashes go to auto-fix. Measured on the production server in throwaway containers. **UNVERIFIED:** a real AI build with it on, and the `checker` compose service itself. After the first deploy, run `docker compose --env-file .env.production ps checker` and look for `run check:` lines in the worker's log.

**Audit and design kit (10 Nov 2026, D84 to D86, branch `claude/vigilant-curie-5siryg`):** a sweep of the builder, kits, preview and flow is in [AUDIT_2026-11-10.md](AUDIT_2026-11-10.md), with a ranked list of what to do next. The same branch adds a motion kit for generated apps, a `visual-design` guide, fixes to the 2D and 3D game kits, and a run check that plays 3D scenes. **UNVERIFIED** with a real model. **Needs the owner:** run the eval baseline first (see the Eval suite line below), then again on this branch; and read D84 on React Bits' licence.

**OKX Wallet (11 Nov 2026, D92, branch `claude/gallant-goldberg-ifeweb`):** OKX Wallet is a tile in GoodBuild's sign-in and a choice in every generated app's wallet list (the extension, through `window.okxwallet`; the OKX app's own browser is expected to work the same way, which is inferred from OKX's docs, not documented), plus an iOS row for the OKX app in the phone WalletConnect list. Apps pick it up at their next build or publish. **UNVERIFIED** on a real OKX extension, the OKX app and real phones; the unknowns are listed in D92, including whether OKX shows in sign-in's own WalletConnect modal. **Needs the owner:** the support-page D89, the badge-toggle D90 and the support-mail D91 are missing from DECISIONS.md after a merge, and main has since reused D90 and D91 for other decisions; see D92.

**Open stats (11 Nov 2026, D91):** a public page at `/stats` (users, sign-ups, builds, live apps, contracts and transactions on Celo mainnet, with Celoscan links) and the same data at `/stats.json`. Counts only, no money. **UNVERIFIED** on the live site: after the deploy, open `/stats` signed out and check one contract link against Celoscan.

**Ten more UI pieces (11 Nov 2026, D89):** dialog, sheet, tabs, select, dropdown menu, tooltip, toast, accordion, avatar and switch are in every generated app, with a `ui-components` guide. Dialog and sheet are the browser's own `<dialog>`; select is the browser's own `<select>`. Checked on 11 Nov 2026 in the Sandpack preview, on an emulated phone, against the browser's accessibility tree, and in five real DeepSeek builds that all used the right pieces first try (D89). **UNVERIFIED** on a real phone, in MiniPay and with a real screen reader.

**The review (10 Nov 2026, D87, same branch):** after a build passes its checks, the strong model looks at screenshots of it on a phone and a computer and the build model fixes what it lists, once. **Off by default.** To try it: run Actions → Evals with `visual_review` ticked and compare with a run without; to turn it on, set `VISUAL_REVIEW=1` in `.env.production` and run `up -d worker`, then look for `review:` lines in the worker's log. **UNVERIFIED** with a real model.

**MiniPay for games (11 Nov 2026, D88):** a game's plan now asks whether it should work inside MiniPay, and Yes turns the MiniPay kit on, which now has a checklist of every MiniPay requirement. The chat then shows step cards for deploying, publishing and opening the game in MiniPay's developer mode (owner's pick, option A; see `/dev/preview?minipay=ready`). **UNVERIFIED** with a real model and in the real MiniPay app.

**Game shop and extras (11 Nov 2026, D95):** games that sell things get a tested G$ shop contract (`GameShop.sol`: cars and skins, level ups and packs, a season pass) with `useShop` and a `Store`, and the owner puts the items on sale with one button after deploying. Every game gets extras (near misses and combos, coins, daily missions and season tiers, a daily course, a ghost, sharing) and an on-game game-over panel with the top three. G$ inside MiniPay was tested on a phone by the owner. **UNVERIFIED:** a real model, and the owner's setup on a deployed `GameShop`.

**Game templates (17 Nov 2026, D114):** the planner can start a game from a working, tested template that the builder reshapes: all ten are built: Lane racer, Catch and dodge, Cave flyer, Brick breaker, Match grid (puzzle), Quick quiz (turns) in 2D, and 3D runner, Kart track, Maze escape, Sky rings in 3D (D116, D117). The check also sees whether the controls move the player in games that move the player by themselves, the score panel no longer crashes on older phones, and every template plays on a slow touch phone (D118). Quizzes and puzzles are asked their own plan questions, and named games become original ones (D115). The plan card says so in plain words. Code: `src/server/agent/game-templates/`. **UNVERIFIED** with a real model.

**3D games tested like 2D (17 Nov 2026, D113):** every 3D game gets the games kit (probe, blocks, leaderboard, shop); `Scene3D` reports rounds to the check and comes back from a lost 3D context with a tap; `Hud3D` is the score panel over a scene; the run check plays 3D games, takes their pictures and judges their start screen by the 3D canvas. **UNVERIFIED** with a real model and on a real phone.

**Games judged by their kind (17 Nov 2026, D112):** a game says whether it is an action, puzzle or turn-based game and how it is played, and the check judges it that way: quizzes and puzzles are no longer asked for obstacles, the bot swipes, drags, holds and presses answer buttons, games with no canvas report their own rounds, and obstacles made on a timer are caught. Step 1 of the templates plan ([GAMES_PLAN.md](GAMES_PLAN.md) Part 2). **UNVERIFIED** with a real model.

**Games are played and tested (11 Nov 2026, D94):** building blocks in every game (spawning, NPCs, power-ups, a score panel, vibration), and a game probe the run check reads while a bot plays for about 7 seconds at 4x speed. It reports a score that never rises, no obstacle in 3 seconds, a declared kind that never appears, controls that do nothing, a game that never gets harder, and a broken Play again. It then posts a score with a stand-in wallet and opens the game as MiniPay. **UNVERIFIED** with a real model and on the production checker: watch the `run check:` lines for games, which can take up to 50 seconds.

**Games right first time (11 Nov 2026, D93):** start screens are drawn (`onIdleFrame`), the leaderboard is a kit (one free signature in a browser, a small contract inside MiniPay), saved-data reads clamp to 100, the run check looks at the start screen, and a game's plan asks about obstacles, power-ups and characters and shows a game pitch. **UNVERIFIED** with a real model, a published app and real MiniPay. Plan for the rest: [GAMES_PLAN.md](GAMES_PLAN.md).

**Games (10 Nov 2026, D71 and D72):** GoodBuild can build 2D games through the first kit, `game-2d`. **UNVERIFIED** with a real model and on a real phone. **Owner to confirm:** games of chance for money are still refused (D72).

**Blog and search visibility (10 Nov 2026, D83, branch `worktree-blog-seo-50`):** 50 posts at `/blog`, plus sitemap, robots (AI crawlers named), `/llms.txt`, `/llms-full.txt` and RSS. Details and owner steps: [BLOG.md](BLOG.md). **UNVERIFIED:** rankings, and whether Cloudflare's AI-bot blocking overrides `robots.txt`.

**Eval suite (10 Nov 2026, D70):** twenty real builds, scored, on demand in CI ([evals/SUITE.md](evals/SUITE.md)). **Needs the owner:** add `ANTHROPIC_API_KEY` and `DEEPSEEK_API_KEY` as GitHub repository secrets, then run Actions → Evals once with `update_baseline` ticked and commit the baseline. Until then it has never run with real models.

**Own-build preview (10 Nov 2026, D69, branch `claude/own-build-preview`):** the workspace falls back to GoodBuild's own build when Sandpack fails, and uses it for heavy projects once those exist. Checked locally with `scripts/preview-e2e.mjs`. **UNVERIFIED on the live site.** After the deploy, open a project with `?preview=own` on its address: the app should appear in the same frame. `?preview=auto` goes back to normal.

**Type check and run_checks (9 Nov 2026, D68, branch `claude/type-check-run-checks`):** TypeScript over each app, on `warn` (noted in the log, not blocking), and a `run_checks` tool for the builder. **UNVERIFIED:** any real AI build. After a day of real builds, read the `type check:` lines in the worker's log and decide whether to set `TYPE_CHECK=enforce`.

**Seen on the server on 9 Nov 2026:** the `worker` container exited with code 0 and no log line every 41 to 47 minutes (5 starts between 18:34 and 21:30 UTC) and Docker restarted it. PR #60 (merged) keeps the idle poll timer alive so the process no longer ends. **UNVERIFIED** on the server: check `docker inspect goodbuild-worker-1 --format '{{.RestartCount}}'` stays at 0 an hour after a deploy.

**Launch plan (6 Nov 2026, D37 to D43):** M6 and mainnet ship together. [MAINNET_PLAN.md](MAINNET_PLAN.md) replaces the order below, and notes what here is out of date.

**Next: M6**, in this order, with design in [CREDITS.md](CREDITS.md) and [TOPUPS.md](TOPUPS.md):
1. GoodDollar face verification. Read `getWhitelistedRoot` on Celo mainnet (`0xC361…2F42`) with plain viem on the server, even for testnet apps, because the SDK has no Celo Sepolia. Key allowances by root, not wallet. Don't trust the callback: re-read the chain. Verification expires. Use redirect mode on phones. No testnet exists, so a real verified wallet is needed for the live test.
2. Ledger and balances, and the credits pill. The $0.20 cap (D28, `src/server/credits/cap.ts`) currently sums `usage_events`.
3. Paystack in test mode, then the admin treasury page. Exempt the signed webhook from the region block.

**Waiting on the owner before M6 can finish:**
- The verified allowance (Claude suggested $2 once).
- A daily budget for free usage and a per-IP sign-up limit (Claude suggested $5 a day and 3 accounts a day). New wallets are free, so the cap alone doesn't limit total spend.
- Whether M6 is prepaid credits or subscriptions. It's designed as prepaid.
- TOPUPS.md §10 points 3 to 7, including the refund policy. Paystack test keys.
- Whether the owner's wallet is exempt from the cap, and a wallet already verified with GoodDollar for testing.
- Whether GoodDollar requires approval for third-party use of face verification. Its docs don't say.

### Wallets in generated apps (D36, on branch `feat/app-wallet-connect`)
Published apps now show a wallet list (every browser wallet, WalletConnect by QR code or phone link) and MiniPay connects by itself. Design: DECISIONS.md D36.

**Needs the owner:** a real `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` in production's `.env.production`. The server reads it when an app is published, so the file matters, not the Docker build argument. Without it, published apps have no WalletConnect and everything else works. Apps already published need republishing to get any of this.

**Checked:** `scripts/wallet-e2e.ts` on a local production build, with a fake project id, stand-in wallets, a mocked Celo RPC and `MOCK_RELAY=1` (the script answers the relay socket). So the pairing link is made by WalletConnect's real code, but no relay or wallet took part.

**UNVERIFIED, try these by hand once the id is set:**
1. Computer: Connect wallet, WalletConnect, scan the QR code with a phone wallet. It should connect, then sign in and send a contract write.
2. Reload: it should reconnect without asking.
3. Phone in Chrome or Safari: try each wallet button (MetaMask, Valora, Trust Wallet, Rainbow, Other wallet, and OKX Wallet on an iPhone, D92). The link formats are from memory of each wallet's universal link, not tested. Check the wallet app comes forward for each signature, and that coming back to the page works.
4. Real MetaMask with a second extension installed: the list shows both, and the one you pick is the one asked.
5. MiniPay: open a published app inside it. It should connect with no list.
6. Reown's dashboard: whether its allowed-domains list accepts every `*.goodbuildit.xyz` host, and what Verify shows wallets for a published app. Unknown until a real id is used.
7. OKX Wallet (D92): with the OKX extension, and inside the OKX app's browser (that it injects `window.okxwallet` there is inferred, not documented), open a published app, pick OKX Wallet, connect, and send a contract write on Celo Sepolia. Celo isn't in OKX's default chain list, so watch the add-network step. Then reload: it should reconnect without asking. On GoodBuild's own sign-in, try OKX the same way, and try WalletConnect from the OKX app (it may not be listed in Reown's modal).

### Plan first (D32)
A project's first message now asks questions before building. The chat no longer shows the build log or file chips. Tried with the demo model only: real model question quality is **UNVERIFIED**, because no real provider was called.

### Live Celo Sepolia test of redeploy warnings, the old-funds card and the proxy trial (6 Nov 2026)
**Setup.** A local production build of `main` at `ac40179f2`, using its own Postgres and the real Celo Sepolia network. Nothing touched goodbuildit.xyz.
- **Wallet:** the throwaway test wallet `0x80fB…07AD`, signed in with SIWE. A MetaMask-style provider was injected into Chromium (Playwright), and it signed in Node. Test G$ came from `faucet()` on `0xefcb…ee4a`.
- **Contracts:** written into `project_files` by SQL, with no AI builds: the plain and upgradeable Vaults from the tests.
- **Cost:** the whole run used about 0.31 test CELO (0.923 down to 0.610).
- **Screenshots:** [docs/testing/sepolia-2026-11-06/](testing/sepolia-2026-11-06/).

**A. Redeploy warnings (PR 16) and old funds (PR 18): all pass**

| Step | Result | Evidence |
|---|---|---|
| Deploy Vault v1 through the modal | Pass. One confirmation, Sourcify exact match | `0x86c18aa068229df68ef5a51b9831d8331e378a63`, tx `0xe49fd448…53bb6` |
| Deposit 200 test G$ | Pass | tx `0xf89ea2f4…5d73b` |
| Change the source: chat notice | Pass. "Vault doesn't have your latest contract changes yet." | `a3-outdated-notice.png` |
| Deploy modal warning | Pass. "The old Vault at 0x86c…8a63 keeps its 200 G$ and its history. Nothing moves across." | `a4-replaces-warning.png` |
| Deploy v2 | Pass. New address `0xe8a957e6c83999522607d66ba0fb77eb5f622b33`, tx `0x236a1758…453a2` | See the Sourcify bug below |
| Old-funds card | Pass. A calm card, "Vault 200 G$ … Move funds out, withdraw()" | `a6-funds-card.png` |
| Move funds out | Pass. +200 G$ back to the wallet, old contract at 0 | tx `0x7849434a…a840c`, `a7-funds-moved.png` |

**B. Proxy trial (PR 21, D33): every step passes except the two bugs below**

| HANDOFF step | Result | Evidence |
|---|---|---|
| 2. Turn on with plain contracts | Pass. "Not ready to be upgradeable" (the builder's conversion was done by SQL, because it needs AI) | `b2-not-ready.png` |
| 3. Deploy behind a proxy | Pass. Two confirmations (code, then proxy). Sourcify: "The code and its proxy both match" | Proxy `0x932FFcb743ba661EaDF863b797919E3a94504e2d`, implementation `0x4C68…E8B5`, ProxyAdmin `0x2CD3…C08D` |
| 4. Deposit 100 test G$ | Pass | tx `0x5024a0eb…78050` |
| 5. Explorer | Pass. Blockscout API: `proxy_type=eip1967`, implementation Vault, verified | |
| 6. Change the contract | Pass. The chat shows **Upgrade**, not "Deploy again", with no new-contract warning: "The address, funds and data stay the same." | `b6-chat-upgrade.png` |
| 7. Upgrade | Modal pass: "Sign & upgrade … keeps its funds and data", no replaces warning. On-chain pass: same address, 100 G$ and the deposit kept, the new `deposits()` works, the record moved to implementation `0xe12d…c636`, Sourcify matched. The modal itself stalled, so the transactions were sent from Node (see open item 3). | `b7-modal-upgrade.png`, code tx `0xee577a57…16302`, switch tx `0xe2f64f2c…817fe` |
| 8. Publish | Pass. "Built with GoodBuild · Unaudited · This contract can be changed" | `b8-published-label.png` |
| 9. Storage-breaking change | Pass, on a fresh proxy `0x8a2f…8e2d`. "We can't upgrade this safely. This change would scramble the data Vault has stored… Nothing was changed." Nothing was sent to the wallet. "Deploy as a new contract" shows the normal replaces notice. | `b9-refused.png`, `b9-as-new-contract.png` |
| 10. Stranger upgrade | Pass. A second funded wallet's `upgradeAndCall` reverted, in simulation and on-chain | Stranger `0x1e6f…503c` |
| 11. Lock | Pass. After `renounceOwnership` (sent from Node, not the "Lock it for good" button), prepare refuses with "Vault was locked, so it can't be changed any more", the modal says the same, and republishing removes the label | renounce tx `0xd1a6498b…1f4ed9`, `b11-locked-modal.png` |

**Bugs found**
1. **Recording a proxy deploy or an upgrade can fail right after it's mined.**
   - The record call returns `422 wrong_upgrade`, "The network says that proxy uses different code". That happened on the first two proxy deploys and on the upgrade.
   - The same transactions record fine 15 seconds to a few minutes later, and a third proxy deploy recorded on its first try.
   - Likely cause: `readProxy` (`src/server/deploy/upgradeable.ts`) reads the EIP-1967 slots at `latest`, and a forno node that hasn't seen the block yet returns zero.
   - Fix: read at the receipt's block, retry a few times, and treat a mismatch caught early as `pending`, not a hard error. Today the modal shows "Failed", even though both transactions succeeded.
2. **Sourcify verification can fail right after a deploy.**
   - Vault v2 got `failed`: "Cannot fetch bytecode for chain #11142220". Retrying through `POST …/deployments/<id>/verify` gave an exact match.
   - Fix: treat "Cannot fetch bytecode" as `pending` and retry, so the chip doesn't say "Not verified yet".

**Open items**
3. **In this harness, the modal's upgrade never got past "Checking on Celo…".**
   - The page's RPC `fetch` for the opcode probe never settled, not even on viem's 10-second timeout.
   - A plain `fetch` to forno from the same page, with the modal open, worked. The first proxy deploy from the modal worked in the same harness.
   - Not resolved. Check an upgrade once in a real browser with MetaMask before trusting the modal path.
4. **Not covered by this run:**
   - MetaMask's own screens
   - Magic email-wallet signing
   - the builder converting contracts to upgradeable (step 2 needs AI)
   - the "Lock it for good" button itself

### Upgradeable contracts trial (D33)
Proved in a local EVM with real compiled contracts (`src/server/deploy/upgradeable.evm.test.ts`), and on Celo Sepolia on 6 Nov 2026 (section above). Modal states: `/dev/preview?deploy=upgradeable|upgrade|upgrading|refused|not-ready|upgraded`.

**Fixed after the Celo Sepolia live test of 6 Nov 2026 (PR #25), in a local EVM and with fakes only:**
- Recording a proxy or an upgrade right after mining no longer gets `wrong_upgrade` from a lagging RPC node. The server reads the proxy at the transaction's own block, fetches the transaction after its receipt, and asks again with backoff for up to 15s. A real mismatch is still refused at once. If the node still hasn't caught up, the modal retries the save twice and then says "Sent, not saved yet" with Try again, which signs nothing new. It never says Failed for transactions that mined.
- Sourcify's "Cannot fetch bytecode" right after a deploy is now `pending`, never `failed`. The background check resubmits up to 3 times, 10s apart.
- The check before signing ("Checking on Celo…") gives up after 30s and offers Try again. In a Playwright repro, viem's own timeout did work: an RPC that never answers fails each call after about 41s (4 tries of 10s), and the opcode probe then moves on to the next call. So the live-test stall was most likely the harness's Node proxy for every RPC request plus those long retries. That isn't proven.
- **Still to check with MetaMask in a real browser:** one upgrade from the modal, the two new states above, and how forno answers a read at a block it doesn't have yet.

**Live test, on Celo Sepolia, with your own wallet and test CELO (about 10 minutes):**
1. Run the migration. Create a project with a small contract that holds G$, for example "a G$ savings jar where people deposit and withdraw". Let it build.
2. Click Deploy. In the modal set "Can be changed later" to Turn on. It should say the contracts aren't ready; click "Ask the builder to convert them" and wait for the build.
3. Deploy again. Expect two wallet confirmations per contract. Note the address. Check the chip: if it stays "Not verified yet", open the deployment's `verifyDetail` and record what Sourcify said.
4. In the app, claim test G$ and deposit some. Note the balance.
5. On Blockscout (or Celoscan), open the address. Record whether it shows as a proxy and what the code tab shows.
6. Ask the builder: "add a function that shows the total number of deposits". Expect the chat to say "Upgrade", not "Deploy again", with no "new contract" warning.
7. Upgrade. Expect two confirmations and the same address. Check your deposit and the G$ balance are still there, and the new feature works.
8. Publish. Expect "This contract can be changed" in the bar at the top of the published app. Use it there.
9. Refusal test: ask the builder "rename the deposits variable and change its type to uint128". If it pushes back, that's the agent's check doing its job. To see the deploy refusal, use Revert to go back to the version before step 6's change, then Deploy. If step 6 added a stored variable, expect "We can't upgrade this safely" with nothing sent to your wallet, and "Deploy as a new contract" should show the normal replaces notice. If it added no stored variable, the revert is a safe upgrade and goes through.
10. Attacker test: from a second wallet on the explorer, try `upgradeAndCall` on the ProxyAdmin. Expect a revert.
11. Lock: on the success screen use "Lock it so it can never change". Change the contract and try to upgrade. Expect a refusal saying it was locked. Publish again and the label should go.

**Worth recording:** whether Magic email wallets handle a transaction with `to` set (the first such thing GoodBuild sends from them besides the faucet), the real fees, and whether Sourcify matches both contracts.

### M5 gaps
**Wrong today:**
- The deploy success screen says addresses are in the Contract tab, but that tab doesn't show them.
- The ABI interaction panel (CONTRACTS_AND_DEPLOYMENT.md §5) isn't built.
- There's no deployment history in the UI (which version is active, older addresses).

**Built, not tested live:** MetaMask on the production site (it worked on a local build), WalletConnect, MiniPay, a multi-contract deploy, the `paris` rebuild, the test G$ faucet button, a transaction through a published app, and more than one build at a time.

**Left for later on purpose:** Celoscan verification (Sourcify works), paying fees in stablecoins, sponsored gas, a fee estimate that's only exact for the first argument-free contract, and mainnet.

**Launch and operations:**
- Auto-deploy runs the checks first and images can be rolled back (D45). There's no staging. The owner still has to turn on the branch rule and test a rollback once (`DEPLOY.md`).
- Backups live on the same server.
- The preview depends on CodeSandbox, which sometimes fails until Try again (Q36).
- New email wallets start with no CELO, so a newcomer has to find the faucet (Q12).
- The landing page shows sample metrics.
- `/terms` and `/privacy` are unreviewed drafts, and `NEXT_PUBLIC_CONTACT_EMAIL` isn't set.

## Done (all on `main`)
| Milestone | Commit | Notes |
|---|---|---|
| M1 Scaffold + landing | 37a5941 … 7e85449 | Tailwind v4 tokens (P6), self-hosted fonts (P7), hero uses `hero-b.jpg` with float/glow/tilt |
| M2 Auth + gating (Privy then; Magic since D22 on `m5-deploy`) | f1122d8 | Own SIWE session (P9), Drizzle + PGlite dev DB (P8), geo-block 451 |
| M3 Logged-in home | 37f17b1, 36307f4 | Contract-type tiles on cards; credits pill says "Testnet beta · free" until M6 |
| M4 Workspace + agent | 1d8d9bc | Vercel AI SDK (D14, D16, D18; LiteLLM removed), runner/checks/auto-fix/checkpoints, Sandpack (P12) |
| Pre-M5 fixes | 6efeeb9 | G$ = ERC-20 guardrails (D15), custom errors only, deduped summary, auto-fix step rows |

The user approved M1–M4 and the pre-M5 fixes.

Agent harness (P17, branch `claude/agent-harness-a8a600`, stacked on the output-quality PR):
- asset uploads with palette and vision descriptions;
- `search_code`, `find_symbol` and ranged `read_file`;
- a file manifest and selective context;
- rolling conversation memory;
- file-naming rules;
- deeper design guides;
- a lucide icon check.

Live results are in [evals/HARNESS.md](evals/HARNESS.md). Run new evals with `scripts/eval-harness.mjs`.

## D18 (replace LiteLLM with the Vercel AI SDK): DONE
Implemented on branch `claude/vercel-ai-sdk-migration-46c76e`: `aiSdkClient()` and `withFallback()` in `src/server/agent/model.ts`, `runner.ts` unchanged, LiteLLM files and `pnpm llm` removed. `deepseek-flash` verified as a model ID in `@ai-sdk/deepseek`. The brief below is kept for reference.

Scope:
1. `pnpm add ai @ai-sdk/anthropic @ai-sdk/deepseek` and `pnpm remove openai`. Versions seen on 4 Nov 2026: ai 7.0.162, @ai-sdk/anthropic 4.0.96, @ai-sdk/deepseek 3.0.79.
2. Rewrite `src/server/agent/model.ts` as `aiSdkClient()`, **keeping the `ModelClient` interface** (`stream(req) -> AsyncIterable<ModelEvent>`, `ModelEvent` = text / tool_call / usage / done, `ModelUnavailableError`) so `runner.ts` doesn't change. Replace the `openai` type imports with local types of the same shape:
   - `ChatMessage`: OpenAI-style `system` / `user` / `assistant {content, tool_calls:[{id, type:"function", function:{name, arguments}}]}` / `tool {tool_call_id, content}` (what the runner already builds).
   - `ToolSpec`: `{type:"function", function:{name, description, parameters}}` (`demo-model.ts` reads `t.function.name`).
3. Inside the client, convert to AI SDK v7 shapes:
   - System message: pass it as `system`, or as a `{role:"system"}` message with `allowSystemInMessages: true` (the default rejects system messages in `messages`).
   - Assistant tool calls become `{type:"tool-call", toolCallId, toolName, input}` parts (parse `arguments` JSON). Tool results become `{role:"tool", content:[{type:"tool-result", toolCallId, toolName, output:{type:"text", value}}]}` (look up `toolName` from the matching call).
   - Tools: `tool({ description, inputSchema: jsonSchema(parameters) })` with **no `execute`**, so the SDK returns the calls and the runner keeps doing the edits. streamText's default stop condition is one step, which is what we want.
   - Call `streamText({ model, system, messages, tools, maxOutputTokens: req.maxTokens, maxRetries: 1, abortSignal: req.signal })` and iterate `fullStream`:
     - `text-delta` (`part.text`) becomes `text`
     - `tool-call` (`toolCallId`, `toolName`, `input`) becomes `tool_call` with `arguments: JSON.stringify(input)`
     - `finish-step` (`usage.inputTokens`, `usage.outputTokens`, `usage.inputTokenDetails.cacheReadTokens`, `response.modelId`, `response.id`) becomes `usage`, with a unique `callId` (response id, or a generated id if missing)
     - `finish` becomes `done`, and `error` is thrown and mapped
   - Models: strong is `anthropic("claude-sonnet-5-5")`, cheap is `deepseek("deepseek-flash")`. **UNVERIFIED:** check that `@ai-sdk/deepseek` accepts `deepseek-flash` as a model ID, and what model name it reports back, so `model-pricing.ts` matches it.
   - Keep Anthropic prompt caching on the system prompt (`providerOptions.anthropic.cacheControl`), so cache-read pricing applies.
4. Fallback wrapper `withFallback(strong, cheap)`: a strong call that throws **before emitting any event** is retried once on cheap. Errors after output has streamed are rethrown, not replayed. Cheap-tier calls don't fall back.
5. Error mapping (`ModelUnavailableError`, plain words): a missing or invalid key (`LoadAPIKeyError`, `APICallError` with status 401 or 403) names `ANTHROPIC_API_KEY` or `DEEPSEEK_API_KEY` in `.env.local` and says to restart `pnpm dev`. Network and 5xx errors say the provider is unreachable. Drop every `pnpm llm` mention, including `runner.test.ts:227`.
6. Billing: the usage event still goes through `recordUsage` and `costMicro` / `chargedMicro` (cost + 25%, D13). Update the comments in `src/config/model-pricing.ts` that mention LiteLLM.
7. `src/server/agent/index.ts`: `demoModel()` when `GOODBUILD_DEMO_MODEL=1`, otherwise `withFallback(aiSdkClient("strong"), aiSdkClient("cheap"))` or equivalent.
8. Tests: rewrite `model.test.ts` with the mock models from `ai/test` (`MockLanguageModelV2` or the current equivalent, plus `simulateReadableStream`). Cover the text and tool-call mapping, usage and callId, message conversion (tool results round-trip), fallback before output, no fallback after output, and the key-error message.
9. Delete `litellm/`, `scripts/llm-proxy.sh` and the `llm` script in package.json. Remove `LITELLM_*` from `.env.example` (keep `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, `GOODBUILD_DEMO_MODEL`).
10. Docs: README "AI builds" (no pip or proxy, just keys plus `pnpm dev`), AI_AGENT.md "Implementation (M4)" models line, ARCHITECTURE.md Models row and diagram, CREDITS.md §4 (option B now lives in our code), the Q34 note in OPEN_QUESTIONS.md, and the M4 row in this file.
11. `pnpm check` green, then commit (`D18: Vercel AI SDK replaces the LiteLLM proxy`) and push.

## M5 (compile + wallet-signed deploy): built on branch `m5-deploy`, awaiting review
Not merged. Code lives in its own modules so it doesn't collide with workspace work on `main`: `src/lib/deploy/`, `src/server/deploy/`, `src/components/deploy/`, `src/server/db/deploy-schema.ts`, and `src/app/api/projects/[id]/deploy*`.

What exists:
- **Deploy manifest (D23)**: the agent writes `contracts/deploy.json` (constructor args by parameter name, refs `${Name.address}`, `${GOODDOLLAR}`, `${DEPLOYER}`). `checkContracts` validates it in the normal auto-fix loop; `planManifest` sorts it topologically and fails on a cycle.
- **Compile for deploy** (`src/server/deploy/compile.ts`): cancun by default; `paris` fallback (D17) first with the current OpenZeppelin, then with the pinned **5.1.0** (`@openzeppelin/contracts-paris`, the newest 5.x without MCOPY) if a dependency needs Cancun. Returns bytecode, ABI and a Sourcify-ready standard JSON.
- **Simulation** (`src/lib/deploy/simulate.ts`): scans runtime code for post-Paris opcodes and asks the chain whether each exists (an `eth_call` with a state override), then `eth_estimateGas` on the creation. An opcode failure shows "Rebuild for older Celo", which re-runs prepare with `paris`.
- **Deploy run** (`src/lib/deploy/run.ts`): one wallet signature per contract in order, references filled from real addresses. Partial failure keeps finished contracts and "Try again" resumes: it never re-signs a finished contract, and a transaction already sent is picked up again rather than sent twice. Sent transactions are also kept in the browser (`src/lib/deploy/pending.ts`), so a reload or closed modal picks them up too. On another device they aren't known, and that deploy creates a new contract.
- **Reuse rule:** a contract counts as already deployed only for the same `.sol` sources, `contracts/deploy.json` and EVM target (`sourceKey`). When nothing is left to sign, the modal shows the live addresses.
- **Server record** (`recordDeployment`): reads the receipt and transaction itself (sender must be the session wallet, creation input must start with GoodBuild's compiled bytecode), then writes the `deployments` row (migration `0004_m5_deployments`) and the addresses into `src/contracts/<Name>.ts`. Rebuilds and reverts re-apply those addresses.
- **After a deploy:** the preview remounts when an address lands (`contractAddressKey`), the chat gets a "live at" note, and every later turn tells the agent what is deployed (`deploymentsBlock`). If no page reads any `<Name>Address`, a wiring turn is queued automatically (`contractsToWire`). A rebuild that changes a contract's ABI drops its old address until it is deployed again; a revert doesn't apply that check yet.
- **Verification**: Sourcify v2 (both Celo chains are in its live chain list), polled after the response; Celoscan later.
- **Deploy modal** per DESIGN_SYSTEM §4 (preview states at `/dev/preview?deploy=ready|replace|signing|second|opcode|failed|manifest|done`).
- **Test G$** (`scripts/solidity/goodbuild/TestGoodDollar.sol`, 18 decimals, ERC-677 `transferAndCall`, 1,000 per wallet per day faucet) plus `pnpm deploy:test-gd`.

**Needs you (nothing below could be done from this session):**
1. Open `/dev/test-gd` in development and deploy from your wallet (D24; get testnet CELO from the Celo Sepolia faucet), then set `NEXT_PUBLIC_TEST_GD_ADDRESS`. `pnpm deploy:test-gd` also works. Until then testnet deploys that use `${GOODDOLLAR}` stop with "no test G$ yet".
2. Magic dashboard: create the app, set `NEXT_PUBLIC_MAGIC_PUBLISHABLE_KEY` and `MAGIC_SECRET_KEY`, and allow `https://forno.celo.org` and `https://forno.celo-sepolia.celo-testnet.org` in its content security policy.
3. One real end-to-end deploy (email wallet, then MetaMask) on Sepolia. **Not verified live yet:** Magic's Celo Sepolia behaviour and confirmation UI, WalletConnect/MiniPay connection, whether Celo's RPC accepts state overrides (if not, only the creation estimate runs), and a real Sourcify match.

Known gaps: the fee estimate is exact for the first argument-free contract and scaled by size for the rest; mainnet deploys stay behind the runtime mainnet switch (D50, off by default; this line used to name `NEXT_PUBLIC_ENABLE_MAINNET`, which no longer exists).

`main` (through the background runner, P18) is merged into this branch. The M5 migration is now `0004`, after main's `0003`. A local `.data/` database that ran the old M5 `0003` needs resetting: it would try to create `deployments` again.

## Publish (P19), landing sections, /docs and preview pop-out
Publish code lives in `src/server/publish/`, `src/server/db/publish-schema.ts` (migration `0005`), `src/proxy.ts`, `src/lib/published-host.ts`, `src/app/published-app/` and `src/components/workspace/publish-modal.tsx`.

**Verified on a production build (5 Nov 2026), on `<slug>.localhost`, with a demo tip jar and no contract deployed:**
- API: publish (4s), update, unpublish (app returns 404), reserved and taken slugs refused, 451 on a blocked region.
- Isolation: no main API or `/home` on an app host, a session cookie gets nothing there, and the main host can't reach `/published-app`. Published apps are same-site with the main site, so the browser does send the session cookie on their requests to it. What protects the API is `isForeignWrite` in `src/proxy.ts`, which returns 403 for writes from another site or subdomain, plus CORS for reads. Before that check, a text/plain POST from an app host created a project as the signed-in user (reproduced on the server, 201).
- Browser: the app runs under its CSP with the demo notice, the modal publishes and unpublishes, and the pop-out preview loads.
- Sign-in with `__Host-` cookies, using an external wallet.

**To run it locally:** production mode with `PUBLISHED_APPS_DOMAIN=localhost`, `ALLOW_PGLITE=true`, `SESSION_SECRET` and `APP_DOMAIN`.

**Verified with a real deploy (5 Nov 2026):** a throwaway wallet deployed `TipJar` on Celo Sepolia at `0xAC81a96393eF4306E3885aC7868EBd6a0aAa7BEA` through the deploy modal on a production build on Postgres, with an exact Sourcify match. The preview went live with no reload, the chat got its "live at" note, and "Publish app" on the success screen published it with the address baked in and no demo notice. The test signer stood in for a browser wallet, so MetaMask's own UI wasn't part of this.

**Not verified:**
- A contract deploy from a Magic email wallet.
- A real host: `*.goodbuildit.xyz` needs wildcard DNS. Q16 and Q31 stay open.

**Running now (D27):** live at https://goodbuildit.xyz on one VPS, see [DEPLOY.md](DEPLOY.md). Tested live on 5 Nov 2026: a real AI build, a Celo Sepolia deploy with a Sourcify match, publishing, the firewall, and the workspace and preview in a browser. A test signer stood in for the wallet. Email sign-in with Magic works live (the owner signed in on 5 Nov 2026). Not tested live: a deploy from an email wallet (the first attempt had no CELO), and more than one build at a time. The rest of this section describes the Vercel and Railway setup (D26), which is on hold.

**Hosting (D26, amends D25):** Vercel serves pages and forwards `/api/*`, `/a/*` and published apps to Railway, which runs the `Dockerfile`, with Postgres alongside.

| | Vercel (edge) | Railway (backend) |
|---|---|---|
| Required | `BACKEND_ORIGIN`, `EDGE_SECRET`, `DATABASE_URL` (public), `DATABASE_POOL_MAX=2`, `SESSION_SECRET`, `APP_DOMAIN`, `PUBLISHED_APPS_DOMAIN` | `EDGE_SECRET`, `DATABASE_URL`, `SESSION_SECRET`, `APP_DOMAIN`, `PUBLISHED_APPS_DOMAIN`, `MAGIC_SECRET_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, `NEXT_PUBLIC_TEST_GD_ADDRESS` |
| Build-time | every `NEXT_PUBLIC_*` value | the same, as Docker build arguments |

- `APP_DOMAIN=goodbuildit.xyz` and `PUBLISHED_APPS_DOMAIN=goodbuildit.xyz` on both, with the same `SESSION_SECRET`.
- Trial: one Railway service, using the inline worker. After upgrading: add a `pnpm worker` service and set `GOODBUILD_INLINE_WORKER=0` on web.
- Migrations: `pnpm db:migrate` before each deploy.
- `*.goodbuildit.xyz` needs Vercel's nameservers.
- Serverless and `output: standalone` can't compile contracts, because solc, OpenZeppelin imports and contract tests run in child processes that read `node_modules` directly. That's why this work is on Railway.
- Rehearsed locally (5 Nov 2026): the backend image capped at 1 GB behind a separate edge server. Sign-in, pages, compiling, publishing, the app host, the 451, the secret check and turn events all worked through the edge. Peak memory was 657 MiB with a first publish and compiles running together, with no out-of-memory kill. A full AI turn with contract tests wasn't part of that, and Vercel's own forwarding is still to be checked on the first deploy.
- Checked locally with Docker (5 Nov 2026): migrations, web and worker as separate containers, compiling with OpenZeppelin, publishing and serving an app, and the worker claiming a job (it then stopped at the AI call, because that test had no keys). Not yet run on Railway or Fly.
- Serverless and `output: standalone` can't compile contracts, because solc, OpenZeppelin imports and contract tests run in child processes that read `node_modules` directly.

**Publish's packages:** file tracing skips `node_modules` and pnpm's symlinks, so `pnpm build` first packs the runtime packages and Tailwind's stylesheets into `publish-runtime.pack.gz` (`scripts/build-publish-runtime.mjs`, about 22 MB), and the first publish unpacks it to the temp folder (`src/server/publish/runtime.ts`). Checked with `NEXT_OUTPUT=standalone pnpm build`, run outside the repo on Postgres. `PGlite` doesn't start in standalone output, and production doesn't use it. Don't set `HOSTNAME` to `127.0.0.1` on a standalone server: the route then sees the wrong Host and refuses to serve apps (`0.0.0.0` is fine).

**Other gaps:** `/terms` and `/privacy` are drafts that no lawyer has reviewed, and legal pages and `/report` need `NEXT_PUBLIC_CONTACT_EMAIL`. `scripts/takedown.mjs` takes a published app down. The Unpublish button uses `window.confirm`, which blocks browser automation. A self-reload of `/home` and the workspace under `next dev` was reported by the session that built this, and didn't reproduce here over 30s on each page without a Magic key.

Then M6 (credits, D13: USD primary, cost + 25%; usage is already recorded in `usage_events`). **Top-ups (D21) are designed in [TOPUPS.md](TOPUPS.md), waiting for your review: no code until then.**

## Credits v2 (D56, 8-9 Nov 2026)
Credits are bought with G$ against server-signed quotes; the contract has a fixed 10,000,000 supply and an admin who can withdraw. Code: `contracts/GoodBuildCredits.sol`, `src/server/credits/quote.ts`, `src/app/api/credits/quote`, `src/components/credits/add-credits.tsx`. **Contract deployed** at `0x800a4cb107f788fece1e7fa73aeeec1bce7e8c2f` (block 82304791); after this PR is live, set the two `CREDITS_*_42220` env vars (see DEPLOY.md). The templates gallery is not built (its session stopped at a usage limit, branch `claude/templates-gallery-d7e5db`).

## Open questions worth reading
Q36 (preview depends on CodeSandbox and the Tailwind CDN), Q37 (chat width), Q38 (read-only code tab), Q40 (top-ups) and Q41 (Magic) in OPEN_QUESTIONS.md. Q39 is resolved (D23).

## Test wallet
Throwaway wallet for live deploy tests, kept on purpose: `0x80fB54faA246dd4E75A000D88eC9BF2aBD7407AD` on Celo Sepolia (about 0.97 test CELO on 5 Nov 2026). Its key is in `.data/throwaway-wallet.key` in the `landing-publish` worktree (gitignored). Never use it on mainnet or for anything of value.

## Working conventions used so far
- Post a short plan before each milestone; commit after each; stop when the user asks for a review.
- `pnpm check` (lint, typecheck, tests, build) must pass before every commit.
- The user's preference: **never use em dashes** in any writing (docs, UI copy, commit messages).
- Commit trailers used so far: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Testing without real accounts
- `GOODBUILD_DEMO_MODEL=1` asks plan-first questions, then replays a scripted G$ tip-jar build, or a one-page site for a website prompt (development only).
- `node scripts/demo-session.mjs [--seed]` signs in a throwaway wallet against a running server and prints the session cookie, so you can test without Magic.
- `pnpm smoke:auth` runs 14 end-to-end sign-in checks against a running server (`BASE_URL`).
- Production-mode local runs need `SESSION_SECRET`, `APP_DOMAIN` and `ALLOW_PGLITE=true` (or a `DATABASE_URL`).

## Gotchas found the hard way
- `pnpm build` failing with "binding to a port: Operation not permitted" in the PostCSS (Tailwind) loader: measured on 5 Nov 2026, the cause was a stale `.next` left by `next dev` in the same folder, not the code or the sandbox. Move `.next` aside and the build passes. Stop the dev server first.
- Background turns (P18): the worker is a `globalThis` singleton started from `src/instrumentation.ts`, and hot reload doesn't replace it. Restart `pnpm dev` after changing `src/server/agent/runner.ts` or `src/server/jobs/`, and after any migration.
- Next 16: GET route handlers are prerendered unless they call `await connection()` (outside `try`). The SIWE nonce route relies on this.
- PGlite and solc must stay in `serverExternalPackages` (next.config.ts); bundling PGlite breaks restarts on an existing `.data/` database.
- Sandpack injects unlayered CSS that beats Tailwind's layered utilities, so its layout overrides live in plain CSS in `globals.css` (`.gb-sp-section`, `.gb-sandpack`).
- The `@tailwindcss/browser` CDN and CodeSandbox's bundler are unreachable from sandboxed environments, so the live preview can only be checked in a normal browser.

## Ambassador earnings and payout requests (20 Nov 2026)
Implementation on `codex/ambassador-payouts`: `/home/referrals`, `/home/referrals/admin` (ADMIN_WALLETS), and `/api/ambassador` plus `/api/ambassador/admin`. Migration 0034 adds earnings, requests and audit records. Set `AMBASSADOR_START` to the launch UTC timestamp and `AMBASSADOR_PAYOUT_WALLETS` to comma-separated approved Celo G$ sender addresses. Missing launch disables new earnings. No retroactive awards: attribution must follow launch, identity must not have been recorded before attribution. 5,000 G$ per qualifying identity; 25,000 minimum; requests reserve the full balance, one open request per account. Admin starts processing, manually transfers exact G$, then confirms its hash; receipt matching uses live token decimals and 30 blocks. Reconciliation requires an explicit reason before releasing any request back for review. Dashboard refresh retries missing earnings using stored confirmed voters and fresh chain checks. Credits remain independent. No payout keys, automated transfers or contract deployment. Live wallet payout and browser walkthrough still needed before launch.
