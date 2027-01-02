import { ContactLine, LegalPage } from "@/components/legal/legal-page";

export const metadata = { title: "Privacy · GoodBuild", description: "What GoodBuild collects and who it goes to." };

export default function PrivacyPage() {
  return (
    <LegalPage eyebrow="Privacy" title="Privacy" intro="What GoodBuild keeps, and who else sees it.">
      <h2>What we keep</h2>
      <ul>
        <li>Your wallet address, and that you confirmed you are 18 or over and not a US person.</li>
        <li>Your prompts, chat, uploaded files and the code generated for your projects.</li>
        <li>Your deployments and published apps, and how much AI each build used.</li>
        <li>If you register after following a tagged partner link, we keep its partner name with your new account to count referrals in aggregate. We do not share individual referral records with the partner or use them for rewards.</li>
        <li>What you ask our Telegram helper bot and what it answers, so it can follow the conversation. These chats are deleted after 7 days. We keep a list of the questions people ask it for longer, so we can improve the answers.</li>
      </ul>
      <h2>Who else sees it</h2>
      <ul>
        <li>AI providers (Anthropic, DeepSeek, and independent AI sellers we reach through AntSeed) receive your prompts, files and code to build your app.</li>
        <li>Magic handles email sign-in and your email wallet, so it receives your email address.</li>
        <li>WalletConnect, if you connect through it.</li>
        <li>GitHub, if you connect it: we keep your GitHub username and an encrypted access token, and send an app&apos;s files to a public repository in your account. That repository is public, so anyone can read it. You can disconnect in Settings.</li>
        <li>Sourcify receives your contract&apos;s source code when it is verified.</li>
        <li>Resend sends sign-in codes for apps that offer email sign-in, so it receives the email address and the code. It also sends the support tickets you submit, so it receives your email, your message and your country.</li>
        <li>Telegram receives the same support ticket, because we read tickets there. It also carries your messages with our helper bot, and DeepSeek receives them to write the answers.</li>
        <li>Cloudflare sits in front of GoodBuild and its published apps, so it handles every request, including your IP address.</li>
      </ul>
      <h2>What is public</h2>
      <p>Anything on a blockchain is public and permanent, including deployed contracts and your wallet address. Verified source code and published apps are public too.</p>
      <h2>When you use an app published on GoodBuild</h2>
      <p>Apps on GoodBuild addresses are made by their creators. Some save data for you after you connect your wallet, and some forms, such as bookings, can be sent without signing in. For those apps:</p>
      <ul>
        <li>
          <strong>What is stored:</strong> your wallet address or email address if you signed in, what you save or send in the app, and when. Your email address is kept for that one app, and other visitors and the app&apos;s owner never see it unless you type it into a form. If you didn&apos;t sign in, the app gets a random id for your browser instead, kept in a cookie. GoodBuild stores it on its own server, separately for each app.
        </li>
        <li>
          <strong>Who can see it:</strong> you, and the app itself while you are signed in to it. The app&apos;s code can use what you saved, so only save what you&apos;re happy to share with that app. Some apps have public parts, such as posts, which anyone can read. If you send something to the app&apos;s owner, such as a booking or a message, the owner can read it, and the form should say so. Otherwise the owner sees totals only, not your private records. People who run GoodBuild can access the server.
        </li>
        <li>
          <strong>Your IP address</strong> is used for a short time to stop abuse, for example too many requests in a minute, and is not saved with your data.
        </li>
        <li>
          <strong>How long it&apos;s kept:</strong> until you, the app&apos;s creator or GoodBuild deletes it. Deleted data can stay in our backups for up to 7 days.
        </li>
        <li>
          <strong>Deleting it:</strong> use the app&apos;s delete option if it has one, or write to <ContactLine /> with the app&apos;s address and your wallet address.
        </li>
      </ul>
      <p>The app preview inside GoodBuild keeps test data in your browser only, and none of it reaches our server.</p>
      <h2>Cookies</h2>
      <p>One cookie keeps you signed in, and another protects the sign-in step. If you sign in to a published app, that app gets its own cookie, which lasts up to 7 days and works only on that app. A tagged partner link can also save the partner name in your browser&apos;s tab storage. The referral marker is valid for up to 24 hours and consumed at sign-in. We don&apos;t use advertising cookies.</p>
      <h2>Your data</h2>
      <p>
        To see or delete your data, write to <ContactLine />. We can&apos;t remove anything already on a blockchain.
      </p>
    </LegalPage>
  );
}
