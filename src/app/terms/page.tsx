import { APPROVAL_RULES } from "@/lib/hackathon-vote";
import { ContactLine, LegalPage } from "@/components/legal/legal-page";

export const metadata = { title: "Terms · GoodBuild", description: "The terms for using GoodBuild." };

export default function TermsPage() {
  return (
    <LegalPage eyebrow="Terms" title="Terms of use" intro="The rules for using GoodBuild.">
      <h2>Who can use GoodBuild</h2>
      <p>You must be 18 or over and not a US person. GoodBuild isn&apos;t available in some regions.</p>
      <h2>What you can build</h2>
      <ul>
        <li>No sports betting apps.</li>
        <li>Nothing illegal, and nothing that deceives people or takes their money or data.</li>
        <li>Nothing aimed at people under 18 or at US persons.</li>
      </ul>
      <h2>Generated code is unaudited</h2>
      <p>AI writes the contracts and apps, and nobody at GoodBuild reviews them. They can contain mistakes that lose funds. Check anything you deploy, and you are responsible for what you deploy and publish.</p>
      <h2>Your wallet and your contracts</h2>
      <p>GoodBuild never holds your private keys. Your wallet signs each deploy and pays its network fee (except in the 28-day build, below). Blockchain transactions can&apos;t be undone, and GoodBuild can&apos;t change or remove a deployed contract.</p>
      <h2>The 28-day build: how it works</h2>
      <ul>
        <li>Only people who have face-verified with GoodDollar can join.</li>
        <li>GoodBuild pays the network fees for streak builds, cash outs and airtime when you qualify for fee cover; no credits are used.</li>
        <li>Each build is published to GoodBuild&apos;s app listing, so anyone can open it.</li>
        <li>By taking part, your FlowState voting points for each weekly round are allocated to GoodBuildIt as part of each build. This includes points you had given to other projects. Your wallet signs that vote; GoodBuild never holds your keys.</li>
        <li>G$ rewards are how GoodBuild pays people for taking part. Each day&apos;s rewards come from one reward bank, shown in the app. It&apos;s shared by everyone who builds in that day&apos;s reward time, up to a limit for each person. Longer streaks get more, in levels shown in the app. The highest levels may be paid from a separate daily amount, up to a limit shown in the app. The amount changes from day to day, and some days may have no bank.</li>
        <li>Adding one of your 28-day builds to the hackathon earns a small G$ bonus, once a day, while that bonus is running.</li>
        <li>If you send a screenshot to claim the follow bonus, an automated AI model checks it. If it can&apos;t tell, someone at GoodBuild looks at it. We delete the picture as soon as the claim is decided, or after 14 days, and never keep it otherwise.</li>
      </ul>
      <h2>Voting for GoodBuild</h2>
      <p>When you tap to vote for or support GoodBuild on FlowState, all your FlowState voting points move to GoodBuildIt. This includes points you had given to other projects. If you already support GoodBuildIt and have no points left to give, your votes stay as they are. Your wallet signs any vote; GoodBuild never holds your keys. You can change your votes on FlowState at any time.</p>
      <h2>Hackathon approvals</h2>
      <p>{APPROVAL_RULES}</p>
      <h2>Published apps</h2>
      <p>Published apps are public and made by their creators, not by GoodBuild. We can take down an app that breaks these terms. That removes its page, not its contracts.</p>
      <h2>Data your published app saves</h2>
      <p>A published app can save data for its visitors. Some parts need them to sign in, with their wallet or with a code sent to their email, and forms such as bookings or contact messages can be sent without signing in. GoodBuild stores that data for you. If your app saves visitors&apos; data:</p>
      <ul>
        <li>You are responsible for what your app asks for and how it uses it. Tell visitors what you save and why.</li>
        <li>Don&apos;t collect passwords, card or bank details, government ID numbers, health information, or anything about people under 18.</li>
        <li>Only collect what the app needs. Don&apos;t sell visitors&apos; data or use it to deceive them.</li>
        <li>You can read what visitors send to you, such as bookings and messages, in the Backend window, only where your app&apos;s rules make you a reader and the form tells visitors so. You can&apos;t read visitors&apos; private records. You can delete entries, or all of your app&apos;s data.</li>
        <li>Keep what visitors send you private. Use it only for the reason they sent it.</li>
        <li>Each app has limits on how much it can store. We can refuse writes over those limits.</li>
        <li>If we take down your app, its data stays for review, and we can delete it. Data is also deleted if your project is deleted.</li>
      </ul>
      <p>Saved data can be lost. Don&apos;t use a published app as the only copy of anything important.</p>
      <h2>No guarantees</h2>
      <p>The service is provided as it is, can change or stop, and may lose data. Testnet tokens have no value.</p>
      <h2>Contact</h2>
      <p>
        Reach us at <ContactLine />.
      </p>
    </LegalPage>
  );
}
