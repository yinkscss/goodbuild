import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { emailWalletLabel, isPartner, lastMagicApp, PARTNER_IDS, PARTNERS, partnerKeys, rememberMagicApp } from "./partners";

const root = join(__dirname, "../../..");

describe("GoodDrops' key (D234)", () => {
  const goodDropsKey = (env: { signin?: string; key?: string }) => partnerKeys({ gooddrops: env }).gooddrops;
  it("uses GoodDrops' publishable key by default", () => {
    expect(goodDropsKey({})).toBe("pk_live_3A8445F456BBC2A6");
    expect(goodDropsKey({ signin: "", key: "" })).toBe("pk_live_3A8445F456BBC2A6");
  });
  it("can be switched off or replaced without a code change", () => {
    expect(goodDropsKey({ signin: "0" })).toBeUndefined();
    expect(goodDropsKey({ key: "pk_test_ABC123" })).toBe("pk_test_ABC123");
  });
  it("never accepts something that isn't a publishable key, such as a secret key", () => {
    expect(goodDropsKey({ key: "sk_live_ABC123" })).toBeUndefined();
  });
});

describe("GoodCash's key (D279)", () => {
  const goodCashKey = (env?: { signin?: string; key?: string }) => partnerKeys(env ? { goodcash: env } : {}).goodcash;
  it("stays off until it is switched on, because GoodCash has to allow our domains first", () => {
    expect(goodCashKey()).toBeUndefined();
    for (const signin of ["", "0", "true", "yes"]) expect(goodCashKey({ signin })).toBeUndefined();
    expect(goodCashKey({ key: "pk_live_ABC123" })).toBeUndefined();
    expect(goodCashKey({ signin: "1" })).toBe("pk_live_A00E3B635C27F3C1");
  });
  it("never accepts GoodCash's payment keys", () => {
    expect(goodCashKey({ signin: "1", key: "gc_pk_live_ABC123" })).toBeUndefined();
    expect(goodCashKey({ signin: "1", key: "gc_sk_live_ABC123" })).toBeUndefined();
  });
});

describe("the partner list", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("knows its partners by name and nothing else", () => {
    expect(PARTNER_IDS).toEqual(["gooddrops", "goodcash"]);
    for (const other of ["own", "embedded", "external", "toString", "constructor", "", null, undefined]) expect(isPartner(other)).toBe(false);
    expect(emailWalletLabel("goodcash")).toBe("GoodCash wallet");
    expect(emailWalletLabel("gooddrops")).toBe("GoodDrops wallet");
    expect(emailWalletLabel(undefined)).toBe("Email wallet");
  });

  it("gives every partner its own key, a logo that exists, and switches that reach the production build", () => {
    expect(new Set(PARTNER_IDS.map((id) => PARTNERS[id].key)).size).toBe(PARTNER_IDS.length);
    const files = ["Dockerfile", "deploy/docker-compose.yml", "deploy/env.production.example"].map((f) => readFileSync(join(root, f), "utf8"));
    // Next only inlines a NEXT_PUBLIC value whose whole name is written in the source.
    const source = readFileSync(join(__dirname, "partners.ts"), "utf8");
    for (const id of PARTNER_IDS) {
      expect(existsSync(join(root, "public", PARTNERS[id].logo))).toBe(true);
      for (const name of [`NEXT_PUBLIC_${id.toUpperCase()}_SIGNIN`, `NEXT_PUBLIC_${id.toUpperCase()}_MAGIC_KEY`]) {
        for (const file of files) expect(file).toContain(name);
        expect(source).toContain(`process.env.${name}`);
      }
    }
  });

  it("remembers the last way in, and forgets a name it doesn't know", () => {
    rememberMagicApp("goodcash");
    expect(lastMagicApp()).toBe("goodcash");
    rememberMagicApp("own");
    expect(lastMagicApp()).toBe("own");
    // What GoodDrops members already have saved in their browsers.
    localStorage.setItem("gb:login", "gooddrops");
    expect(lastMagicApp()).toBe("gooddrops");
    localStorage.setItem("gb:login", "someoneelse");
    expect(lastMagicApp()).toBe("own");
    localStorage.clear();
  });
});
