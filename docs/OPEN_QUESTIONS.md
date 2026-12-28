# Open questions

**These are NOT final.** Claude is invited to propose answers, challenge or change Ego's recommended decisions (D5–D10 in [DECISIONS.md](DECISIONS.md)) with reasons. User decisions (D1–D4) stay fixed unless the user changes them. Resolved answers move to DECISIONS.md.

## Q1. Contract templates vs free-form generation?
- Ideas so far: start from vetted templates (token, NFT, escrow, voting, ajo/ROSCA) that the AI customises; allow free-form later. Templates cut bug risk.
- Claude's input: _TBD_

## Q2. Which chains and testnets?
- Ideas so far: Celo mainnet + testnet only (see Q2 update: Alfajores retired, use Celo Sepolia) for Stage 1 (G$ lives on Celo). Others later, if ever.
- Claude's input: _TBD_

## Q3. How does G$ pay for generation?
- Ideas so far: G$ deposit (`transferAndCall`) into a vault → USD-denominated, non-transferable credits; free starter credits per GoodID root; daily claim-and-top-up. G$ is volatile and illiquid (see RESEARCH.md).
- Claude's input: _TBD_

## Q4. Security/audit of generated contracts
- Ideas so far: OpenZeppelin base contracts, static checks (e.g. Slither-style rules; tooling in browser UNVERIFIED), testnet-first by default, clear "unaudited" warnings, mainnet value caps.
- Claude's input: _TBD_

## Q5. MiniPay / mobile
- Ideas so far: mobile-friendly web first; MiniPay mini-app later (MiniPay supports G$ swaps). Is building on a phone realistic?
- Claude's input: _TBD_

## Q6. Pricing
- Ideas so far: per-generation credits at model cost + 10–15% fee; free tier funded from grant stream. Cost per generated app UNKNOWN.
- Claude's input: _TBD_

## Q7. Naming of credits
- Ideas so far: "Build credits"? Keep clearly non-money (closed-loop, non-redeemable).
- Claude's input: _TBD_

## Q8. Integrate the AntSeed vault?
- Ideas so far: use GoodDollar's `antseed-integration` vault/ledger as the funding layer instead of our own; ask GoodDollar whether allowed and whether a proxy is coming in S5.
- Claude's input: _TBD_

## Q9. Questions to ask GoodDollar
- Ideas so far: S5 scoring weights and Demo Day dates; whether deposits/deploys count as G$ volume; use of AI credits; grant-funded free credits.
- Claude's input: _TBD_

## Q2 update (4 Nov 2026)
- Alfajores was retired 30 Sep 2025; the current testnet is **Celo Sepolia** (chainId 11142220) (https://docs.celo.org/operate/notices/archive/celo-sepolia-launch). Proposal: Celo mainnet + Celo Sepolia.
- Claude's input: _TBD_

## Q10. Wallet kit and social login
- Ideas so far: wagmi/viem + RainbowKit vs Reown AppKit (built-in email/social); or thirdweb/Privy/Dynamic embedded wallets. Celo support and custody model per vendor UNVERIFIED. See [CONTRACTS_AND_DEPLOYMENT.md](CONTRACTS_AND_DEPLOYMENT.md) §1.
- Claude's input: _TBD_

## Q11. On-chain registry or factory?
- Ideas so far: DB-only first; CREATE2 factory for top templates later (events count as on-chain activity, if GoodDollar counts them: UNVERIFIED). Pros/cons in CONTRACTS_AND_DEPLOYMENT.md §3.
- **Update 19 Nov 2026:** now milestone deliverables 3 and 4, so a registry plus Celoscan links are proposed in D156 (the factory stays for later).
- Claude's input: _TBD_

## Q12. Gas: who pays, and in what?
- Ideas so far: user pays in CELO; cUSD/USDC fee currency where the wallet supports it. G$ as fee currency UNVERIFIED (not on the Sepolia allowlist). Sponsored gas (paymaster/relayer) later from grants?
- Claude's input: _TBD_

## Q13. Where do Slither / Foundry tests run?
- Ideas so far: solhint + browser EVM tests in-browser every build; Slither + forge in a small server worker before mainnet. Is a server acceptable in Stage 1?
- Claude's input: _TBD_

## Q14. Edit format and model routing
- Ideas so far: search/replace diff edits via tool calls; strong model for builds, cheap for small edits/fixes; 3-retry cap. Which models within D9 constraints? See [AI_AGENT.md](AI_AGENT.md).
- Claude's input: _TBD_

## Q15. Free-form contracts on mainnet?
- Ideas so far: templates only on mainnet in Stage 1; free-form testnet-only, or allowed with strong warnings and value caps.
- Claude's input: _TBD_

## Q16. Publishing / hosting of generated apps
- Resolved for hosting by P19: GoodBuild serves each app at `<slug>.goodbuildit.xyz` from a stored build.
- Still open: wildcard DNS through Vercel's nameservers (D26), moderation, and a real contact address. Takedown is `scripts/takedown.mjs`, `/report` takes reports once `NEXT_PUBLIC_CONTACT_EMAIL` is set, and `/support` takes tickets once `SUPPORT_EMAIL` or the Telegram bot is set (D89). `/terms` and `/privacy` are unreviewed drafts.

## Q17. How does GoodBuild spend users' GoodDollar AI credits? (superseded by D11; kept for a future AntSeed provider)
- Ideas so far: (A) hold user's derived AntSeed buyer key in a server-side AntSeed gateway; (B) wait for GoodDollar's `gd_live_` keys + Worker proxy (not yet implemented). See [GOODDOLLAR_AI_CREDITS.md](GOODDOLLAR_AI_CREDITS.md) §4–6.
- Claude's input: _TBD_

## Q18. Credit unit and display
- Ideas so far: 1 credit = 1 micro-USD, show dollars. See [CREDITS.md](CREDITS.md).
- Claude's input: _TBD_

## Q19. G$ price source
- Ideas so far: GoodDollar reserve\/static oracle, fallback DEX TWAP or CoinGecko; snapshot per deposit. See [CREDITS.md](CREDITS.md).
- Claude's input: _TBD_

## Q20. Spend metering
- Ideas so far: LiteLLM callback debit (B) vs per-user virtual keys (A). See [CREDITS.md](CREDITS.md).
- Claude's input: _TBD_

## Q21. Markup
- Ideas so far: 20–30% over provider cost. See [CREDITS.md](CREDITS.md).
- Claude's input: _TBD_

## Q22. Refunds and withdrawals
- Ideas so far: non-refundable by default; 30-day refund of unused paid balance at snapshot price minus fees. See [CREDITS.md](CREDITS.md).
- Claude's input: _TBD_

## Raised during the Stage 1 build (Claude, 4 Nov 2026)

## Q23. Tailwind v4 instead of `tailwind.config.js`
- DESIGN_SYSTEM §6 is written for Tailwind v3. Current Tailwind is v4.3 and the shadcn CLI targets v4, where theme config lives in CSS `@theme`.
- Claude's input: M1 uses v4 with §6's tokens mapped 1:1 into `src/app/globals.css` (same names and hex values, shadcn variables as `hsl()` colours). The default Tailwind palette is reset so only design-system colours compile. Pinning v3 is possible but would fight current shadcn. **Needs user OK** (recorded as P6).

## Q24. Landing metric card shows sample numbers (resolved 5 Nov 2026: removed before launch; the card now states facts about the beta, and real numbers can return once they exist)
- "2.48M G$ deployed this week" and "14,902 contracts compiled" are mockup values. Shown as "Live" at launch they would be false, and DESIGN_SYSTEM §7 asks for real numbers.
- Claude's input: M1 feeds the card from `src/config/landing-stats.ts` with `isLive: false`, which shows a "Preview" chip. Proposal: wire it to the deployments table (M5) and switch to "Live" then. Also reconsider the metric: "G$ deployed" is unclear; "G$ moved through GoodBuild apps" or "dApps deployed" is easier to defend.

## Q25. "Pre-audited" template copy
- The mockup says templates are "pre-audited". GoodBuild templates are not audited; their OpenZeppelin bases are.
- Claude's input: M1 copy says "built on audited OpenZeppelin contracts" and the eyebrow reads "Audited building blocks". Revert only once templates have their own audit.

## Q26. Credit price vs real build cost (resolved: D13)
- Mockup b shows "≈ 4 G$ per build" and "120 G$ ≈ $0.02". At ~$0.000112/G$ (RESEARCH.md), 4 G$ is about $0.0005. A strong-model build is plausibly $0.05–$1 (UNVERIFIED until the AI_AGENT §8 benchmark runs), i.e. roughly 450–9,000 G$. The daily UBI claim (~126 G$) would not fund one build.
- The UI also shows balances in G$ while CREDITS.md stores USD micro-units and says to show dollars (Q18).
- Claude's input: decide before M3/M6. Proposal: show USD as the primary unit ("$0.42 of build credit") with G$ as the deposit currency; show the per-build estimate from real metered cost; lean on the GoodID free tier for first builds.

## Q27. Mainnet unlock rule
- Mockup b: "Mainnet unlocks after your first verified contract". CONTRACTS_AND_DEPLOYMENT §1: mainnet deploys gated on GoodDollar face verification.
- Claude's input: pick one before M3. Proposal: face verification (it also produces the verified users S5 scores on).

## Q28. Status-dot green
- Mockups b and c use `#35D07F` for status dots; the token is `success #1F9D6B`.
- Claude's input: use the token everywhere (M3 onward).

## Q29. Hero "building" image (resolved)
- DESIGN_SYSTEM §8.1 asked to replace the hero render with a "building" image. M1 first shipped a code-drawn block stack.
- Resolved 4 Nov 2026 by the user: keep the original render `design/landing/assets/hero-b.jpg`. §8.1 updated; the SVG version was removed.

## Q30. Storing the email of email-login users
- AUTH.md says to store the email for email logins. The browser knows it, but the server can't trust a client-supplied email.
- Claude's input: M2 stores no email. Doing it properly means verifying the Magic DID token server-side (D22 already does this on sign-in; Magic returns the email in its user metadata). Proposal: add that when email is actually used (receipts, notifications).

## Q31. Hosting and the geo-block
- The API returns 451 for US and comprehensively sanctioned regions (CU, IR, KP, SY; list UNVERIFIED, confirm with counsel), read from the host's country header (`x-vercel-ip-country` or `cf-ipcountry`). With neither header (other hosts, local dev) only the attestation applies.
- Published app hosts also return 451 for these regions (P19), so a public link isn't viewable there.
- **Running on one VPS with Cloudflare in front (D27);** the plan below is on hold.
- **Host decided (D26):** Vercel in front, Railway behind on its trial first. Vercel sets the country header and applies the block; `EDGE_SECRET` stops anyone reaching Railway directly.
- Claude's input: confirm the country list with counsel. Pages stay viewable everywhere; only sign-in, building and credits are blocked.

## Q32. MiniPay / Valora detection
- The modal marks MiniPay as detected when `window.ethereum.isMiniPay` is set, and connects it as the injected wallet; elsewhere "MiniPay / Valora" falls back to WalletConnect. Not yet tested inside MiniPay (UNVERIFIED), per AUTH.md's pre-M2 check.

## Q33. Home (M3) choices to confirm (resolved: user approved all defaults)
- **Credits pill before M6:** shows "Testnet beta · free" instead of a balance, because the ledger doesn't exist yet. The low (≤10 G$) and zero states are built and tested; M6 supplies the real balance. Still depends on Q26 (G$ vs USD as the main unit).
- **Mainnet copy:** "Mainnet unlocks after GoodDollar face verification" (CONTRACTS_AND_DEPLOYMENT §1), not the mockup's "after your first verified contract". See Q27.
- **Account pill:** follows DESIGN_SYSTEM §3 (white pill, pink dot, address) rather than mockup b's black pill, so it matches the landing and workspace.
- **Chips:** mockup b's "Streaming G$ payroll" is swapped for "Crowdfund with refund", since Superfluid streaming is post-MVP (CREDITS.md §2).
- **Not yet built:** Templates, Deployments and Credits pages (shown as "Soon" in the sidebar) and "View all" (the grid shows the latest 8).

## Q34. `deepseek-chat` vs `deepseek-flash` (resolved: D16)
- On 4 Nov 2026 DeepSeek's pricing page (https://api-docs.deepseek.com/quick_start/pricing) listed only `deepseek-flash` (DeepSeek-V4.1-Flash-1017; $0.30 / $1.20 per MTok input/output at peak, half off-peak) and `deepseek-v4-pro`, and said older names route to the current Flash model. `deepseek-chat` isn't mentioned, so it may stop resolving.
- Claude's input: use `deepseek/deepseek-flash` for `gb-cheap`. Switching is one constant in `MODEL_IDS` in `src/server/agent/model.ts`. Update (D18): `@ai-sdk/deepseek` 3.0.79 lists `deepseek-flash` as a model ID, so it is used as is.

## Q35. Is Celo (and Celo Sepolia) Cancun-compatible? (resolved: D17)
- OpenZeppelin 5.6 uses the MCOPY opcode, so contracts compile for EVM `cancun`. Celo's docs say Celo L2 is "fully EVM-compatible" on the OP Stack but don't name an EVM version (UNVERIFIED, checked 4 Nov 2026).
- Claude's input: M5 simulates every deploy on Celo Sepolia first, which will show it before anyone pays gas. Fallback if Cancun isn't supported: pin an OpenZeppelin release without MCOPY and compile for `shanghai`.

## Q36. Preview depends on CodeSandbox's hosted bundler and the Tailwind CDN
- Sandpack loads its bundler from CodeSandbox, and generated apps load Tailwind's browser build from jsDelivr. If either is down or blocked (some campus or corporate networks), the preview is blank while chat, code and contract views still work.
- **Partly answered by D69 (10 Nov 2026):** when Sandpack fails or stays silent for 20 s, the workspace now shows GoodBuild's own build instead, which needs neither CodeSandbox nor the CDN.
- Claude's input: acceptable for Stage 1. Later options: self-host the Sandpack bundler (supported via `bundlerURL`) and vendor the Tailwind browser build.

## Q37. Workspace chat width
- DESIGN_SYSTEM §4 says a 420px chat panel; mockup c splits 50/50.
- Claude's input: followed the design system (420px, 460px on very wide screens), which leaves more room for the preview. Easy to change.

## Q38. Editing code by hand
- The Code tab is read-only in M4, so the agent's files and checkpoints stay the single source of truth.
- Claude's input: allow manual edits later, saved as their own version.

## Q39. There is no G$ on Celo Sepolia (resolved: D23, deploy a test G$)
- Checked 4 Nov 2026 in GoodProtocol's `releases/deployment.json` (https://github.com/GoodDollar/GoodProtocol/blob/master/releases/deployment.json):
  - `production-celo` (42220): G$ `0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A`, Identity `0xC361A6E67822a0EDc17D899227dd9FC50BD62F42`. Matches the docs (https://docs.gooddollar.org/for-developers/core-contracts).
  - `staging-celo`, `development-celo` and `pre-production-celo` are also on Celo **mainnet** (42220), with their own G$ addresses.
  - The only testnet listed is `alfajores` (44787), which Celo retired on 30 Sep 2025. **No Celo Sepolia (11142220) deployment.**
- So a G$ app deployed to Celo Sepolia has no real G$ to accept, and the M6 credits vault has the same problem on testnet.
- Claude's input: in M5, GoodBuild deploys one **test G$** on Celo Sepolia: an ERC-20 with ERC-677 `transferAndCall`, 18 decimals, and a rate-limited faucet (for example 1,000 test G$ per wallet per day). M5 prefills it as the G$ address for Celo Sepolia deploys, and the production G$ address for mainnet. Ask GoodDollar whether they plan an official Celo Sepolia deployment, and switch to it if so.
- Also confirm with GoodDollar that Celo G$ (a Superfluid SuperToken) implements ERC-677 `transferAndCall`. GoodDollar's antseed-integration relies on it, but the core-contracts page doesn't say (UNVERIFIED).

## Q40. Top-ups (D21): G$ in the UI, treasury design, rate source
- See [TOPUPS.md](TOPUPS.md) §10: D13 vs D21 on showing G$, why convert to G$ at all, the NGN→USD rate source and spread, fee bearer, email at top-up, admin identity, refund policy. Waiting for the user's review.

## Q41. Magic (D22): wallet list and pricing
- Coinbase Wallet is dropped from the connect modal (not in the user's list). Magic's pricing tier and key-export story were not compared; check before launch (UNVERIFIED).

### Template gallery: should templates be "unlockable"? (8 Nov 2026, from the gallery build)
The brief called the section unlockable. Today every template is open. Options: keep open (best for sign-ups), gate a few "premium" ones behind verified or paid credits (touches the credits code), or unlock by publishing a first app. Owner to choose. See [TEMPLATES.md](TEMPLATES.md).

### Files uploaded by an app's visitors (10 Nov 2026, from the app-data upgrades, D79)
The harness plan listed "file uploads" as an app-data upgrade: a visitor of a published app (a member adding a profile photo, a customer attaching a receipt) uploading a file that GoodBuild stores. Claude did **not** build it, and asks the owner to decide first:
- **Moderation and law.** Anyone who can add a file to an app can put illegal or abusive content on a `*.goodbuildit.xyz` address that GoodBuild serves and is responsible for. Records are small JSON and are easy to audit; files are not. It needs, at least: images only, a size cap, type check on the bytes, a report path on the file itself, and a takedown that reaches the file (the current takedown covers apps, not visitor files).
- **Storage.** Visitor files would live in the database now (D65) and Cloudflare R2 later. A free app with open uploads can fill the disk; it needs its own quota, below the 20 MB per-project data limit.
- **Claude's input.** Start narrow if wanted: signed-in visitors only (never anonymous), images only up to about 300 KB, stored per wallet and counted in the wallet's 2 MB, served from the app's own host with `nosniff` and no scripting, and removed with the wallet's data. The owner's own uploads (logos, sounds, fonts, models) already work (D78); this question is only about visitors'.


## Q42. Should the builder look at its own page, and should the strong model write first builds? (raised by the audit, 10 Nov 2026)
- **The builder couldn't see what it built.** Answered by D87 (10 Nov 2026): the review is built and off by default. Still open: whether to turn it on, which the evals decide.
- **D19 (DeepSeek builds, Claude fixes) was chosen on cost before quality was measured.** Design judgement is where the models differ most. Claude's input: three eval runs (today's routing, strong for the first build only, strong for every build) and decide on cost per good build.
- **Both wait on the eval baseline**, which has never been run with real models. Details: [AUDIT_2026-11-10.md](AUDIT_2026-11-10.md) section 3.

## Q43. React Bits' licence on GoodBuild's own landing page (raised by D84)
`src/components/react-bits/BlurText.tsx` is React Bits code (MIT with the Commons Clause) on the landing page of a paid product. The Commons Clause restricts selling a product whose value derives substantially from the software; one hero animation is unlikely to be that, but it is the owner's call. The motion kit's `SplitText` does the same job and could replace it.

## Q44. Games: right first time (raised 11 Nov 2026 after the owner's Neon Drift test build)
A MiniPay car racer with a leaderboard and G$ store took 7 versions. Claude traced most retries to GoodBuild itself: `GameCanvas` never draws while paused, so every start screen is blank; the game guide's leaderboard needs a wallet sign-in that the MiniPay guide forbids; the planner never asks about obstacles, power-ups or NPCs; the run check plays for one second and can't tell a flat canvas from a game. The proposed fix, in phases, with the owner's open choices (plan card count, leaderboard default, G$ inside MiniPay): [GAMES_PLAN.md](GAMES_PLAN.md). Phases A to F are built (D93 to D95). The owner chose a wallet-only leaderboard (hybrid for MiniPay). Still open: phase G (evals). G$ inside MiniPay (E3) was tested by the owner and works. and the v4 wallet failure, which needs the build transcript.

## Q45. Game templates and checks for every kind of game (raised 17 Nov 2026)
The owner asked for 2D and 3D game templates and chose level L2 (templates, checks that judge puzzle and quiz games by their own rules, and 3D games tested like 2D ones). Ten game requests GoodBuild can't handle yet, the plan, the template list and three questions (go-ahead, template list, sideways-only games): [GAMES_PLAN.md](GAMES_PLAN.md) Part 2.

## Q46. The run check can't tell "the player moved" from "the controls moved the player" (raised 17 Nov 2026 by D117; partly built in D118)
Built for games that move the player all the time (gravity: a dead Cave flyer is caught every time), D118. **Still open:** games that move the player only now and then, like Kart track, whose kart moves by itself only when it hits a tyre wall. A Kart track with dead steering still passes. Since D119 the check reports dead controls only for hold games: keys or touch steering that seems dead is left unjudged with a note, because a busy checker made working drag steering look dead. Judging every game that declares keys would catch it, but could tell people their working controls are broken (a maze player in a corridor can't step sideways). Possible next step: a longer quiet stretch for games whose player moved only in jumps. Owner's call whether it's worth the extra seconds per check.

## Q47. What a non-technical person sees during a build (raised 21 Nov 2026, after D162)
Claude audited the build screen and found 14 places where developer words, raw errors or two competing buttons reach the person, and compared GPT Engineer's and Codex's tools. The owner approved the plan and the mock and asked for one problem card with one button: [BUILD_CLARITY_PLAN.md](BUILD_CLARITY_PLAN.md). Built as D164. The owner chose that a second repair runs on credits from the same button, with the cost shown only beside the prompt box (B2).

## Q48. Ambassador cash-out to Naira: what still needs the owner (raised 26 Nov 2026 by D179)
1. **Which GoodCash key is in production?** Cash out needs the secret key (`gc_sk_live_...`). If production only holds the publishable key (`gc_pk_`), the Cash out button stays hidden. Not visible from the code; please check.
2. **Is the webhook registered?** Optional. Without `GOODCASH_WEBHOOK_SECRET` the page asks GoodCash for the status itself. To register: `PUT /v1/webhooks` with `https://<domain>/api/goodcash/webhook`, keep the `whsec_` secret it returns once.
3. **Network fee (a little CELO).** The person's wallet pays the fee in CELO, not G$. The button warns when GoodCash says the wallet is short and links to Telegram. The gas grant (D41/D124) covers votes and deploys only; adding "cash out" as a third reason needs a change to the `gas_grants` rules and a budget. Not built. Many email wallets will hold no CELO, so this is the likeliest place for people to get stuck.
4. **Poster wording and the real rate.** See D179. Someone with live access should read one live quote for 25,000 G$ and decide whether "about ₦2,500" holds, or set G$ per friend to match.
5. **Admin screen.** Admins see each payout's cash-out line in the ambassador detail, but there is no cash-out list or totals page yet.
6. **Telegram alert.** Uses the support bot and chat (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_SUPPORT_CHAT_ID`). The owner asked for a Telegram bot; if admins should get it in a separate admin chat, that needs its own chat id.


## Q-D208. Disclosure and FlowState sign-off for the 28-day build vote
- Ideas so far: the vote moves all of a person's FlowState points, including those given to other projects, with no on-screen notice (D208). Options: a one-line notice on Build today, a first-time consent tick, or leave it to /terms. FlowState's written confirmation of the agreement is also not on file. GoodCash must be set in FLOWSTATE_GOODCASH_RECIPIENT and be an active council recipient before any points go to it.
- Claude's input: a one-line notice plus a "don't move my votes" opt-out would remove the main risk at little cost.

## Q-GD1. GoodDrops campaign vote terms (12 Dec 2026)
**Answered 14 Dec 2026 (D235):** the streak vote stays as it is (all points, other projects set to 0) and now goes 100% to GoodBuildIt. The vote gates stay on. The GoodDrops founder still has to be told.
The GoodDrops founder asked for two things.

**1. "Neither app ever moves votes a person already gave to another project."**
- He believes GoodBuild already works this way. That was true of the hackathon one-tap vote (D222), which only added free points. **Since D262 (22 Dec 2026) it also moves votes given to other projects.**
- It is **not** true of the 28-day streak vote (D208). Every build moves all of a person's FlowState points 50/50 to GoodBuildIt and GoodCash, and sets every other project to 0. `/terms` says so.
- So a GoodDrops player who joins the streak would lose their votes for GoodDrops on their first build.
- Options:
  - (a) Change the streak vote to use free points only, like D222. This also settles Q-D208.
  - (b) Turn the streak vote off for the campaign.
  - (c) Keep it and tell him.

**2. Switch off "vote for GoodBuild to get credits or win" from 14 Dec to 18 Jan.**
These are the vote gates:
- Welcome credits (D125). `WELCOME_REQUIRES_VOTE=off` already switches this one off.
- Hackathon free credits: `flowstate_required` in `/api/hackathon`. No switch yet.
- Voting before submitting a hackathon entry (D131).
- Approvals needing a vote (`vote-list.tsx`).
- The FAQ answer "Do I have to vote to get credits? Yes".

**Also:**
- He says FlowState's rules don't allow rewards for voting. This is not verified here, but D208 flagged the same risk.
- He now asks for a "weekly list", while round 3 agreed a nightly list plus G$, with daily drops from 21 Dec. Confirm which one with him.

## Q-GAS1. Make the 28-day build's daily transaction cheaper (raised 21 Dec 2026, after the 20 Dec gas fund review). **Decided 21 Dec 2026: option A, see D252** (first four apps built; the other app days to follow)
**What we measured on Celo (Blockscout, every successful `complete` on GoodBuildDaily `0xA043…0361`, 10 to 20 Dec 2026):**
- 962 transactions, 180.8 CELO in network fees. Not all of it came from the gas wallet: MiniPay people pay in USDm and some pay with their own CELO, so the gas wallet's share is an estimate (the review said about 168 CELO).
- **Game days already cost almost nothing.** The 14 even days are games with no contract: 441 transactions, 2.3 CELO in total, about 0.005 CELO each.
- **All the cost is the 14 app days** (the odd days, which put a real contract on Celo): 521 transactions, 178.5 CELO, about **0.34 CELO each** (1.05M to 2.28M gas, 1.78M on average, at the 200 gwei base fee). That is about 47 app days a day, or **about 16 CELO a day**.
- So "only deploy on some days" is already how it works. The question is how to make an app day cheaper.

**What the day has to prove (today):** the person's own wallet calls `complete` on GoodBuildDaily, the server reads the `DayCompleted` event, and on app days checks that the product landed at the address it predicted, owned by that wallet. That call to a registered address is also what counts the person on the GoodData S5 board.

**Option A (recommended): one shared master copy per app, each person gets a tiny pointer to it.**
- GoodBuild puts the 14 app contracts (and the small contracts they create, like the tip jar's pot) on Celo once, from the owner wallet. Each person's app day then deploys a tiny contract (45 bytes) that points at the master copy and sets up their own details (their wallet as owner, the G$ token, the poll question) in the same transaction.
- **GoodBuildDaily does not change.** `complete` already deploys whatever code it is given, so the server just sends the small pointer's code instead of the full contract. Same address, same event, same S5 counting, no FlowState change.
- **Saving (estimate, UNVERIFIED until measured in the local test chain `owner.test.ts` uses):** about 150k to 350k gas a day instead of 1.78M, so about 0.03 to 0.07 CELO. **About 13 to 14.5 CELO a day saved (80 to 90%).** One-time cost: about 5 to 8 CELO to put the master copies on Celo.
- **For users:** nothing changes. Same tap, same screens, they still get their own app at their own address that they own. Using the app later (tipping, voting) costs them a tiny bit more each time (a few thousand gas).
- **For S5:** the person still calls the registered daily contract, so they are counted exactly as now. Each person still gets a real contract of their own, so if GoodDollar also counts contracts deployed (UNVERIFIED), that number holds too.
- **The work (about 3 to 5 days, not audited):** rewrite the 14 app contracts so they are set up by a setup step instead of their constructor (the governor and voting token in day 21 need OpenZeppelin's version built for this), lock each master copy so nobody can set it up, make the child contracts pointers too, and change `prepareDay`, `predict`, and the Sourcify step (verify the 14 masters once; Blockscout shows each person's app as a pointer to a verified master; the child-contract search in `verify.ts` changes). Day 3's poll writes the question into the contract today (`edits.ts`), so it moves into the setup step. Apps already on Celo are untouched; people mid-streak just get the cheap version from the next app day.
- **Risk:** these contracts hold real G$ (tip jars, escrow, staking, treasury), and the setup step is a new way to get them wrong. Each product's existing exploit tests must pass against the pointer version before it ships.

**Option B: apps share one big contract, no contract per person.**
- GoodBuild puts one shared contract per app on Celo once (one tip jar contract with a separate jar for each person, and so on). App days send `complete` with no code, like game days do now.
- **Saving:** about 0.005 CELO a day, **about 15.8 CELO a day saved (98%).**
- **For users:** they no longer get "their own app on Celo" at their own address; their app is a page inside GoodBuild's shared contract. Every person's money sits in one contract, so one bug hits everyone. Bigger rewrite than A (each contract must keep many people's apps apart), and the address sync, Sourcify and hackathon entries built around "your own deploy" all change.
- **For S5:** people are still counted (they still call the daily contract). No new contracts are deployed per person, which only matters if GoodDollar scores that (UNVERIFIED).

**Option C: quick stopgap, make the existing contracts smaller.**
- Compile the 14 contracts for size and trim what they don't need (long error messages, unused features), keeping one full contract per person.
- **Saving (UNVERIFIED, a guess until measured):** 10 to 30%, about 2 to 5 CELO a day. Small code change, nothing changes for users or S5. Worth doing only if A has to wait.

**Recommendation: A.** It keeps nearly all the saving of B while nothing changes for users or for the S5 counting, and the streak contract stays as it is. Do A one app at a time, starting with the most used and most expensive days, measuring gas in the local test chain before each one ships. **Decision needed from the owner:** A, B, C, or keep it as it is.

## Q-GAMES1. Endless games, power-ups, a G$ store and a GoodBuild Arcade (raised 28 Dec 2026, asked for by the owner)
- Plan: [GAMES_ECONOMY_PLAN.md](GAMES_ECONOMY_PLAN.md). The owner chose level 2 on 28 Dec 2026 (D274).
- **For the owner:** who gets the sales (the builder, all of it, recommended), whether old games get an optional upgrade (recommended), and the most CELO a day GoodBuild may spend on play fees. Answered on 29 Dec 2026: every play is recorded, not only saved runs (D275).
- **UNVERIFIED:** whether S5 will register the new contract, whether MiniPay can sign a G$ `permit`, whether an email wallet sends a play without a pop-up, how many times a day people play, and prize rules in Nigeria.
