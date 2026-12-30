# GoodCash: shared Magic sign-in

**Status (29 Dec 2026):** GoodBuild's side is built (D279) and **switched off**. GoodCash confirmed its key. It can't be tested or switched on until GoodCash finishes its safety check and allows our domains. Nothing here has run against GoodCash's real Magic app yet.

This page is about signing in. Top-ups and cash out are in [goodcash.md](goodcash.md).

## How it works
- A Magic wallet belongs to the Magic app (publishable key) that made it. The same email gives two different wallets in two different apps.
- So "Continue with GoodCash" runs a **second Magic instance with GoodCash's publishable key**. The person types their GoodCash email, enters the 6-digit code on goodbuildit.xyz, and gets the GoodCash wallet they already have, with its G$.
- The other way round is the same: "Continue with GoodBuild" on goodcash.xyz runs a second Magic instance with **our** publishable key.
- Nobody sees anyone's keys or emails. Each side can stop it at once by removing the other's domains in its Magic dashboard.

## What we checked (29 Dec 2026)
- **GoodCash uses Magic.** `goodcash.xyz` and `pay.goodcash.xyz` both ship `VITE_MAGIC_PUBLISHABLE_KEY = pk_live_A00E3B635C27F3C1` in their public JavaScript.
- GoodDrops' public code (`dapp/src/lib/partner.ts` in `Oshioke-Salaki/gooddropss`) lists GoodCash with the same key.
- GoodCash's email sign-in uses Magic's email code (`loginWithEmailOTP`), the same call we use.
- **GoodCash confirmed the key is theirs** (Otowo's reply, passed on by the owner). They will allow our domains after a safety check: see "What GoodCash asked".
- This key is not `GOODCASH_PUBLISHABLE_KEY` or `GOODCASH_SECRET_KEY`. Those are GoodCash's payment keys (`gc_pk_`, `gc_sk_`). The code refuses anything that isn't a `pk_live_` or `pk_test_` key.

## Who can use it
| How they sign in to GoodCash | What happens here |
|---|---|
| Email | Works: same wallet |
| A wallet app (GoodWallet, MetaMask and others) | They connect that wallet here directly. They don't need this row |
| Passkey | **Doesn't work.** There is no email to send a code to, and a passkey belongs to the site it was made on |

An email that GoodCash has never seen would most likely get a new, empty GoodCash wallet (to confirm). The form asks for the GoodCash email and says a passkey won't work.

## What GoodCash must do
**So their members can sign in here:**
1. ~~Confirm that `pk_live_A00E3B635C27F3C1` is the right publishable key.~~ Done.
2. In the Magic dashboard, under Settings, Allowed Origins & Redirects, add:
   - `https://goodbuildit.xyz`
   - `https://www.goodbuildit.xyz`
   - `http://localhost:3000`, only while we test. Remove it afterwards.
   - **Never `*.goodbuildit.xyz`.** Apps people build here are published on subdomains of it, so a wildcard would let any of them use GoodCash's key.
3. In the same dashboard's content security policy, allow these addresses:
   - `https://forno.celo.org` (Celo, needed)
   - `https://mainnet.base.org` (Base, for the top-up approval below)
   - `https://forno.celo-sepolia.celo-testnet.org` (only for test builds)
4. Tell us roughly how many members use email, a passkey or a wallet app.

**So our members can sign in there ("Continue with GoodBuild"):**
1. Make a **second, plain Magic instance** with our publishable key, separate from their own instance and its wallet window. Use `loginWithEmailOTP`, email only.
2. Add a "Continue with GoodBuild" row that opens an email field labelled "Your GoodBuild email".
3. Restore, sign and sign out with the instance that made the wallet.
4. Their site already allows `*.magic.link`, so it needs no new rule for that.

Code to start from: GoodDrops' guide, `PARTNER_SHARED_LOGIN.md` in `Oshioke-Salaki/gooddropss`.

## What GoodCash asked before allowing our domains
**1. Will every payment show the amount and who gets it, and ask the member to approve?** Not today. From reading the code (nothing here was run with a real GoodCash wallet):

| Payment | Amount shown first | Who gets it shown first | Member taps to pay | Wider permission given |
|---|---|---|---|---|
| Cash out (streak and ambassador) | Yes. Ambassador shows "about" an amount | Yes, the bank account | Yes | None with GoodCash, the default provider. The older Paycrest path asks for an unlimited G$ permit; check `CASHOUT_PROVIDER` on the server is not `paycrest` |
| Airtime | In naira. The exact G$ comes after the tap | The phone number, not the company paid | Yes | Exactly that order's G$ |
| Buying credits | "About" an amount | No | Yes | **The first purchase allows up to 1,000,000 G$**, not said on screen. The contract takes only the amount in each signed quote |
| Naira top-up | In naira, picked by the member. The rest is up to GoodCash's own panel | GoodCash's own panel decides | Yes | One permit, checked by our page before signing |

- After the tap our code asks the wallet to sign, with no second screen of ours. Whether Magic then adds its own approval screen is a setting in the Magic app that made the wallet, so for these members it is **GoodCash's setting**.
- **Magic's own screen:** in GoodCash's dashboard, Settings, Sign Confirmation, "Enable confirmation in new tab". [Magic's page](https://docs.magic.link/embedded-wallets/wallets/security/sign-confirmation) covers transactions and personal signatures. It doesn't say what the screen shows, whether typed signatures (permits) are covered, or whether it also applies on goodcash.xyz. Ask Magic, or test.
- **Automatic wallet actions, with no approval of their own.** None of them moves the member's G$ out. Each costs a small network fee, sometimes covered by us:
  - A check-in to our Claims contract after a face check, after the welcome vote, before a free-credit refill, and after a mainnet deploy (the deploy screen mentions it).
  - In the 28-day build, one tap on Build today also claims the day's G$ and casts the FlowState vote (D208). That vote gives GoodCash half of the points.
  - Signing in, which signs a message and sends nothing.
  - PR 317 (D276, not merged) would add a check-in after a notice, on a visit.
- **Actions the member starts, that aren't payments:** deploying, locking a contract, taking funds out of an old contract, the face check and the hackathon vote.
- **Apps people build can't use this wallet through GoodBuild.** They look for the visitor's own browser or phone wallet, and previews run on a separate address. No page of ours passes them a signing request.

**2. Can we split the extra Magic cost?** The owner decides. Facts:
- [Magic's prices](https://magic.link/pricing) on 29 Dec 2026: Developer has 1,000 monthly active wallets and 50,000 signatures free, then $0.045 a wallet and $0.005 a signature. Startup is $99 a month with 2,500 wallets, then $0.04 a wallet. **Signatures count as well as sign-ins**, and one 28-day build can be several.
- Whether a member who uses both sites counts once is not stated on the pages we read. Nor is whether Magic can split its numbers by website.
- We can count the wallets that signed in here as `goodcash`, but that label comes from the browser. It is good enough to estimate from, not to bill from. GoodCash can compare the addresses with its own list.

## What GoodBuild gives GoodCash
- **Name:** GoodBuild
- **Logo:** `https://goodbuildit.xyz/brand/logo-512.png`
- **Key:** our Magic publishable key, the value of `NEXT_PUBLIC_MAGIC_PUBLISHABLE_KEY`. It is public by design. Never send `MAGIC_SECRET_KEY`.
- **Chain:** Celo mainnet, `42220`, `https://forno.celo.org`

## What the owner must do in our Magic dashboard
Add these to Allowed Origins:
- `https://goodcash.xyz`
- `https://www.goodcash.xyz`
- `https://pay.goodcash.xyz`, only if GoodCash wants the button there too

Both `goodcash.xyz` and `www.goodcash.xyz` open without redirecting, so both are needed. Ask GoodCash to confirm the list.

## Our side (built)
- **One partner list:** `src/lib/auth/partners.ts`. Each partner has a name, logo, key, default switch, networks and wording. The sign-in sheet, the Magic provider, the server check and the labels all read it.
- **Switch:** `NEXT_PUBLIC_GOODCASH_SIGNIN=1` shows the row. Anything else hides it. `NEXT_PUBLIC_GOODCASH_MAGIC_KEY` replaces the key.
- **Turning it on** (a build value, so a restart isn't enough):
  1. `printf 1 | deploy/set-env.sh NEXT_PUBLIC_GOODCASH_SIGNIN`
  2. Run a full deploy (`deploy/deploy.sh`, or the next merge to `main`).
- **Turning it off:** the same with `0`. People signed in with GoodCash stay signed in to GoodBuild, but can't sign transactions until it is back on. They can still sign out.
- **Server:** our `MAGIC_SECRET_KEY` can't look up GoodCash's wallets, so they sign in on the wallet signature alone, like MetaMask. We get no email. The user row has `wallet_kind = "goodcash"`. The column is plain text, so there is no migration.
- **`wallet_kind` comes from the browser**, so any wallet can claim it. Never use it for rewards or to count GoodCash's people. Count by GoodDollar identity root.
- **Key export** is hidden for these wallets.
- **Face check:** not promised in the wording, because not every GoodCash member has done it. We read it from Celo at sign-in, so a verified wallet shows as verified.

## Base and the top-up approval (D122)
- Buying G$ with naira needs one signature on Base. GoodDrops wallets don't have Base set up here. GoodCash wallets do.
- It needs GoodCash to allow `https://mainnet.base.org` in its Magic dashboard. If it doesn't, we still ask the wallet to sign without moving to Base. Whether Magic accepts that is **not verified**.

## Counting
- Magic's dashboard shows a shared person only on the app that made the wallet, and that app's plan pays for them.
- Signing in sends no transaction, so it doesn't count on the Season 5 dashboard by itself. These people count when they check in, build or tap, the same as everyone else.

## Joint smoke test
Both teams, before announcing. Steps 1 to 7 can run on `localhost:3000` once GoodCash allows it.
1. A GoodCash tester who uses email signs in here with "Continue with GoodCash".
2. The address shown is their **GoodCash** wallet, with the same G$ balance.
3. If that wallet is face-verified, the app shows it as verified.
4. Reload the page. The wallet comes back without a new code.
5. Sign out, then sign in with our own email sign-in. It gives the usual GoodBuild wallet.
6. "Continue with GoodDrops" still works.
7. Our Magic user count does not go up from step 1.
8. Do one 28-day build with the GoodCash wallet: the deploy and the reward. Note whether Magic shows a confirmation pop-up. That setting belongs to GoodCash's Magic app.
9. Do one cash out, and one small naira top-up (₦1,000), which tests the signature on Base.
10. The other way: a GoodBuild tester signs in on goodcash.xyz with "Continue with GoodBuild" and sees their GoodBuild wallet.
