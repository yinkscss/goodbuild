import { describe, expect, it } from "vitest";

import { goodDropsKey } from "./partners";

describe("goodDropsKey (D232)", () => {
  it("uses GoodDrops' publishable key by default", () => {
    expect(goodDropsKey({})).toBe("pk_live_3A8445F456BBC2A6");
  });
  it("can be switched off or replaced without a code change", () => {
    expect(goodDropsKey({ NEXT_PUBLIC_GOODDROPS_SIGNIN: "0" })).toBeNull();
    expect(goodDropsKey({ NEXT_PUBLIC_GOODDROPS_MAGIC_KEY: "pk_test_ABC123" })).toBe("pk_test_ABC123");
  });
  it("never accepts something that isn't a publishable key, such as a secret key", () => {
    expect(goodDropsKey({ NEXT_PUBLIC_GOODDROPS_MAGIC_KEY: "sk_live_ABC123" })).toBeNull();
  });
});
