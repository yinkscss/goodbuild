# Partner integration pages

One page per partner, written for the partner's engineers. Each says what GoodBuild calls, what the partner must expose, auth, request and response shapes, errors, idempotency, how to test, and who to contact (left blank on purpose).

Everything here is taken from the code in this repo. Anything the code does not show is marked **to confirm**. A page marked **proposal** describes something that does not exist yet. No keys, secrets or personal data belong in these files.

| Partner | What it is | Status | Page |
|---|---|---|---|
| Jara | Nigerian airtime for G$ (D198, D203) | Built. Blocked until Jara registers our key hash | [jara.md](jara.md) |
| GoodCash | Naira top-ups and the ambassador cash out, G$ to a bank (D63, D179) | Built, off until keys are set | [goodcash.md](goodcash.md) |
| GoodCash sign-in | Shared Magic sign-in, both ways (D279) | Built, switched off until GoodCash allows our domains | [goodcash-signin.md](goodcash-signin.md) |
| GoodDrops | Shared Magic sign-in (D234) | Built | [gooddrops.md](gooddrops.md) |
| Delulu | "Log in with Delulu" | Proposal only | [delulu.md](delulu.md) |
| GoodDollar and FlowState | Identity reads, the 28-day build's vote | Built (D199, D208) | [gooddollar-flowstate.md](gooddollar-flowstate.md) |

Overview and setup steps live in [../PARTNERS.md](../PARTNERS.md). Decisions are in [../DECISIONS.md](../DECISIONS.md).

Common to every page: GoodBuild never holds a user's private key. Money moves from the user's own wallet; GoodBuild's server only prices, checks and records.
