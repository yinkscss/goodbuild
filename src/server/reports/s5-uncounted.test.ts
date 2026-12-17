// @vitest-environment node
import { expect, it } from "vitest";

import { buildUncountedReport, countedWallets, formatUncounted } from "./s5-uncounted";

const OURS = "0x26B0C612e2073c368557929861D1EB665c5924CB";
const CLAIMS = "0xe359ae27f1653b3de6d7e1853efd91468d597552";
const ts = (iso: string) => String(Math.floor(new Date(iso).getTime() / 1000));

it("counts senders to and receivers from registered addresses since the season started", () => {
  const seen = countedWallets(
    [
      { from: "0xAAAA000000000000000000000000000000000001", to: CLAIMS, timeStamp: ts("2026-12-10") },
      { from: OURS, to: "0xbbbb000000000000000000000000000000000002", timeStamp: ts("2026-12-10") },
      { from: "0xcccc000000000000000000000000000000000003", to: CLAIMS, timeStamp: ts("2026-10-30") },
      { from: OURS, to: null, timeStamp: ts("2026-12-10") },
      { from: "0xdddd000000000000000000000000000000000004", to: "0xeeee000000000000000000000000000000000005", timeStamp: ts("2026-12-10") },
    ],
    [OURS, CLAIMS],
  );
  expect([...seen].sort()).toEqual(["0xaaaa000000000000000000000000000000000001", "0xbbbb000000000000000000000000000000000002"]);
});

it("reports the gap by wallet kind and recent activity", () => {
  const now = new Date("2026-12-17T12:00:00Z");
  const people = [
    { wallet: "0xA1", walletKind: "embedded", lastSeenAt: new Date("2026-12-16"), verifiedAt: new Date("2026-12-15") },
    { wallet: "0xa2", walletKind: "embedded", lastSeenAt: new Date("2026-11-20"), verifiedAt: new Date("2026-11-20") },
    { wallet: "0xa3", walletKind: "external", lastSeenAt: null, verifiedAt: new Date("2026-11-20") },
    { wallet: "0xa4", walletKind: "embedded", lastSeenAt: new Date("2026-12-16"), verifiedAt: new Date("2026-11-20") },
  ];
  const r = buildUncountedReport(people, new Set(["0xa4"]), [{ kind: "approve", outcome: "confirmed", step: null, n: 2 }], now);
  expect(r).toMatchObject({ verified: 4, counted: 1, uncounted: 3, uncountedByKind: { embedded: 2, external: 1 }, uncountedSeenLast7Days: 1, uncountedVerifiedLast7Days: 1 });
  expect(formatUncounted(r)).toContain("Not counted: 3 (75%)");
  expect(formatUncounted(r)).toContain("approve confirmed: 2");
});
