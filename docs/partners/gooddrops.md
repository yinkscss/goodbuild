# GoodDrops: shared Magic sign-in (PROPOSAL)

**Proposal. Nothing here is built.** The repo only records the idea: `docs/DAILY_BUILD_PLAN.md` says "GoodDrops: a second Magic sign-in with their publishable key (their `PARTNER_SHARED_LOGIN.md`)". That file is GoodDrops' own and is not in this repo, so what it says is **to confirm**.

## The goal
A person who already signed in to GoodDrops with their email should reach the same wallet in GoodBuild without a second account, and the other way round.

## How GoodBuild signs people in today
- Email sign-in uses a Magic embedded wallet (email one-time code, our own UI, `showUI: false`) on Celo (D22, `docs/AUTH.md`). Client: `src/lib/auth/magic/magic-auth.tsx`. Key: `NEXT_PUBLIC_MAGIC_PUBLISHABLE_KEY`.
- Our server then asks for a SIWE signature and, for email users, a Magic DID token whose attachment is the hash of the SIWE message. It checks the token offline with our `MAGIC_SECRET_KEY` and requires the token's address to equal the SIWE address (`src/server/auth/magic.ts`).
- External wallets (MetaMask, OKX, MiniPay, WalletConnect) sign in with SIWE alone.

A Magic wallet is per Magic app (per publishable key). Two apps with different keys give the same email two different wallets, so a second sign-in "with their key" alone does not link the accounts. That is why we need one of the options below.

## What we would need from GoodDrops (pick one)
**Option 1: share one Magic app.**
- GoodDrops' Magic publishable key for GoodBuild to use for email sign-in, and a way for our server to validate DID tokens issued for it (their secret key, or a validation call to GoodDrops).
- Both sites registered as allowed origins in that Magic app, plus the Celo RPC hosts in its content security policy (`https://forno.celo.org`, and the Celo Sepolia host for testnet).
- Agreement on who owns the Magic dashboard, billing and the user-count limits.
- Risk to weigh: a shared secret key means either side could validate the other's tokens; a leak affects both. **To confirm** whether GoodDrops accepts that.

**Option 2: GoodDrops issues a sign-in token (OIDC style).**
- A discovery document and JWKS URL, an authorization and token endpoint, `client_id` and `client_secret` for GoodBuild, and the allowed redirect URI on our side (one per environment; exact URLs to be agreed).
- Claims we need in the ID token: a stable `sub`, the user's wallet address, and whether the email is verified. We would not take their private keys.
- A statement that the wallet address in the token is controlled by the user. We would still ask for a SIWE signature from that wallet so the proof is ours, not only theirs.

## What GoodBuild would build on our side
A "Continue with GoodDrops" button, a callback route, a check that the returned address matches a fresh SIWE signature, and a link between the GoodDrops identity and our user row. **Not scoped or scheduled.**

## Questions for GoodDrops
1. Does GoodDrops use Magic for email wallets today, and which app and key?
2. Option 1 or Option 2?
3. Do they want any data back (for example, "signed in with GoodDrops" counts)? We would not share personal data beyond the wallet address.
4. Who answers if a person is locked out?

## Test steps (once something exists)
Sign in to GoodDrops, open GoodBuild, choose the GoodDrops option, and check the same wallet address appears in both and that signing a message in GoodBuild verifies for that address.

## Contacts
- GoodDrops engineering: _(blank)_
- GoodBuild engineering: _(blank)_
