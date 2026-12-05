# Partners

## Jara: airtime for G$ (D198)
Jara (https://usejara.xyz, code https://github.com/Calebux/jara) buys Nigerian airtime with G$. Its partner API is
proposed in [Calebux/jara#6](https://github.com/Calebux/jara/pull/6) (their doc: `docs/partner-airtime.md`, read on branch `goodbuild-partner-airtime`; the PR was still open when D203 was written).

- **Our client:** `src/server/partners/jara.ts` (`quoteAirtime`, `confirmAirtime`, `airtimeStatus`, `isFinal`), tests in `jara.test.ts`.
- **Flow:** quote (phone, naira, the user's wallet) → the user's own wallet sends exactly `gdWei` G$ to `payTo` → confirm with the tx hash → poll status until `done` or `refunded`. GoodBuild never holds the money; Jara refunds a failed purchase to the paying wallet.
- **Env (server only, read at runtime):** `JARA_PARTNER_KEY` (Jara sends it privately; they store only its SHA-256 hash in their `PARTNER_KEYS`), `JARA_BASE_URL` (default `https://usejara.xyz`), optional `JARA_PARTNER=off` to hide airtime while keeping the key.
- **In the app (D203):** the cash-out sheet's "Buy airtime" step and `/api/airtime/{quote,confirm,status}`. Code: `src/components/daily/airtime.tsx`, `src/app/api/airtime/`, `src/lib/airtime.ts`. Preview every state: `/dev/preview?airtime=form|other|not-enough|paying|wallet|sending|done|refunding|refunded|expired|failed`.

### Setup steps (turn airtime on)
1. Jara merges #6, sets `PARTNER_KEYS=goodbuild:<sha256 of our key>` on their server and restarts.
2. On our server run `deploy/set-secrets.sh` and paste `JARA_PARTNER_KEY` when asked (it is hidden, written to `.env.production`, and web restarts once).
3. Open the cash-out sheet while signed in: "Buy airtime" should be there. Buy ₦100 of airtime to your own number.
4. To switch it off without deleting the key: set `JARA_PARTNER=off` in `.env.production` and restart web.
- **Jara's side:** merge #6, set `PARTNER_KEYS=goodbuild:<sha256 of the key>`, optionally `PARTNER_DAILY_NGN` (default ₦200,000 a day across our orders), and keep bills live.
- **Not verified:** the API on Jara's production server (it exists only in the PR until they merge and deploy it), and a real purchase on Celo.

## Partner integration pages
Per-partner pages for the partners' engineers (what we call, what they expose, auth, shapes, errors, tests): [partners/README.md](partners/README.md).

## GoodCash: cash out G$ to a Nigerian bank (D179, D210)
- **What:** GoodCash (open source, `github.com/OtowoSamuel/goodcash`, partner docs in `docs/partners/`) converts the G$ itself. The person's own wallet signs ONE `G$.transferAndCall(GoodCashRouterV2, amount, data)` on Celo; the router swaps and pays the bank, and any surplus goes back. GoodCash checks the person is GoodDollar-verified (`not_verified`).
- **Where we use it:** ambassador payouts (D179, Referrals page) and the 28-day streak's cash-out sheet (D210, the default; `CASHOUT_PROVIDER=paycrest` switches the streak back to the Paycrest path). One client, `src/server/goodcash/client.ts`; one transaction check, `checkCashOutTx`.
- **Env (server only):** `GOODCASH_SECRET_KEY` (`gc_sk_live_`/`gc_sk_test_`), `GOODCASH_PUBLISHABLE_KEY`, `GOODCASH_WEBHOOK_SECRET` (optional: status is also asked from GoodCash), `CASHOUT_PROVIDER` (`goodcash` default | `paycrest`).
- **Fees (FEES.md):** GoodDollar's 10% exit contribution, GoodCash 1%, our optional app fee (0), about $0.02 bank fee, a network fee in CELO. Fees plus ours are capped at 5%. The fee shown must equal the fee charged: we show `quote.fees` and send the quote's `feePercent` as `feePercentShown` (`fee_mismatch` otherwise). Minimum about 5,050 G$ (`quote.minimumG`, `/v1/limits`).
- **Attribution:** the docs ask for none (README, FEES.md, go-live.md), so the app never names GoodCash; fee lines use our own names by `type`.
- **Test mode:** test keys never move money; `POST /v1/cashouts` returns a transaction that cannot succeed, so the sheet never asks the wallet with a test key. Test banks `TESTBANKA`/`TESTBANKB`; account numbers `0000000001` (failed), `…02` (refunded), `…03` (stuck), `…09` (name check fails).
- **Go-live checklist (theirs):** a signed agreement, allowlisted origins, a live webhook that verifies the raw body, and one small live cash out with a real bank account. Ours: the same last step before announcing.
- **Errors we map to our own words:** `not_verified`, `verification_unavailable`, `amount_too_small`, `amount_too_large`, `insufficient_balance`, `fee_mismatch`, `price_unavailable`, `cashout_paused`, `bank_account_not_found`, `needs_network_fee`, `rate_limited`, `idempotency_*`, `transaction_mismatch`.
