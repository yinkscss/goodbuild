# Plan: credit purchases as direct contract calls (proposed, 2 Dec 2026)

**Status:** plan only, nothing built. Needs the owner's yes before code, and a DECISIONS entry (D191) when approved. Amends D56 ("one signature").

## Problem

The GoodData S5 dashboard (report of 29 Nov) shows GoodBuildIt at 0 transactions, 0 active wallets, 0 verified users and 0 onboarded wallets. The only address registered on FlowState project 189 is the credits contract `0x800a4cb107f788fece1e7fa73aeeec1bce7e8c2f`. Users pay with G$ `transferAndCall`, so each purchase is a transaction **to the G$ token**; the credits contract is reached only by an internal call. Blockscout shows 0 direct transactions on the contract. The dashboard counts only transactions sent to or from a registered address, and says "Sending or receiving G$ alone doesn't count". G$ transfers (23) and volume (121.8K G$) still count.

## Change

Pay with `buy(quote, signature)` (already in the deployed contract, no redeploy), so the transaction's `to` is the credits contract.

1. `src/components/credits/use-buy-credits.ts`: after the quote and the balance check, read `allowance(wallet, contract)` on G$.
   - Allowance covers the quote: one `buy` transaction.
   - Not enough: first an `approve(contract, amount)`, then `buy`. Show one plain-language step ("Allow GoodBuild to take G$ for credits"), no jargon.
   - Keep the `transferAndCall` path as a fallback (wallet that can't send two transactions, or `buy` simulation fails).
2. Approval size: **one-time approve of a large amount** (proposal: 1,000,000 G$) so every later purchase is one signature. Safe because `buy` only pulls `q.gdAmount` from `msg.sender` and only against a quote the server signed for that same wallet; nobody else can spend the allowance. Alternative: exact amount each time (always two signatures, simpler to explain). **Owner picks.**
3. Server, ledger and indexer: **no change.** `onchain.ts` and the scanner read the contract's `Redeemed` and `Purchased` logs, which `buy` emits exactly like `onTokenTransfer`.
4. Tests: extend `use-buy-credits.test.tsx` (allowance enough, allowance short, approve rejected, buy reverts, fallback), and a forked or mocked end-to-end check that the receipt's `to` is the contract.

## Cost and risk

- Existing buyers who never approved pay two signatures once, then one. Gas goes up about 40,000 for the approve, once per wallet.
- Magic email wallets: the approve and buy are two prompts back to back. Must be tried on Sepolia first.
- Self-purchases from the admin wallet `0xf0449…` would also become direct transactions. Don't use them to pad the numbers; a reviewer would see them in the contract's list.

## Not done by this change (separate asks)

- Register the gas wallet `0x26B0C612e2073c368557929861D1EB665c5924CB` as a second project address on FlowState (its CELO grants to verified wallets would count as transactions, active and onboarded wallets). Unverified whether FlowState allows edits mid-season or GoodData backfills; ask the S5 organizers.
- Confirm whether `REGISTRY_ADDRESS` (D156) is set and the registry deployed.
- The change counts only from the day it ships; earlier weeks stay at 0.

## Steps

1. Owner decides: approval size (large one-time vs exact) and go-ahead.
2. Build the hook change and tests on a branch.
3. Run a Sepolia purchase with a Magic wallet and an external wallet; confirm credits land and the tx `to` is the contract.
4. Record D191, merge, deploy (web only; no migration, no contract change).
5. After one day, check the dashboard or Blockscout for direct transactions.
