# Plan: make users' real actions count on the S5 dashboard (proposed, 15 Dec 2026)

**Status:** Fix A and B1 (check-in after deploy) built as D240 on `claude/s5-checkins`. B2 parked. 17 Dec: step 0 built as `pnpm s5:uncounted`; D240 didn't move the gap (194 of 366 uncounted) because these people already had CELO but never reached a check-in. D244 adds the approval check-in, the card on the hackathon pages, and check-in reports.

## Why

The GoodData S5 dashboard counts a wallet only when it sends a transaction to, or receives one from, an address registered on FlowState project 189. Six are registered, all ours: credits `0x800a…8c2f`, claims `0xe359…7552`, gas wallet `0x26B0…24CB`, rewards wallet `0x01AC…aE47`, daily `0xA043…0361`, cash-out `0xa2c3…e33`. Report of 13 Dec: 133 active, 131 verified active. Our `/stats` says 324 GoodID-verified.

Where verified people's actions go today:

| Action | Lands on | Counted? |
|---|---|---|
| Deploy from the workspace | a brand-new contract (creation) | No, unless the gas wallet topped them up first (D157) |
| Free-credit check-in (D192) | Claims contract | Only if the wallet has ≥ 0.005 CELO; otherwise skipped silently |
| Verify with GoodDollar, claim UBI | GoodDollar's contracts | No |
| FlowState vote | the council contract | Only via the vote gas grant |
| Airtime | Jara's pay contract | Counts for Jara, not us |

**Premise to test first (step 0):** how many of the 324 verified wallets have no transaction with any of the six addresses since 1 Nov. That number is the size of the prize. Deployers who got a D157 top-up are already counted, so fix B gains fewer *users* than its 308 deploys suggest; it mainly adds transactions and unverified deployers.

## Fix A: the check-in actually happens (ship first: no contract, no registration)

1. **Top up for the check-in.** When the wallet can't pay one `claim()`, the gas wallet sends just enough CELO for it (about 0.015 CELO at the 200 gwei floor fee cap), once per GoodDollar root. New grant reason `checkin` (migration: widen the `gas_grants_reason_known` check). The top-up is itself a transaction from a registered address, so the person counts even if they then refuse to sign. Budget: 324 people × 0.015 ≈ 5 CELO, capped per day like the vote grant.
2. **Right fee check.** Replace the fixed `MIN_CELO = 0.005` with the live fee cap × check-in gas, using the shared `celoFees` (`src/lib/celo-fees.ts`, from the airtime branch, so this lands after it merges).
3. **Check in at the moment of verification.** Today the welcome check-in fires only when someone claims welcome credits (`free-credits-card.tsx:116`). Hook it to verification success in `use-goodid-verify.ts`, plus the inline verify on the streak page (D207).
4. **Existing verified users:** one "Put yourself on the GoodDollar Builders board" card on the home page on their next visit, which does the top-up + check-in (built, no reward attached). They are not counted until they come back; nothing is sent to them unasked.
5. **Log every skip** (no contract, no CELO and no grant, refused, error) so next week's numbers can be explained.

Still never blocks credits (D192).

## Fix B: deploys count

Two options. **Owner picks.**

**B1. Deploy check-in (recommended now).** After a successful deploy, the wallet sends `claim("deploy")` to the already-registered Claims contract. One extra signature per deploy, reusing Fix A's top-up. No new contract, no ownership risk, can ship this week. Same pattern as D192, tied 1:1 to a real deploy.

**B2. Deploy through a GoodBuild deployer contract (cleaner, slower, riskier).** Like `GoodBuildDaily.complete`: the person's wallet calls the factory, which creates the app with CREATE2. Problems to solve first:
- **Ownership:** generated contracts make `msg.sender` the owner and tokens mint their supply to `msg.sender` (`prompt.ts`, `guides.ts`). Through a factory that is the factory, so a token's whole supply would be locked forever. Needs: prompt and guides pass the owner as `${DEPLOYER}` (as D206 does), and a `checks.ts` AST check that sends any contract whose constructor reads `msg.sender` down the direct path. This also covers redeploys of the 807 existing projects.
- `run.ts` reads the address from `receipt.contractAddress` (null for a factory call); `recordStep` and the server check must read the factory's event instead (reuse `daily-build/verify.ts`).
- D157's gas estimate doesn't include the bytecode as calldata; re-measure or top-ups fail.
- Explorer verification of factory-made contracts is UNVERIFIED; test on Sepolia.
- Upgradeable (D33) projects stay on the direct path in v1.
- Owner registers the factory address on FlowState.

## Not doing

- Registering the owner's main wallet (looks like padding).
- Sending CELO to verified users who didn't ask (an airdrop just to be counted). D276 checks in people who visit, after a notice; nobody who stays away gets anything.
- Rerouting airtime through our contract (would take Jara's numbers).

## Timing

The 20 Dec report covers activity up to Sat 19 Dec UTC. Fix A and B1 can land by then if approved now; B2 cannot. Changes count only from the day they ship.

## Steps

0. Count verified wallets with no transaction to the six addresses (DB wallets × Blockscout), and keep it as a script so the gap is visible every week.
1. Fix A, tests, Sepolia check with a Magic wallet with 0 CELO.
2. B1 (or B2 if chosen), tests, Sepolia deploy.
3. Decision entry, merge, deploy.
4. After the next report, compare with step 0.
