# GoodBuild daily-build pilot

## Day 3 · Class Poll

A campus ballot for choosing where to hold a group read. The Celo deployment opens one seven-day poll in its constructor by creating a GoodPoll child and seeding ballot 1. A wallet can vote once. Visitors can follow the live tally without connecting, and voters review their choice before signing. The signed vote produces a stamped receipt with an explorer link. Returning wallets see their on-chain choice. The page shares its public URL and keeps results current through GoodBuild’s D159 hooks.

| Slot | Default | Edit scope |
| --- | --- | --- |
| Poll name | Class Poll | `src/poll/copy.ts` |
| Question | Where should we hold Saturday’s group read? | `src/poll/copy.ts`, `contracts/ClassPoll.sol` |
| Three choices | Main library, Faculty common room, Central courtyard | `src/poll/copy.ts` |
| Accent colour | `#20604b` | `src/styles.css` |

## Day 4 · After the Bell

An original brick breaker set on a ruled reading-room desk. Exam papers come in three layouts, reinforced papers take two hits, and the ball speeds up through a run. A hit streak raises the multiplier and stamps the desk. Extra Time widens the ruler and Carbon Copy adds a ball. Play works with touch, pointer, arrow keys or the onscreen direction controls. The arcade has a title menu, pause, a persistent mute toggle, a local personal best and the game kit’s wallet-backed class leaderboard.

| Slot | Default | Edit scope |
| --- | --- | --- |
| Game name | After the Bell | `src/play/identity.ts` |
| What to break | Exam papers | `src/play/desk.ts` |
| Accent colour | `#f6a65f` | `src/styles.css` |

## Checks

The automated tests assemble the Celo starter files, kits, template contracts and each product’s files, then run the repository’s app, contract, generated TypeScript and browser checks. The poll tests also validate the one-step deployment manifest, execute the Solidity ballot in a local EVM and run the deployed browser steps against a stateful Celo RPC fixture. The standard pre-deploy run check executes the local preview steps and marks the chain-dependent flows as skipped until there is a deployed ballot.

| Check | Result |
| --- | --- |
| `pnpm vitest run src/server/agent/daily-builds` | Passed all 8 tests across 2 files in 41.31 s in the isolated workspace. Both products passed `checkApp`, `checkContracts`, `typeCheck` and `runCheck`. |
| Acceptance and game checks | Both game flows passed. `menuIssues` and the game probe passed, including the browser wallet posting a score and the board displaying it. The poll’s preview and both deployed flows passed in their respective environments. The tally also picked up a second wallet’s fixture vote without a manual refresh. |
| Contract deployment and voting | The manifest planned one `ClassPoll` deployment. Both local EVM tests passed. The first confirmed a seeded ballot and the second rejected a duplicate vote and counted a separate wallet. |
| `pnpm lint src/server/agent/daily-builds` | Passed in the requested checkout. |
| `pnpm typecheck` | Passed in the isolated workspace. |
| Gameplay frame sample | 60 fps over one second of active play at 390 × 844 in headless Chromium, with a 16.8 ms 95th-percentile frame interval. |
| Screenshot capture | All six PNGs exist at the dimensions listed below. |

The inspected text and surface colour pairs measured 6.13:1 to 13.16:1 against a 4.5:1 target. Product controls have visible focus and a minimum 44 px target. The poll uses native radios and a native confirmation dialog. Reduced-motion mode suppresses the game’s shake, trails and particles and removes the poll’s stamp and result-bar animation.

## Screenshots

I inspected the title and ballot at both sizes and checked the PNG dimensions. The active game and confirmed vote use the 390 × 844 viewport.

| State | 390 × 844 | 1280 × 800 |
| --- | --- | --- |
| After the Bell title | [Phone](/private/tmp/claude-501/daily-screens/brick-breaker-390.png) | [Desktop](/private/tmp/claude-501/daily-screens/brick-breaker-1280.png) |
| After the Bell mid-play | [Phone](/private/tmp/claude-501/daily-screens/brick-breaker-390-playing.png) | |
| Class Poll before voting | [Phone](/private/tmp/claude-501/daily-screens/class-poll-390.png) | [Desktop](/private/tmp/claude-501/daily-screens/class-poll-1280.png) |
| Class Poll after voting | [Phone](/private/tmp/claude-501/daily-screens/class-poll-390-voted.png) | |

The game images show GoodBuild’s preview data notice. The poll receipt displays a stand-in transaction hash.

## Verification limits

The daily checkout’s dependency symlink points to a read-only sibling install. The direct Vitest command failed before collecting tests because Vite could not write `node_modules/.vite-temp`. The checkout also lacked local publish-runtime dependencies. I ran the exact test command in an isolated temporary workspace with the same source and installed publish dependencies. The available headless Chromium binary needed single-process flags because the macOS sandbox denied Mach port registration. All worktree edits are inside the requested folder.

Mainnet signing, real wallet switching, real chain indexing, and leaderboard persistence on the published data service require a deployed app. Physical-phone input, assistive-technology behavior and sustained frame rate remain unverified. The contract stores the choice but yields no receipt hash on reconnection. The transaction link is shown immediately after a confirmed vote. The independent advisor was unavailable because its CLI required sign-in.

I read the daily-build plan from the sibling GoodBuild checkout because the pilot worktree lacked that file. The pilot brief governed deliverables and edit scope.
