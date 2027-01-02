# GoodDrops: shared Magic sign-in

**Status (12 Dec 2026):** GoodBuild's side is built (D234). It can't be tested live until GoodDrops adds our domains to its Magic allowlist. GoodDrops' guide is `PARTNER_SHARED_LOGIN.md` in their public repo `Oshioke-Salaki/gooddropss`.

## How it works
- A Magic wallet belongs to the Magic app (publishable key) that created it. The same email gives two different wallets in two different apps. Linking accounts would give a GoodDrops player a second wallet that GoodDollar's face check can't verify, because the face is already used.
- So "Sign in with GoodDrops" runs a **second Magic instance with GoodDrops' publishable key**. The person types their GoodDrops email, enters the 6-digit code on goodbuildit.xyz, and gets their existing GoodDrops wallet. That wallet is already face-verified and has their G$.
- GoodDrops' Moonshard and GoodCash sign-ins work the same way.

## Our side (built)
- **Key:** `pk_live_3A8445F456BBC2A6`, from the GoodDrops founder on 12 Dec 2026. It is public by design, so it's set in `src/lib/auth/partners.ts`.
  - `NEXT_PUBLIC_GOODDROPS_MAGIC_KEY` overrides it.
  - `NEXT_PUBLIC_GOODDROPS_SIGNIN=0` hides the row.
  - It is **never** put in `NEXT_PUBLIC_MAGIC_PUBLISHABLE_KEY`. Doing that would give every existing email user a new wallet.
- **Client** (`src/lib/auth/magic/magic-auth.tsx`):
  - The GoodDrops instance is created only on first use, so other visitors never load GoodDrops' Magic frame.
  - It is set up for Celo mainnet only, as GoodDrops' guide does.
  - Session restore, chain switching, signing and sign-out all use the instance that made the wallet.
  - Key export is hidden for these wallets.
- **Server** (`/api/auth/verify`):
  - Our `MAGIC_SECRET_KEY` can't look up wallets from GoodDrops' Magic app. So a GoodDrops wallet signs in on its SIWE signature alone, the same as MetaMask or MiniPay.
  - We don't receive the email.
  - The user row is stored with `wallet_kind = "gooddrops"`. The browser sees `walletKind: "embedded"` and `magicApp: "gooddrops"`, so fee handling is the same as for our own email wallets.
- **UI:** the sign-in modal has a "Sign in with GoodDrops" row with their logo (`public/partners/gooddrops.svg`, from gooddrops.xyz/logo-mark.svg).
  - It opens an email field labelled "Your GoodDrops email".
  - The modal remembers that choice for the next visit.

## Limits
- **The GoodCash top-up permit on Base (D122) won't switch chains for GoodDrops wallets.** Their instance registers Celo and Celo Sepolia only. Testnet builds need GoodDrops' Magic dashboard to allow `https://forno.celo-sepolia.celo-testnet.org` (to confirm with them). Mainnet deploys, the 28-day build and cash out are untested until the smoke test below.
- **Magic's dashboard won't count shared users on either side**, because a wallet is counted on the app that created it. Count shared users on-chain by GoodDollar identity root instead, as GoodDrops' guide suggests.

## Still to do
**GoodDrops:**
1. Add `https://goodbuildit.xyz` and `https://www.goodbuildit.xyz` to their Magic allowlist.
2. For local testing, also add `http://localhost:3000`.

**GoodBuild:**
1. Send GoodDrops our publishable key (`NEXT_PUBLIC_MAGIC_PUBLISHABLE_KEY`, a `pk_live_…` key), our logo (`https://goodbuildit.xyz/brand/logo-512.png`) and the display name "GoodBuild".
2. Add `https://gooddrops.xyz` and `https://www.gooddrops.xyz` to **our** Magic app's allowed origins, so they can build "Continue with GoodBuild" on their side.

**Smoke test (both teams):**
1. A GoodDrops tester signs in here with "Sign in with GoodDrops".
2. The address shown is their GoodDrops wallet, and the app treats it as face-verified.
3. Our own email sign-in still works.
4. Our Magic user count does not go up.
5. Do one 28-day build with that GoodDrops wallet: the deploy and the G$ reward. Check whether Magic shows a confirmation pop-up. No-prompt signing is a setting in each Magic app's dashboard, and this one is GoodDrops' app.
6. Do one cash out.
7. Testing before the merge needs GoodDrops to allow a `localhost` port or a preview host as well.

## Votes (D235, owner's decision 14 Dec)
- GoodDrops players get the same streak vote as everyone else: every build puts all their FlowState points on GoodBuildIt and sets every other project to 0, GoodDrops included.
- The vote gates for credits and hackathon entries stay on during the campaign.
- **This is not what the GoodDrops founder asked for.** Tell him before players join.
- `wallet_kind = "gooddrops"` comes from the browser, so any wallet can claim it. Never use it for campaign attribution or rewards. Count by GoodDollar identity root.


## Reciprocal referral links (2 Jan 2027)
**Owner decision:** use “Sign in with GoodDrops” for existing GoodDrops members; keep it as the shared Magic sign-in, not a redirect. Add a separate “Join GoodDrops” link for new members. GoodDrops receives the exact outbound tag https://www.gooddrops.xyz/?via=goodbuild and supplies its own aggregate registration count. Do not append a user identifier or email to this public link.

For GoodDrops to refer new accounts to GoodBuild, share https://goodbuildit.xyz/?via=gooddrops. The originating tab accepts only this one recognised tag. It remembers the source name and time for up to 24 hours (validity), sends just the source through the usual SIWE sign-in, and consumes the marker after success. Migration 0068 adds a nullable `users.signup_referral` recorded only when the verified-wallet account is first inserted; returning sessions cannot change it. Legacy accounts stay null. No click log or third-party analytics, and the privacy page discloses the tag.

Owners see the aggregate at `/home/referrals/admin`: newly registered accounts from the inbound link and distinct verified identity roots among them. This is **link-tagged signup analytics**, not a verified statement that a wallet belongs to GoodDrops, not an award, and not FlowState/campaign attribution. Do not count mutable `wallet_kind`; no identity, wallet address or email is exposed in the partner aggregate. We cannot measure GoodDrops' site registrations without their own reporting. No changes to referral reward logic, votes or payouts.
