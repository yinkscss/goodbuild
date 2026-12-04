# Partners

## Jara: airtime for G$ (D198)
Jara (https://usejara.xyz, code https://github.com/Calebux/jara) buys Nigerian airtime with G$. Its partner API is
proposed in [Calebux/jara#6](https://github.com/Calebux/jara/pull/6) (their doc: `docs/partner-airtime.md`).

- **Our client:** `src/server/partners/jara.ts` (`quoteAirtime`, `confirmAirtime`, `airtimeStatus`, `isFinal`), tests in `jara.test.ts`.
- **Flow:** quote (phone, naira, the user's wallet) → the user's own wallet sends exactly `gdWei` G$ to `payTo` → confirm with the tx hash → poll status until `done` or `refunded`. GoodBuild never holds the money; Jara refunds a failed purchase to the paying wallet.
- **Env (server only):** `JARA_PARTNER_KEY` (Jara sends it privately; they store only its SHA-256 hash in their `PARTNER_KEYS`), `JARA_BASE_URL` (default `https://usejara.xyz`). The cash-out button is added separately behind `JARA_PARTNER`.
- **Jara's side:** merge #6, set `PARTNER_KEYS=goodbuild:<sha256 of the key>`, optionally `PARTNER_DAILY_NGN` (default ₦200,000 a day across our orders), and keep bills live.
- **Not verified:** the API on Jara's production server (it exists only in the PR until they merge and deploy it), and a real purchase on Celo.
