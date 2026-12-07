# Jara: airtime for G$

For Jara's engineers. GoodBuild calls your partner API so a signed-in GoodBuild user can pay for Nigerian airtime with G$ from their own wallet. Our client is `src/server/partners/jara.ts`; the routes that use it are `src/app/api/airtime/{quote,confirm,status}`. Decisions: D198, D203.

## Status
Our key is registered. The first live order failed because we paid it with a plain G$ transfer; Jara matched it by hand. Since D215 (7 Dec 2026) every order is paid through `JaraPartnerPay` as Jara's `docs/partner-airtime.md` (Calebux/jara PR 8) requires.

## Flow
1. We call **quote** with the phone, naira amount and the user's wallet (the payer). Jara returns `payContract` and `orderRef`.
2. We refuse the quote unless `payContract` is our pinned JaraPartnerPay (`0xc454fB9fe5Cb627b7970a93E8BDE58A5461CB378`) and `orderRef` is `keccak256` of the order id. We don't forward Jara's `calls`; the browser builds the same two:
   - `approve(payContract, gdWei)` on G$ (skipped when the allowance already covers it), waited for until mined;
   - `JaraPartnerPay.pay(orderRef, gdWei)`. The G$ goes straight to Jara's treasury. GoodBuild never touches the money.
3. We call **confirm** with the order id and the **pay** transaction's hash. A plain transfer or the approve hash gets a 400.
4. We poll **status** until `done`, `refunded` or `expired`. If a purchase fails you refund the payer.

## Auth
`Authorization: Bearer <partner key>` on every call. The key is sent to us privately, kept in our `JARA_PARTNER_KEY` (server only) and never reaches a browser. You keep only its SHA-256. Base URL is `JARA_BASE_URL`, default `https://usejara.xyz`.

## What you must expose
All JSON. Our timeout per call is 65 seconds.

### `POST /api/partner/airtime/quote`
Request:
```json
{ "phone": "08031234567", "amountNgn": 500, "payer": "0x...", "network": "mtn" }
```
- `phone`: a Nigerian mobile number, normalised by us before sending (exact format: **to confirm**, see `normalisePhone` in `src/lib/airtime.ts`).
- `amountNgn`: integer, at least 100 (we refuse lower ourselves; our one-tap cap is 50,000).
- `payer`: the signed-in user's wallet. Always set by our server, never a client value.
- `network`: optional, one of `mtn`, `airtel`, `glo`, `9mobile`. If omitted you detect it.

Response (the same order object comes back from all three calls; it also carries `payContract`, `orderRef` and `calls`):
```json
{
  "id": "pa_1",
  "status": "quoted",
  "network": "mtn",
  "phone": "0803•••567",
  "amountNgn": 500,
  "gd": "123.45",
  "gdWei": "123450000000000000000",
  "payTo": "0x...",
  "payer": "0x...",
  "token": "0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A",
  "expiresAt": "2026-12-05T12:15:00Z",
  "txHash": null,
  "refundHash": null,
  "explorerUrl": null,
  "message": null
}
```
(The values are illustrative.) `status` is one of `quoted`, `paid`, `submitted`, `done`, `refund_pending`, `refunded`, `expired`. A quote is valid 15 minutes.

Before a quote reaches the wallet we refuse it if any of these holds: `payer` is not the session wallet, `token` is not G$, `payContract` is not the pinned JaraPartnerPay, `orderRef` is not `keccak256(id)`, `gdWei` is zero, or the G$ price is more than 1.5 times the market price (CoinGecko, with a fallback). **To confirm:** that your G$ rate stays within 1.5x of that price; if not, every quote is refused on our side.

### `POST /api/partner/airtime/confirm`
Request: `{ "id": "pa_1", "txHash": "0x<64 hex>" }`. Response: the order.
- Must be safe to repeat. Our server repeats a confirm only while the order is `quoted` or `expired`; otherwise it reads status.
- If the transaction is not mined yet, answer **409**; we tell the browser to ask again in a few seconds.
- A payment that lands after expiry should still be accepted so you can refund it to the payer. **To confirm:** how you answer a confirm on an expired order. We treat 410 as expired and follow the status.

### `GET /api/partner/airtime/:id`
Response: the order. `404` for an unknown id.

## Errors we handle
| HTTP | Our reading |
|---|---|
| 401 | partner key refused (airtime is switched off for the user) |
| 404 | order not found |
| 409 | retry later (not mined yet) |
| 400 | bad request |
| 410 | expired |
| 429 | busy; user told to wait a minute |
| other, or no answer | "airtime didn't answer" |

Error body: `{ "error": "text" }`. We never show your text to people, only our own sentences, and your order `message` field is not forwarded either.

## Idempotency and ownership
- Quote creates a new order each time; we send no idempotency key (**to confirm** whether you want one).
- Confirm is repeated only while `quoted` or `expired`.
- Our server checks that the order's `payer` equals the session wallet before showing or confirming it.

## Limits
Per GoodBuild user: 5 quotes, 10 confirms and 30 status calls per minute. We understand your per-partner budget is 120 quote or confirm calls and 600 status calls per 10 minutes, shared by all our users, and a daily cap `PARTNER_DAILY_NGN` (default ₦200,000 across our orders). These come from your doc as we read it (**to confirm**).

## Test steps
1. You register the SHA-256 of our key and restart.
2. We set `JARA_PARTNER_KEY` on our server and restart web.
3. Sign in to GoodBuild, open the cash-out sheet, choose "Buy airtime", buy ₦100 to a number we own.
4. Expected: one quote, an approve and a pay from the wallet, status `quoted`, `paid`, `submitted`, `done`.
5. Refund path: pay, then have you fail the order; the G$ should return to the payer and status read `refunded`.
6. Without GoodBuild: `curl -H "Authorization: Bearer $KEY" https://usejara.xyz/api/partner/airtime/pa_unknown` should answer 404, not 401.

We can switch airtime off without removing the key with `JARA_PARTNER=off`.

## Not verified
Your API on production, a real purchase on Celo, Magic's prompt for a G$ transfer, the network prefix table (it only preselects a chip), and your maximum amount.

## Contacts
- Jara engineering: _(blank)_
- GoodBuild engineering: _(blank)_
