# The daily build: plan (D196)

Written 4 Dec 2026. Mock: https://claude.ai/artifact/X3KCWVJSszB4PB7jLUArQD. Decisions: D195 (phone header, PR #216), D196.

## Goal
Bring verified people back every day to ship one finished product on Celo with one tap, and pay them a little G$ for it. Each day leaves a real, deployed app or game, plus user-signed transactions to GoodBuild's registered addresses for the S5 dashboard.

## The flow
1. **Join:** GoodDollar face verification and the existing sign-up steps (D168). Only verified people can join.
2. **Each day:** the day's product is shown with a live preview. Highlighted parts are short prompts the person can change.
3. **One tap:**
   1. The AI edits only the changed parts' files.
   2. The checks run (type check, run check, acceptance flows, and the game check for games).
   3. If they fail, the unedited product is used.
   4. One transaction from the person's wallet deploys it and records the day.
   5. The server confirms that transaction on Celo, then pays the reward.
4. **After:** Share link, Add to showcase, and Cash out once the person passes the threshold.

## Products (28)
- **Mix:** 14 games and 14 apps, all new. The existing templates are not reused.
- **Quality bar:** each one is a product someone would keep using. That means a real visual identity, real copy, designed empty/loading/error states, phone first, and 60 fps for games.
- **Format:** a `DailyBuild` in `src/server/agent/daily-builds/<id>.ts`:
  - `files` written over the starter, like `GameTemplate.files`
  - `slots`: each with a label, a default and the files the AI may touch
  - `contract`: one of the 9 templates in `contract-templates.ts`, for apps
  - `acceptance` flows
  - a preview `thumbnail`
- **Who builds:** Codex (`gpt-6.2-sol`) writes the products in a separate worktree. Claude writes the briefs, reviews screenshots at 390 px and 1280 px, and sends fixes.
- **Pilot first:** 1 game and 1 app. The owner approves the pilot before the other 26 start.
- **Done means:** `pnpm typecheck`, `pnpm test:suite`, `pnpm test:games` and `pnpm test:performance` pass, the acceptance flows pass, and the screenshots pass review.

## On-chain
- **Daily contract:** a GoodBuild daily contract deploys the day's product and emits the check-in in the same transaction. It is the `GoodBuildClaims` pattern (D192) extended with the deploy, and it must be registered with the S5 organisers.
- **Rewards wallet:** `0x01AC17dE44222dF5ea96a7843a5f1dc800C7aE47`, key in `/opt/goodbuild-secrets/rewards_wallet_key`, the same pattern as the gas wallet. It sends G$ and the first-day CELO top-up. It needs CELO for gas too. Daily cap: TBD by the owner.
- **Back up the key:** the server backups don't include `/opt/goodbuild-secrets`. The owner keeps an offline copy.

## Rewards
- **Amount:** shown in G$ and worth a naira amount that grows daily. Owner's choice (4 Dec 2026): ₦250 on day 1, +₦50 a day, ₦500 a day from day 6.
- **UBI counts:** the person's UBI claim counts toward the amount, and the rewards wallet tops up the rest.
- **Rate:** live price, never hard-coded. At ₦0.153 per G$ (CoinGecko, 4 Dec 2026), ₦500 is about 3,260 G$.
- **Runway at that price:**
  - one person, 28 days of the ramp: about ₦13,250, of which about ₦12,700 (about 83,000 G$) comes from the rewards wallet
  - 200,000 G$ covers about 2.4 people for the full 28 days, or about 60 person-days at ₦500
- **Rules live in settings:** the amounts, ramp and cap are settings, not code.

## Cash out (Paycrest)
- **Tokens:** Paycrest takes USDT, USDC and cNGN on Celo, not G$. Its Celo network fee is 0.02 USDC (live `GET /v2/tokens?network=celo`, 4 Dec 2026). The per-corridor minimum is not published (UNVERIFIED).
- **Flow, non-custodial:**
  1. The server creates the order with the Paycrest API key, which stays server side.
  2. The person's wallet swaps G$ to USDC and sends exactly `amountToTransfer` to the order's `receiveAddress`.
  3. The `payment_order.validated` webhook confirms the payout.
- **Needs:**
  - the owner's Paycrest account approved for KYB (orders return 403 without it)
  - a G$ to USDC route with room for small sells (Mento limits since September: UNVERIFIED)
  - a threshold of ₦1,000, set above the minimum once it's known

## Airtime (Jara)
- People can spend their G$ on airtime through Jara, a partner. Their API, minimums and which tokens they take are not known yet (UNVERIFIED): ask Jara.

## Partners (docs at the end, with code references)
- **GoodDrops:** a second Magic sign-in with their publishable key (their `PARTNER_SHARED_LOGIN.md`).
- **Delulu:** Log in with Delulu. They use Privy and Web3Auth. Privy cross-app wallets need checking before we promise anything. Their code and brand may be used, per their CEO.

## Order of work
1. PR #216: phone header (in review).
2. Pilot of 2 products, owner review.
3. Daily contract and registration; reward schedule; rewards payouts; daily page and showcase.
4. The other 26 products.
5. Cash out with Paycrest.
6. Partner sign-in and docs.
