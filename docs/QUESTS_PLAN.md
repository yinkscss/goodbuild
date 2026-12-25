# The pool of 50 quests: plan (D253)

Written 21 Dec 2026. Pitch page: https://claude.ai/artifact/DU9W5kU9Weum92snpgDdNM (types and quests in its arrays T and P).

## What stays the same
- 28 days, the same streak and the same pay (N250, then N50 more a day, up to N500). Nobody restarts.
- One transaction a day through `GoodBuildDaily`, and the same payout code.

## What changes
- Each person gets a random quest every day from a pool of 50.
- Their day number sets the type:

| Day | Type | What it asks |
|---|---|---|
| 1, 8, 15, 22 | Ship | a working app |
| 2, 9, 16, 23 | Own | an NFT (membership pass, ticket, badge) |
| 3, 10, 17, 24 | Play | a G$ game |
| 4, 11, 18, 25 | Move | an app with smooth animation that passes the phone speed check |
| 5, 12, 19, 26 | Connect | call a contract another builder deployed |
| 6, 13, 20, 27 | Grow | real verified users: 3, 5, 8, 10 by week |
| 7, 14, 21 | Show | showcase votes 3, 5, 8, then mint a badge NFT |
| 28 | Launch | quest no. 50: 20 verified votes |

- 7 quests per type, 49 in all, plus launch day.
- Never the same quest twice for one person.
- The draw is made once per person per day and stored.

**Status, 24 Dec 2026 (D265):** the pool is live in code: 7 quest apps per type plus launch day, products 29 to 78. The tip jar and class poll are out of the draw. Still open: Move's phone speed check, Connect's cross-builder check and Show's votes as conditions for a day (steps 4, 6, 7). Today a day counts when its app is built.

## Steps
1. **Done in this PR: the draw and the fallback.** Until a type has quests of its own, it draws from the 28 live products: apps for Ship, games for Play, NFT apps for Own, anything unused for the rest. A day started before the switch keeps its product.
2. **Quests as data.** A quest has an id, a type, a title, a product or prompt, a check type and a target. The draw picks a ready quest first and falls back to step 1. The day's transaction then has to carry the person's day number (1 to 28) instead of the product's, so `completeDay` checks the stored draw instead of `build.day`. This is the one change to the counting path, so it needs its own tests.
3. **Own first:** a membership pass NFT on the `nft` template (`contract-templates.ts`). The art comes from Codex image generation (gpt image), never drawn in code. The six finished pieces are in `.pitch/nft/`. The app draws each holder's name, number and wallet on top.
4. **Connect:** the builder's verified wallet calls a contract another builder deployed through GoodBuild. Each pair counts once a day. Check: `cross-builder-call`, read from Celo mainnet.
5. **Grow:** `verified-unique-callers`. Callers must be GoodDollar face-verified, not the builder, and are counted by GoodID root (`getWhitelistedRoot`), so one person on two wallets counts once.
6. **Show:** `showcase-votes` from verified people, then a badge NFT mint.
7. **Move:** `perf-pass`, the existing performance check at 360 px.
8. **Pay only after the check:** Connect, Grow, Show and launch days pay only once their check passes (about 45% of the money). The streak counts when the day is built; the pay waits for the check.

## One GoodBuild pass, for using each other's apps
- A Magic email wallet belongs to the Magic app that made it (D35, D234), so the same email inside a builder's app would get a new wallet with no face check and no G$.
- Every published app gets a platform-owned "Continue with GoodBuild" button in `src/lib/goodbuild/`, next to MiniPay, MetaMask and WalletConnect (D36).
- It opens a GoodBuild pay screen on goodbuildit.xyz (our code only). The person signs with their GoodBuild wallet, which is verified and holds their G$. The screen says in plain words what they are paying or doing, then sends the tx hash back to the app (postMessage to the opener, origin checked).
- Safety: only contracts deployed through GoodBuild, a G$ limit per tap, no unlimited approvals, and the screen shows the app name and the builder.
- Fees: the D157 gas wallet covers verified people's app taps, with a daily cap per GoodID root.
- UNVERIFIED: whether Magic can allowlist wildcard subdomains. If yes, sign-in could run inside the app, but the pay screen stays the safe default.

## Public board
- Each builder's page shows their 28 days as a grid, badges, real users, builders used, G$ moved and verified votes.
- The leaderboard is ranked by real users, not taps.

## Open questions for Daniel
- The tip jar and class poll are still in the fallback pool. They go once enough new quests are live, so nobody near day 28 is left with nothing to draw.

## Every tap counts: GoodBuildTap (D256)
- Every tap in a GoodBuild app goes through `contracts/GoodBuildTap.sol`, so it is the person's own transaction to our registered address (owner's rule, 21 Dec 2026).
- **Before mainnet:** run one real tap on Sepolia. Ask the S5 organisers whether a tap sent to it counts (UNVERIFIED).
- **Templates and AI rules (next PR):** apps take the tap address as a constructor argument, a new `${TAP}` manifest reference next to `${GOODDOLLAR}`, so each chain gets its own address. `withConstructorArgs` in `service.ts` must allow it. Apps inherit `ERC2771Context` and use `_msgSender()`. OpenZeppelin is pinned at 5.1.0, which already fixes the Multicall plus ERC-2771 spoofing bug. A build check still flags `Multicall` in apps that trust tap.
- **App writes:** the generated ABI modules and the write helper send every write through tap automatically.
- **Pointer masters:** the four deployed today (D254) don't trust tap. They need new versions before those days count, which costs CELO.
- **Known gap:** paying in G$ needs an `approve`, and that transaction goes to the G$ token, not to us. Options: accept it, pay with CELO through tap, or use `permit` if G$ on Celo supports it (UNVERIFIED).
