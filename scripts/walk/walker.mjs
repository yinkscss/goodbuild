// One screen's walker: a browser with a stand-in wallet, the things a person does, and the checks every step gets
// for free (nothing crashed, nothing wider than the screen, nothing still loading, no "we couldn't load").
import assert from "node:assert/strict";
import path from "node:path";

export const SCREENS = {
  phone: { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  laptop: { viewport: { width: 1366, height: 800 } },
};
const WAIT = 12_000;

export class Walker {
  signatures = 0;
  projectId = "";
  problems = [];
  shots = 0;

  static async start({ browser, screen, base, out, account }) {
    const w = new Walker();
    Object.assign(w, { browser, screen, base, out, phone: screen === "phone" });
    w.context = await w.newContext();
    // The stand-in wallet signs people in and nothing else: any request to send money is refused.
    await w.context.exposeFunction("__walkWallet", async (method, params = []) => {
      if (["eth_accounts", "eth_requestAccounts"].includes(method)) return [account.address];
      if (method === "eth_chainId") return "0xa4ec";
      if (["wallet_requestPermissions", "wallet_switchEthereumChain", "wallet_addEthereumChain"].includes(method)) return null;
      if (method === "personal_sign") {
        w.signatures++;
        return account.signMessage({ message: { raw: params[0] } });
      }
      throw new Error(`the walk's wallet refuses ${method}`);
    });
    await w.context.addInitScript(() => {
      const provider = { isMetaMask: true, request: ({ method, params }) => window.__walkWallet(method, params), on() {}, removeListener() {} };
      const detail = Object.freeze({ info: { uuid: "walk", name: "MetaMask", rdns: "io.metamask", icon: "data:," }, provider });
      const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }));
      window.addEventListener("eip6963:requestProvider", announce);
      announce();
    });
    w.page = await w.context.newPage();
    w.watch(w.page);
    return w;
  }

  newContext() {
    return this.browser.newContext({ ...SCREENS[this.screen], reducedMotion: "reduce" });
  }

  /** Crashes in the page and server errors count against the step they happen in. */
  watch(page) {
    page.setDefaultTimeout(WAIT);
    page.on("pageerror", (e) => this.problems.push(`the page crashed: ${e.message.slice(0, 200)}`));
    page.on("response", (r) => {
      if (r.status() >= 500 && r.url().startsWith(this.base)) this.problems.push(`the server failed (${r.status()}) on ${new URL(r.url()).pathname}`);
    });
  }

  async open(address) {
    const response = await this.page.goto(this.base + address, { waitUntil: "load", timeout: 45_000 });
    await this.settled();
    await this.ready();
    return response?.status();
  }

  async settled(page = this.page) {
    // A page can still navigate itself (sign-in, redirects) while this looks at it.
    await page.waitForFunction(() => {
      const shown = (e) => e.getClientRects().length > 0;
      if ([...document.querySelectorAll(".skeleton,[aria-busy=true]")].some(shown)) return false;
      return ![...document.querySelectorAll("p,span,[role=status]")].some((e) => /^Loading\b.*…$/.test(e.textContent.trim()) && shown(e));
    }, null, { timeout: WAIT }).catch((e) => {
      if (/Timeout/.test(e.message)) throw new Error("part of the page is still loading after 12 seconds");
      throw e;
    });
  }

  /** React has taken over the page. Before that, a tap or typed text is lost. */
  ready(page = this.page) {
    return page.waitForFunction(() => {
      const e = [...document.querySelectorAll("button,input,textarea,a")].filter((x) => x.getClientRects().length);
      return !e.length || e.some((x) => Object.keys(x).some((k) => k.startsWith("__reactProps$")));
    }, null, { timeout: WAIT });
  }

  tap(locator) {
    return this.phone ? locator.tap() : locator.click();
  }

  /** The words are on the screen, visible, not only somewhere in the page's code. */
  async sees(words) {
    await this.page
      .getByText(words)
      .filter({ visible: true })
      .first()
      .waitFor()
      .catch(() => assert.fail(`"${words instanceof RegExp ? words.source : words}" isn't on the screen`));
  }

  /** The page's own heading. A word alone could come from the menu or the footer of a broken page. */
  async heading(words) {
    await this.page
      .getByRole("heading", { name: words })
      .filter({ visible: true })
      .first()
      .waitFor()
      .catch(() => assert.fail(`the heading "${words.source}" isn't on the screen`));
  }

  /** Ask the server as the signed-in person. */
  async api(address) {
    const r = await this.context.request.get(this.base + address);
    return { status: r.status(), body: await r.text() };
  }

  async json(address) {
    const r = await this.api(address);
    assert.equal(r.status, 200, `${address} answered ${r.status}`);
    return JSON.parse(r.body);
  }

  /** The same question from somebody who isn't signed in. */
  stranger(address) {
    return fetch(this.base + address);
  }

  /** Skip the builder's questions and wait for its first finished version. If it stops short, say why. */
  async built() {
    const deadline = Date.now() + 75_000;
    let s;
    let skipped = false;
    while (Date.now() < deadline) {
      const skip = this.page.getByRole("button", { name: "Skip, just build it" });
      if (!skipped && (await skip.isEnabled({ timeout: 500 }).catch(() => false))) {
        await this.tap(skip);
        skipped = true; // once, like a person: a second tap would ask for a second build
      }
      s = await this.json(`/api/projects/${this.projectId}`);
      const busy = s.jobs?.length || s.messages.some((m) => ["queued", "streaming"].includes(m.status));
      if (!busy && s.project.currentVersion > 0) {
        await this.sees(/Saved as v1/); // the person sees it finished too
        return s;
      }
      const unfinished = this.page.getByText("Your app isn't finished yet");
      if (!busy && (await unfinished.isVisible().catch(() => false))) {
        const why = await this.page.locator("[role=alert] details pre").last().textContent({ timeout: 2000 }).catch(() => "no reason shown");
        const lines = why.split("\n").filter((l) => l.trim() && !/^(context|tokens)/.test(l.trim())); // the rest is the reason
        assert.fail(`the builder gave up: ${lines.join(" | ")}`);
      }
      await this.page.waitForTimeout(1000);
    }
    assert.fail(`no finished build after 75 seconds (last message: ${s?.messages.at(-1)?.status})`);
  }

  /** Open another address in a new tab, take its picture and return its words. */
  async visit(url, name, { signedOut = false } = {}) {
    const context = signedOut ? await this.newContext() : this.context;
    const page = await context.newPage();
    this.watch(page);
    try {
      const r = await page.goto(url, { waitUntil: "load", timeout: 45_000 });
      assert.equal(r?.status(), 200, `${url} answered ${r?.status()}`);
      await this.settled(page);
      await page.waitForFunction(() => document.body.innerText.trim().length > 20).catch(() => {});
      await this.picture(name, page);
      return (await page.locator("body").innerText()).trim();
    } finally {
      await page.close();
      if (signedOut) await context.close();
    }
  }

  async picture(name, page = this.page) {
    const file = `${this.screen}-${String(++this.shots).padStart(2, "0")}-${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase().slice(0, 50)}.png`;
    await page.screenshot({ path: path.join(this.out, file), timeout: 15_000 });
    this.lastPicture = file;
    return file;
  }

  /** Runs after every step, on whatever screen it left. */
  async health() {
    await this.settled();
    const found = await this.page.evaluate(() => {
      const out = [];
      const wide = document.documentElement.scrollWidth - innerWidth;
      if (wide > 1) out.push(`the page is ${wide}px wider than the screen`);
      // The signed-in pages cut off what doesn't fit instead of scrolling, so look for words and buttons past the edge.
      const main = document.querySelector("main");
      for (const e of main?.querySelectorAll("p,h1,h2,h3,button,a,input,textarea") ?? []) {
        const box = e.getBoundingClientRect();
        if (!box.width || !box.height || box.right <= innerWidth + 1) continue;
        let up = e;
        while (up !== main && getComputedStyle(up).overflowX === "visible") up = up.parentElement;
        if (up !== main) continue; // inside a row that scrolls or clips on purpose
        out.push(`"${(e.textContent.trim() || e.tagName).slice(0, 40)}" runs ${Math.round(box.right - innerWidth)}px off the screen`);
        break;
      }
      for (const e of document.querySelectorAll("[role=alert]"))
        if (e.getClientRects().length && /couldn['’]t (load|be reached)|something went wrong/i.test(e.textContent ?? "")) out.push(`the page says: ${e.textContent.trim().slice(0, 120)}`);
      // A crash that React caught fires no error event: the page is swapped for Next.js's own crash screen.
      const crash = /This page couldn.t load|Application error: a (client|server)-side exception/i.exec(document.body.innerText);
      if (crash) out.push(`the crash screen is showing: ${crash[0]}`);
      if (/temporarily unavailable/i.test(document.body.innerText)) out.push("part of the page says it's temporarily unavailable");
      return out;
    });
    return [...this.problems.splice(0), ...found];
  }
}
