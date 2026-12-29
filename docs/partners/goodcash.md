# GoodCash: top-ups and cash out

For GoodCash's engineers. Shared sign-in has its own page: [goodcash-signin.md](goodcash-signin.md). GoodBuild uses GoodCash in two places, and there is one open question about FlowState voting at the end.

Code: `src/server/goodcash/client.ts` (API client), `src/server/goodcash/webhook.ts` (signature check), `src/app/api/goodcash/webhook/route.ts`, `src/lib/goodcash/cashout.ts` (transaction check), `src/server/ambassador/cashout.ts` (flow), `src/components/referral/cash-out.tsx` (signing). Decisions: D63, D81, D122, D179.

Scope note: the daily build's one-tap cash out (D201, `src/server/cashout/*`, `contracts/GoodBuildCashout.sol`) does **not** call GoodCash. It uses Paycrest and our own contract. Only the ambassador cash out and the top-ups use GoodCash.

## Auth
`Authorization: Bearer <key>` against `https://api.goodcash.xyz`.
- Top-ups: the publishable key (`gc_pk_test_` or `gc_pk_live_`), or the secret key when set. With only a publishable key we send `Origin` (`GOODCASH_ORIGIN`, default `https://<APP_DOMAIN>`), which you check against the registered sites.
- Cash out: the secret key only (`gc_sk_live_` or `gc_sk_test_`). Without it the feature hides itself.
- Env: `GOODCASH_PUBLISHABLE_KEY`, `GOODCASH_SECRET_KEY`, `GOODCASH_WEBHOOK_SECRET`, `GOODCASH_ORIGIN`, `GOODCASH_HOST_SIGNING`.

## What we call
Top-ups (naira in, G$ or CELO to the user's wallet):
- `GET /v1/topup/quote?amountNaira=&asset=g|celo&wallet=` returns `amountNaira`, `asset`, `mode`, `youGet {amount, minimum}`, `fees[]`, `minimumNaira`, `validForSeconds`. Our limits are ₦1,000 to ₦2,000,000.
- `GET /v1/topups/{id}` (`id` matches `tu_` plus 24 hex) returns `id`, `mode`, `status` (`awaiting_payment`, `paid_in`, `delivered`, `failed`, `expired`), `amountNaira`, `asset`, `wallet`, `txHash`.
- We read a 404 or 403 as "top-ups not switched on for this partner".

Cash out (G$ to a Nigerian bank), secret key:
- `GET /v1/limits` returns `minimumG`, `maximumG`, `feePercent`.
- `GET /v1/banks` returns `{ data: [{ code, name, popular? }] }`.
- `POST /v1/banks/verify` with `{ bankCode, accountNumber }` returns `{ accountName }`.
- `GET /v1/quote?amountG=` returns `amountG`, `receive {naira, minimumNaira}`, `feePercent`, `fees[]`, `minimumG`, `enough`, `nairaPerDollar`, `expiresAt`.
- `GET /v1/network-fee?wallet=` returns `feeCelo`, `needCelo`, `haveCelo`, `enough`.
- `POST /v1/cashouts` with `{ wallet, amountG, recipient {bankCode, accountNumber, accountName}, partnerRef, feePercentShown }` and an `Idempotency-Key` header. Returns the cash out plus `transaction` (`chainId`, `to`, `data`, `value`) and `order` (`router`, `payTo`, `payAmount`, `amountWei`, `minOut`, `validUntil`). Our timeout is 25 s.
- `POST /v1/cashouts/{id}/transaction` with `{ txHash }` reports the signed transaction.
- `GET /v1/cashouts/{id}` returns `id`, `mode`, `status`, `wallet`, `amountG`, `receive`, `txHash`, `paidAt`, `expiresAt`.
- Status values: `awaiting_signature`, `sent`, `processing`, `paid`, `failed`, `refunded`, `expired`.

## The transaction the wallet signs
One call from the user's own wallet: `G$.transferAndCall(router, amount, data)` on G$ `0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A` (Celo 42220). The router is GoodCashRouterV2 `0x546698368a246539Df5e641EdC2b79c5782ea359`, fixed in our code and never taken from your answer. `data` is `abi.encode(uint8 route, uint256 minOut, uint256 deadline, address payTo, uint256 payAmount, bytes32 ref)`.

Because your server chooses the order, `checkCashOutTx` refuses to ask a wallet to sign unless: chain is 42220; `to` is G$; `value` is zero (no CELO); the order's router and the call's router both equal ours; the amount is exactly what we asked for; route is 0 or 1; `payTo` and `payAmount` match the order; `payAmount` is positive and not above `minOut`; `minOut` matches the order; the deadline is in the future and no later than `validUntil` plus 1 s; and re-encoding the call gives identical bytes. If you change the router address, the data layout or these amount rules, our check will refuse every order, so tell us first.

## Webhook (you call us)
`POST /api/goodcash/webhook`. Header `GoodCash-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`, valid 5 minutes. Body `{ "type": "cashout.*", "mode": "live|test", "data": <cash out> }`. We handle `cashout.paid`, `.failed`, `.refunded`, `.expired`, `.delayed`; `cashout.test` and a mode that does not match our key are acknowledged and ignored. We answer 200 fast, 400 for a bad signature, and 500 when our database fails so you retry. Repeats are harmless. The webhook is optional: our page also asks you for the status.

## Errors
You return `{ "error": { "code", "message", "detail" } }`. For 4xx we show your `message` to the person (so write it for customers); for 5xx or no answer we show "Cashing out is busy right now". Your `code` is logged.

## Idempotency
`POST /v1/cashouts` carries our `Idempotency-Key` (8 to 48 characters: letters, digits, `_`, `-`) and a `partnerRef`. We block a new attempt for 20 minutes after an unsigned one (we assume your orders close after about 15 minutes, **to confirm**).

## Test steps
1. Get test keys from `https://pay.goodcash.xyz/docs/get-test-keys/`; register localhost and our site as allowed sites.
2. Ask for top-ups to be switched on for our partner account.
3. Top-up: request a quote, then a top-up, and check status reaches `delivered`.
4. Cash out: create, sign the one transaction, report the hash, watch `paid`. Also check a refund and an expiry.
5. Send a signed test event to the webhook.

## Open question: FlowState voting address
The 28-day build splits a person's FlowState points 50/50 between GoodBuildIt and GoodCash (D208). The GoodCash address from D158, `0xafdeebb89cda1669361117ea2eae3411f1228cb6` (FlowState project 194, Accepted), was **not an active recipient on the FlowState council on-chain as of 5 Dec 2026** (`recipients()` returned the zero account), so a vote naming it would revert. We therefore read the address only from the environment variable `FLOWSTATE_GOODCASH_RECIPIENT` (no default) and check `recipients()` on every plan. Without an active address the whole vote goes to GoodBuildIt. Please tell us which address FlowState will list, or confirm it has been added to the council. See [gooddollar-flowstate.md](gooddollar-flowstate.md).

## Not verified
Live keys end to end, a real cash out on mainnet, your webhook event shapes beyond what the code reads, and the account-name response shape (our code accepts a loose shape).

## Contacts
- GoodCash engineering: _(blank)_
- GoodBuild engineering: _(blank)_

**Update 7 Dec 2026 (D214):** GoodCash's recipient is now `0xfb5ded21c08c8cda342f212419c4904b59550599`, active on the council on-chain, and is the built-in default.
