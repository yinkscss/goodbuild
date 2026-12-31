# Wallets and the deployer wallet

## What is the deployer wallet?
The deployer wallet is the wallet you were signed in with on GoodBuildIt when you tapped Deploy and signed. It is the wallet that put your app's contract on Celo. GoodBuildIt doesn't make a separate deployer wallet for you, and it never holds the keys of any wallet. To connect with your deployer wallet, just sign in on goodbuildit.xyz the same way you did when you deployed: the same email, or the same wallet app.

## Which wallet owns my app's contract?
The wallet that deployed it. In apps GoodBuildIt builds, the deployer is the contract's owner, so any owner-only buttons only work for that wallet. If your app made a token, the deployer wallet holds all of the tokens after deploy. Your app's owner view (for example, every booking or message people sent) also shows when you are signed in with that same wallet.

## I signed in with email. Where is my deployer wallet?
When you sign in with email, GoodBuildIt gives you an email wallet, and that is the wallet that signed your deploy. Sign in again with the same email and tap your wallet at the top of the site to see and copy its address. It is a different wallet from MetaMask, MiniPay or any other wallet app, with its own address and its own G$ and CELO. If you used "Continue with GoodDrops" or "Continue with GoodCash", it is the same wallet you have on that app.

## Which ways can I sign in to GoodBuildIt?
You can sign in with your email, or connect a wallet app: MetaMask, OKX Wallet, MiniPay or Valora, or WalletConnect for other wallet apps. Each way in is its own wallet with its own address. Use the same one every time, because the wallet you deploy with owns the app, and the wallet you verify with is the one that counts as verified.

## How do I connect my deployer wallet to my published app?
Open your app's link and tap its Connect button. A published app lists wallet apps: the browser wallets you have, WalletConnect for phone wallets like MetaMask or Valora, and MiniPay, which connects on its own. Pick the same wallet you deployed with. An email wallet is not on that list, so if you deployed with email, ask in this group and the team will help you.

## Can I use my email wallet in MetaMask? (draft)
Owner to confirm before this loads: is "Export private key" turned on for email wallets on our Magic plan (docs/AUTH.md marks it unverified), and do we want the bot to point people to it in a public group? It is not offered for GoodDrops or GoodCash sign-ins.
If you signed in with your own email on GoodBuildIt, tap your wallet at the top of the site and choose Export private key. It shows your key on your screen. Import it into MetaMask to use the same wallet there, for example to connect it to your published app. Never send your private key to anyone, never paste it into a chat or a website, and nobody from the team will ever ask for it.
