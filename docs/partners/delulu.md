# Delulu: "Log in with Delulu" (PROPOSAL)

**Proposal. Nothing here is built.** The repo only records this (`docs/DAILY_BUILD_PLAN.md`): "Delulu: Log in with Delulu. They use Privy and Web3Auth. Privy cross-app wallets need checking before we promise anything. Their code and brand may be used, per their CEO." Delulu's actual setup is not in this repo, so everything about Delulu below is **to confirm**.

## The goal
A person with a Delulu account can sign in to GoodBuild with it and get the same wallet, without a new account.

## How GoodBuild signs people in today
Magic email wallets plus SIWE (D22, `docs/AUTH.md`), and external wallets with SIWE alone. We removed Privy from GoodBuild in D22 (packages and `NEXT_PUBLIC_PRIVY_APP_ID` are gone), so we have no Privy integration today. Our server's proof is a SIWE signature from the wallet, plus a Magic DID token for email users (`src/server/auth/magic.ts`).

## What we would need from Delulu (pick one)
**Option 1: Privy cross-app wallets.** Delulu's Privy app ID registered as a provider for ours (or ours for theirs), and confirmation that the embedded wallet can be used from a second app, on Celo (42220). This needs checking with Privy before anyone promises it. It would bring Privy's SDK back into GoodBuild, which reverses part of D22.

**Option 2: Delulu as an OIDC identity provider.** Discovery document and JWKS URL, authorization and token endpoints, `client_id` and `client_secret` for GoodBuild, allowed redirect URIs (to be agreed per environment), and ID token claims: stable `sub`, the user's wallet address, email verified flag. We would still require a fresh SIWE signature from the wallet, so a Delulu token alone never signs anyone in. Note this only works if the Delulu wallet can sign messages outside Delulu (**to confirm**: with Privy or Web3Auth embedded wallets it usually cannot without their SDK).

**Option 3: signed message exchange.** Delulu's wallet signs a GoodBuild-issued SIWE message inside Delulu and sends the user back with it. The simplest to build, but needs a Delulu page for it.

## Brand and code
Their CEO said their code and brand may be used. We need that in writing, with the assets and the exact wording to show (**to confirm**).

## What GoodBuild would build on our side
A "Log in with Delulu" button, a callback route, an address check against a fresh SIWE proof, and a link to our user row. **Not scoped or scheduled.**

## Questions for Delulu
1. Which of Privy and Web3Auth holds the wallet for a normal Delulu user, and on which chains?
2. Can that wallet sign a message for another origin? Which option fits?
3. Test accounts and a staging environment.
4. Brand assets and written permission.

## Test steps (once something exists)
Sign in to Delulu, open GoodBuild, pick "Log in with Delulu", and check the wallet address matches Delulu's and a signed message verifies for it.

## Contacts
- Delulu engineering: _(blank)_
- GoodBuild engineering: _(blank)_
