# GoodDollar and FlowState: identity reads and the 28-day build's vote

For GoodDollar's and FlowState's teams. This page is for transparency: exactly what GoodBuild reads from your contracts and APIs, and how the 28-day build moves FlowState points. We do not run anything on your side and need nothing new from you, except the confirmations marked **to confirm**.

Code: `src/server/goodid.ts` (identity), `src/lib/flowstate/config.ts` and `src/server/flowstate/*` (council reads, plan, eligibility), `src/server/daily-build/vote.ts` and `src/app/api/daily/{complete,vote}` (the vote). Decisions: D158, D199, D207, D208.

## GoodDollar: how we read identity
All reads are on Celo mainnet (42220), even for testnet builders, through our own RPC client. No key or API call is needed.
- Identity contract `0xC361A6E67822a0EDc17D899227dd9FC50BD62F42`:
  - `getWhitelistedRoot(account)` returns the verified root wallet (the account itself, or the wallet it is linked to). The zero address means not verified.
  - `lastAuthenticated(root)` and `authenticationPeriod()` (days) give the verification expiry: `lastAuthenticated + period * 86400 s`. If either read fails we treat the expiry as unknown and refuse nothing for it; the root still decides.
- UBI contract `0x43d72Ff17701B2DA814620735C39C620Ce0ea4A1`: `lastClaimed(account)`, read on the server, to know when an identity last claimed.
- G$ token `0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A`.
- Face check: we send the person to `https://goodid.gooddollar.org` with the link format the SDK's `generateFVLink` builds (`src/lib/goodid.ts`). The message text must stay word for word because you derive the identifier from it. The result you add to the return URL is only a hint; the Identity contract decides.
- The 28-day build requires a verified, unexpired identity (D196, D207). The server enforces it on `/api/daily/start`.

## FlowState: what we read and write
Council `0x889e0aadaa3f8b28a794ef70da147827c620a590`, Celo 42220. Before any signature request we check that the deployed bytecode hash equals the one we reviewed (`FLOWSTATE_RUNTIME_HASH`); if the contract changed we stop and send people to your site. We also check GoodBuildIt (`0xf0449277e30cc9063147bfb9ecdf036bf9d41531`) is an active recipient.
- Reads: `voters(wallet)` (voting power, registered when non-zero), `getVotes(wallet)`, `recipients(address)`, `maxVotingSpread()`.
- Write: `vote((address recipient, uint96 amount)[])`, signed by the person's own wallet. The server never signs and holds no keys.
- Eligibility: `POST https://flowstate.network/api/flow-council/eligibility` with `{ address, chainId, councilId, signature, issuedAt }`. The signature is over your published claim message ("Claim voting rights in this Flow Council."), is at most 5 minutes old, and carries no GoodBuild session. Your answers we handle: `success`, `alreadyClaimed`, `notWhitelisted`.

## How the 28-day build allocates votes (D199, D208)
D208 was decided by the owner on 5 Dec 2026 "per their agreement with FlowState at the last FlowState meeting". We cannot verify that agreement from our code; it is recorded as the owner stated it, and FlowState may want to confirm it in writing (**to confirm**).

Each time a verified person finishes a build:
1. The server reads the wallet's state: verified, registered, voting power (all its points), current allocations, and the spread limit.
2. It plans: all points go to GoodBuildIt (the default since D235), and every other project the wallet has points on is set to 0. This repeats each build, so each weekly round is covered. Since D262 every one-tap vote that is cast does the same. A wallet that already supports GoodBuildIt and has no free points is confirmed as it is, with no new vote. A page opened before D262 was released still uses the old vote until it is reloaded: it adds only the free points and leaves other projects' points alone.
3. The build can split 50/50 with GoodCash (GoodCash gets the rounded-down half) only when `DAILY_VOTE_SPLIT_GOODCASH=on` and GoodCash is an active recipient. The flag was not on in production when checked on 19 Dec 2026 (D248). With the flag on, an unset `FLOWSTATE_GOODCASH_RECIPIENT` uses the address in our code, so unsetting it does not stop the split. Even with the flag on, the plan is 100% GoodBuildIt when the council's spread limit is 1 or the wallet has under 2 points.
4. The plan is simulated first; if the contract refuses (for example a zero amount) nothing is sent. If the ballot already matches, nothing is sent.
5. The browser asks the person's wallet to send one `vote()` transaction, with entries that lower a total first so the running total never exceeds the power. It reports the hash to `/api/daily/vote`, which records it only if sender, target, success and the exact planned entries match.
6. Planning never blocks the build, its G$ reward or its publish. Every outcome (done, skipped, failed, with the reason) is an audit row in `daily_votes`.

Disclosure: this moves points people gave to other projects, with nothing shown on screen beyond the "The 28-day build: how it works" terms page. Whether the G$ reward reads as paying for votes is an open question for the owner and FlowState (D208, D196).

## Open items for you
- FlowState: the recipient address for GoodCash. The address in D158 was not an active recipient on 5 Dec 2026, see [goodcash.md](goodcash.md). We will not name any address until the council lists it.
- FlowState: confirmation of the agreement above, and whether the contract accepts a zero amount to clear a recipient (**to confirm**; we only send such an entry after the simulation passes).
- GoodDollar: whether `authenticationPeriod()` is in days on the current contract (we follow your docs, **to confirm**).

## Test steps
1. Use a wallet verified with GoodDollar and registered on the council with a few points spread over two projects.
2. With `DAILY_VOTE_SPLIT_GOODCASH` unset (the default), finish a build in GoodBuild. Expect a plan of 100% to GoodBuildIt, other projects at 0, one wallet transaction, and a `daily_votes` row marked done.
3. Finish another build: expect "already allocated", no transaction.
4. On a test server only, set `DAILY_VOTE_SPLIT_GOODCASH=on` with GoodCash an active recipient and finish a build: expect half and half, other projects at 0. Turn the flag off again: expect the next build to plan 100% to GoodBuildIt.

## Not verified
A real mainnet vote (Magic's no-prompt signing is a dashboard setting; MiniPay and MetaMask show one prompt), and the fee estimate for the completion plus a vote.

## Contacts
- GoodDollar: _(blank)_
- FlowState: _(blank)_
- GoodBuild engineering: _(blank)_
