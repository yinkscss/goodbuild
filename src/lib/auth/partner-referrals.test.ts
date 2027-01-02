import { beforeEach, describe, expect, it } from "vitest";
import { capturePartnerReferral, clearPartnerReferral } from "./partner-referrals";

beforeEach(() => sessionStorage.clear());

describe("first-party link-tagged signup source", () => {
  const t = 100_000;
  it("recognises the exact tag only and never stores any other query parameter", () => {
    for (const search of ["", "?via=GOODDROPS", "?via=other", "?via=gooddrops&via=other", "?source=gooddrops"]) {
      expect(capturePartnerReferral(search, t)).toBeUndefined();
    }
    expect(sessionStorage.length).toBe(0);
    expect(capturePartnerReferral("?via=gooddrops&email=test%40example.com", t)).toBe("gooddrops");
    expect(sessionStorage.getItem("gb:partner-referral")).toBe(JSON.stringify({source:"gooddrops",at:t}));
  });
  it("survives navigation within a tab, expires and can be consumed", () => {
    expect(capturePartnerReferral("?via=gooddrops", t)).toBe("gooddrops");
    expect(capturePartnerReferral("", t+100)).toBe("gooddrops");
    clearPartnerReferral();
    expect(capturePartnerReferral("", t+101)).toBeUndefined();
    capturePartnerReferral("?via=gooddrops", t);
    expect(capturePartnerReferral("", t+24*60*60*1000)).toBeUndefined();
  });
});
