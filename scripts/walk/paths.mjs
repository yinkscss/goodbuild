// The feature map: what people do on GoodBuild, how the walk does it, and what proves it worked.
// `pnpm walk` runs it on a phone and a laptop. src/walk/feature-map.test.ts fails when a page of the app is
// in neither PATHS nor NOT_WALKED, so a new screen can't be forgotten.
//
// Rules for a step: do what a person does (tap, type), then check two things, what the screen says and what
// was saved. `w` is one screen's walker (scripts/walk/walker.mjs). Steps share one signed-in person, in order.
import assert from "node:assert/strict";

// A plain website: the scripted builder still writes its contract app the old way, contract first, and is refused.
const IDEA = "A website for our football club";
/** Words in the page the scripted builder writes (DEMO_SITE in src/server/agent/demo-model.ts). */
const BUILT = /This week's menu/;

/**
 * Pages anyone can open: [address, the page's own heading].
 * @type {[string, RegExp][]}
 */
export const PUBLIC_PAGES = [
  ["/", /Say it/i],
  ["/templates", /Build your next idea from a template/i],
  ["/apps", /Explore live apps/i],
  ["/showcase", /Shipped on Celo/i],
  ["/hackathon", /Build it/i],
  ["/hackathon/projects", /Built by people/i],
  ["/hackathon/submit", /belongs here/i],
  ["/blog", /Build apps with AI, on Celo/i],
  ["/docs", /How GoodBuild works/i],
  ["/stats", /GoodBuild in numbers/i],
  ["/support", /^Support$/i],
  ["/report", /Report an app/i],
  ["/privacy", /^Privacy$/i],
  ["/terms", /Terms of use/i],
];

export const PATHS = [
  {
    id: "public",
    name: "Look around without signing in",
    pages: PUBLIC_PAGES.map(([p]) => p),
    steps: PUBLIC_PAGES.map(([address, words]) => ({
      name: `Open ${address}`,
      run: async (w) => {
        const status = await w.open(address);
        assert.equal(status, 200, `${address} answered ${status}`);
        await w.heading(words);
      },
    })),
  },
  {
    id: "closed-doors",
    name: "Wrong turns are handled",
    pages: [],
    steps: [
      { name: "An address that doesn't exist says so", run: async (w) => assert.equal(await w.open("/no-such-page-here"), 404) },
      {
        name: "Signed out, the app sends you to the front page",
        run: async (w) => {
          await w.open("/home");
          assert.equal(new URL(w.page.url()).pathname, "/", `ended up on ${w.page.url()}`);
        },
      },
      { name: "Signed out, the server gives nobody's data away", run: async (w) => assert.equal((await w.api("/api/daily")).status, 401) },
      {
        name: "A support ticket with no message is refused",
        run: async (w) => {
          await w.open("/support");
          await w.page.getByRole("textbox", { name: /^Your email/ }).first().fill("walk@example.com");
          await w.tap(w.page.getByRole("button", { name: "Send ticket" }));
          await w.page.locator("form").getByRole("alert").waitFor();
        },
      },
    ],
  },
  {
    id: "sign-in",
    name: "Type an idea and sign in",
    pages: ["/", "/p/[id]"],
    stopIfBroken: true, // everything after this needs a signed-in person with a project
    steps: [
      {
        name: "Type an idea on the front page and send it",
        run: async (w) => {
          await w.open("/");
          await w.page.locator("#build textarea").fill(IDEA);
          await w.tap(w.page.locator("#build").getByRole("button", { name: "Build it" }));
          await w.page.getByRole("dialog").getByText("Sign in to send").waitFor();
        },
      },
      {
        name: "Without confirming 18+, sign-in is refused",
        run: async (w) => {
          await w.tap(w.page.getByRole("dialog").getByRole("button", { name: /MetaMask/ }));
          await w.page.getByRole("dialog").getByText(/Please confirm you're 18 or older/).waitFor();
          assert.equal(w.signatures, 0, "the wallet was asked to sign before the 18+ box was ticked");
        },
      },
      {
        name: "Confirm, sign with the wallet, and land in the project",
        run: async (w) => {
          await w.page.getByRole("dialog").getByRole("checkbox").check();
          await w.tap(w.page.getByRole("dialog").getByRole("button", { name: /MetaMask/ }));
          await w.page.waitForURL(/\/p\/[0-9a-f-]{36}/, { timeout: 45_000 });
          w.projectId = new URL(w.page.url()).pathname.split("/")[2];
          await w.sees(IDEA);
          const saved = await w.json(`/api/projects/${w.projectId}`);
          assert.ok(saved.messages.some((m) => String(m.content).includes(IDEA)), "the idea wasn't saved with the project");
        },
      },
      {
        name: "Nobody else can open the project",
        run: async (w) => assert.ok([401, 403, 404].includes((await w.stranger(`/api/projects/${w.projectId}`)).status), "a stranger got the project"),
      },
    ],
  },
  {
    id: "build",
    name: "Build the app, use it and publish it",
    pages: ["/p/[id]"],
    steps: [
      {
        name: "The builder asks, then builds",
        stopIfBroken: true,
        run: async (w) => {
          const s = await w.built();
          assert.ok(Object.keys(s.files ?? {}).includes("src/App.tsx"), "the build saved no app");
          assert.notEqual(s.messages.at(-1)?.status, "error", "the build ended in an error");
        },
      },
      {
        // ?preview=own: GoodBuild's own preview. The usual one runs on CodeSandbox's servers, which a check can't rely on.
        name: "The finished app runs in the preview",
        run: async (w) => {
          await w.open(`/p/${w.projectId}?preview=own`);
          if (w.phone) await w.tap(w.page.getByRole("tab", { name: "preview", exact: true }));
          const app = w.page.frameLocator('iframe[title="App preview"]');
          await app.locator("#root > *").first().waitFor({ timeout: 45_000 });
          await app.getByText(BUILT).waitFor();
        },
      },
      {
        name: "Publishing needs the box ticked first",
        run: async (w) => {
          await w.tap(w.page.getByRole("button", { name: "Publish", exact: true }).first());
          const dialog = w.page.getByRole("dialog");
          await dialog.getByLabel("Address").waitFor();
          assert.ok(await dialog.getByRole("button", { name: "Publish", exact: true }).isDisabled(), "Publish works without agreeing");
        },
      },
      {
        name: "Publish, and the app opens on its own address",
        run: async (w) => {
          const dialog = w.page.getByRole("dialog");
          // Its own address: the phone and the laptop publish at the same time, and an address can't be shared.
          await dialog.getByLabel("Address").fill(`walk-${w.screen}`);
          await dialog.getByRole("checkbox").check();
          await w.tap(dialog.getByRole("button", { name: "Publish", exact: true }));
          const link = dialog.getByRole("link", { name: /Open app/ });
          await link.waitFor({ timeout: 45_000 });
          const url = await link.getAttribute("href");
          assert.equal((await w.json(`/api/projects/${w.projectId}/publish`)).live, true, "the server doesn't have it as live");
          const text = await w.visit(url, "published-app");
          assert.match(text, BUILT, "the published app isn't the one that was built");
        },
      },
    ],
  },
  {
    id: "daily",
    name: "The 28-day build",
    pages: ["/home/daily"],
    steps: [
      {
        name: "First visit asks for a name, and it's saved",
        run: async (w) => {
          await w.open("/home/daily");
          await w.page.getByRole("dialog").getByText("What should we call you?").waitFor();
          await w.page.getByRole("dialog").getByRole("textbox").fill("Walk Tester");
          await w.tap(w.page.getByRole("dialog").getByRole("button", { name: /Start my streak/ }));
          await w.page.getByRole("dialog").waitFor({ state: "hidden" });
          await w.open("/home/daily");
          await w.sees(/Day 1 of 28/i);
          assert.equal(await w.page.getByText("What should we call you?").count(), 0, "it asked for the name again: it wasn't saved");
        },
      },
      {
        name: "Without the GoodDollar check, no build and no reward",
        run: async (w) => {
          await w.sees(/Verify with GoodDollar/i);
          const { status } = await w.json("/api/daily");
          assert.equal(status.verified, false);
          assert.equal(status.earnedGd, 0);
          assert.equal(status.completed.length, 0);
        },
      },
      {
        name: "Cash out opens",
        run: async (w) => {
          await w.open("/home/daily?cashout=1");
          await w.page.getByRole("dialog").getByText(/Cash out/i).first().waitFor();
        },
      },
    ],
  },
  {
    id: "account",
    name: "Around the account",
    pages: ["/home", "/credits", "/deployments", "/settings", "/home/referrals", "/r/[code]"],
    steps: [
      {
        name: "Home lists the project, and it opens",
        run: async (w) => {
          await w.open("/home");
          // Someone with no credits is told how to get some, over the page. Close it like they would.
          await w.page.getByRole("dialog").getByText("Get credits to start building").waitFor();
          await w.tap(w.page.getByRole("dialog").getByRole("button", { name: "Close" }));
          await w.heading(/What are we/i);
          await w.picture("home");
          await w.tap(w.page.locator(`a[href="/p/${w.projectId}"]`).filter({ visible: true }).first());
          await w.page.waitForURL(new RegExp(w.projectId));
        },
      },
      { name: "Credits shows a balance and a way to add more", run: async (w) => (await w.open("/credits"), await w.heading(/Credits pay for your AI builds/i), await w.sees(/Available/i), await w.page.locator("main").getByRole("button", { name: "Add credits" }).filter({ visible: true }).first().waitFor()) },
      { name: "Deployments", run: async (w) => (await w.open("/deployments"), await w.heading(/Your contracts, live on Celo/i)) },
      {
        name: "Every settings tab opens",
        run: async (w) => {
          await w.open("/settings");
          for (const tab of ["Contracts", "Admin functions", "Data", "GitHub", "Preferences", "Apps"]) {
            await w.tap(w.page.getByRole("tab", { name: tab, exact: true }));
            await w.settled();
            assert.ok((await w.page.getByRole("tabpanel").innerText()).trim(), `the ${tab} tab is empty`);
          }
        },
      },
      {
        name: "Referrals asks for the face check before giving a link",
        run: async (w) => {
          await w.open("/home/referrals");
          await w.heading(/Referrals/);
          assert.equal(await w.json("/api/referral"), null, "an unverified person got an invite link");
        },
      },
      {
        name: "A friend's invite link opens",
        run: async (w) => {
          const text = await w.visit(`${w.base}/r/ABCDEFGH`, "invite-page", { signedOut: true });
          assert.match(text, /A friend invited you/i);
        },
      },
    ],
  },
  {
    id: "hackathon",
    name: "The hackathon",
    pages: ["/home/hackathon", "/home/hackathon/project", "/home/hackathon/leaderboard", "/home/hackathon/vote"],
    steps: [
      { name: "Get started", run: async (w) => (await w.open("/home/hackathon"), await w.heading(/Verify with GoodDollar/i)) },
      ...[["My project", "/project", /My project/i], ["Leaderboard", "/leaderboard", /Leaderboard/i], ["Vote", "/vote", /Vote on projects/i]].map(([label, tail, heading]) => ({
        name: `${label} tab`,
        run: async (w) => {
          await w.tap(w.page.getByRole("navigation", { name: "Hackathon sections" }).getByRole("link", { name: label, exact: true }));
          await w.page.waitForURL(`**/home/hackathon${tail}`);
          await w.heading(heading);
        },
      })),
    ],
  },
];

/** Pages the walk doesn't open, each with the reason. */
export const NOT_WALKED = {
  "/blog/[slug]": "One article; the blog list is opened.",
  "/dev/preview": "Only exists for developers.",
  "/dev/test-gd": "Only exists for developers.",
  "/f/[slug]": "The friend steps end in a real G$ vote.",
  "/hackathon/admin": "Owner only.",
  "/hackathon/admin/ai-credits": "Owner only, and it spends G$.",
  "/hackathon/admin/follow-claims": "Owner only.",
  "/hackathon/admin/prize-batches": "Owner only.",
  "/hackathon/admin/prize-claims": "Owner only.",
  "/hackathon/admin/reward-bank": "Owner only, and it pays people.",
  "/home/referrals/admin": "Owner only, and it pays people.",
  "/p/[id]/preview": "The preview in its own tab; the same preview is checked inside the project.",
  "/s/[code]": "Sharing and remix aren't walked yet.",
};

/** What a green walk does not prove. Printed in every report, so nobody reads more into it. */
export const STILL_BY_HAND = [
  "Email sign-in (a real code is emailed) and real wallet apps: the wallet here is a stand-in.",
  "Building an app with a contract, and asking for a change to a built app: only a plain website is built.",
  "Real AI builds: the builder follows a script. Use scripts/live-check.mjs (spends AI credit).",
  "The GoodDollar face check, and everything behind it: a day's build, votes and rewards.",
  "Real money: deploying to Celo, buying credits, cash out and airtime.",
  "Sending a real support ticket.",
  "The usual preview, which runs on CodeSandbox's servers.",
];
