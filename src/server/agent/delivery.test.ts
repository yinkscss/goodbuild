// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MILESTONE_FACTS, deliveryFor, deliveryContext, extendDelivery, milestoneAllows, namedMilestone, requestedMilestones, scopeRefusal } from "./delivery";

describe("progressive first delivery", () => {
  it("keeps the complete staking game request while bounding the first milestone", () => {
    const goal = "Make a Tic-tac-toe game that people connect their wallet, stake G$ and play amongst themselves";
    const delivery = deliveryFor(goal);
    expect(delivery.goal).toBe(goal);
    expect(delivery.milestones.map((m) => m.id)).toEqual(["interface", "wallet", "multiplayer", "payments"]);
    expect(deliveryContext(delivery, 0)).toContain("local/demo");
    expect(milestoneAllows(delivery, 0, "create_file", { path: "contracts/Xoxo.sol" })).toBe(false);
    expect(milestoneAllows(delivery, 3, "create_file", { path: "contracts/Xoxo.sol" })).toBe(true);
  });
});

describe("extending a delivery plan after the first message (D153)", () => {
  it("adds the on-chain milestone a portfolio site never asked for, and picks it", () => {
    const plan = { ...deliveryFor("Make me a portfolio site"), completed: 1 };
    expect(plan.milestones.map((m) => m.id)).toEqual(["interface"]);
    const { plan: next, picked, added } = extendDelivery(plan, "Make the tip box take real G$ with a tip jar contract");
    expect(added).toBe(true);
    expect(next.milestones.map((m) => m.id)).toEqual(["interface", "payments"]);
    expect(picked).toBe(1);
    expect(milestoneAllows(next, picked, "create_file", { path: "contracts/TipJar.sol" })).toBe(true);
  });

  it("picks a saved but undelivered milestone the request names, without adding a duplicate", () => {
    const plan = { ...deliveryFor("A staking game where people connect their wallet and stake G$"), completed: 1 };
    const { plan: next, picked, added } = extendDelivery(plan, "Add staking with G$");
    expect(added).toBe(false);
    expect(next.milestones[picked].id).toBe("payments");
  });

  it("leaves an ordinary edit alone", () => {
    const plan = { ...deliveryFor("Make me a portfolio site"), completed: 1 };
    expect(extendDelivery(plan, "Make the heading bigger")).toEqual({ plan, picked: -1, added: false });
  });

  it("keeps contract scope once the on-chain milestone has been delivered", () => {
    const plan = { goal: "x", completed: 2, milestones: [...deliveryFor("tip jar").milestones, ...requestedMilestones("connect wallet")] };
    expect(plan.milestones.map((m) => m.id)).toEqual(["interface", "payments", "wallet"]);
    expect(milestoneAllows(plan, 2, "edit_file", { path: "contracts/TipJar.sol" })).toBe(true);
  });

  it("tells the builder contract changes stay in scope after the on-chain milestone, and not before", () => {
    const delivered = { goal: "x", completed: 2, milestones: [...deliveryFor("tip jar").milestones, ...requestedMilestones("connect wallet")] };
    expect(deliveryContext(delivered, 2)).toContain("on-chain milestone is already delivered");
    expect(deliveryContext({ ...deliveryFor("tip jar and wallet"), completed: 1 }, 1)).not.toContain("already delivered");
  });

  it("refuses with how to proceed, and the facts deny any milestone setting", () => {
    const refusal = scopeRefusal(deliveryFor("portfolio"), 0);
    expect(refusal).toContain("Working first interface");
    expect(refusal).toContain("names the on-chain feature");
    expect(MILESTONE_FACTS).toMatch(/no project setting/);
  });
});

describe("wallet layer refusal (D162)", () => {
  it("tells the wallet milestone's builder the wallet layer already works and how to use it", () => {
    const plan = deliveryFor("a G$ savings app where people connect their wallet");
    const wallet = plan.milestones.findIndex((m) => m.id === "wallet");
    expect(milestoneAllows(plan, wallet, "edit_file", { path: "src/lib/useWallet.ts" })).toBe(false);
    const refusal = scopeRefusal(plan, wallet, { path: "src/lib/useWallet.ts" });
    expect(refusal).toMatch(/GoodBuild's wallet layer\. It already works/);
    expect(refusal).toMatch(/useWallet\(\)/);
    expect(refusal).not.toMatch(/on-chain milestone/);
  });

  it("keeps the on-chain advice for contract files", () => {
    const plan = deliveryFor("a G$ savings app where people connect their wallet");
    expect(scopeRefusal(plan, 0, { path: "contracts/Savings.sol" })).toMatch(/on-chain milestone/);
  });
});

/**
 * D182: the G$ Music Milestone Fund (29 Nov 2026), with the signals Jev gave it. It took five builds, and the G$
 * request and both "Payments on Celo" chips built the wrong part.
 */
describe("a crowdfund routed by Jev (D182)", () => {
  const goal = "i would like to build a gofundme to sponsor my music career, i want people to be able to donate g$ to my wallet, i want to be able to withdraw once i reach my g$ 1,000,000, goal";
  const signals = (extra: Record<string, string>) => ({ gd: "requested", game: "unspecified", turnBased: "unspecified", ticTacToe: "unspecified", wallet: "unspecified", payments: "unspecified", multiplayer: "requested", integrations: "requested", ...extra });
  const jev = (extra: Record<string, string>, displayKind = "crowdfund") => ({ displayKind, signals: signals(extra) }) as never;

  it("doesn't add a Multiplayer step to an app that isn't a game", () => {
    const plan = deliveryFor(goal, jev({ wallet: "requested", payments: "requested" }));
    expect(plan.milestones.map((m) => m.id)).toEqual(["interface", "wallet", "integrations", "payments"]);
  });

  it("still adds it for a game, or an app Jev can't place, that Jev reads as multiplayer", () => {
    expect(deliveryFor("A racing game", jev({ game: "requested" }, "game")).milestones.map((m) => m.id)).toContain("multiplayer");
    expect(deliveryFor("people play against each other", jev({}, "custom")).milestones.map((m) => m.id)).toContain("multiplayer");
  });

  it("sends a G$ request to payments, not to the first part Jev flagged", () => {
    const plan = { ...deliveryFor(goal, jev({ wallet: "requested", payments: "requested" })), completed: 2 };
    const { picked, plan: next } = extendDelivery(plan, "add the g$ integration, so people can donate to the cause.", jev({ payments: "requested" }));
    expect(next.milestones[picked].id).toBe("payments");
  });

  it("matches a next-step chip's plain name to its milestone", () => {
    const plan = deliveryFor(goal, jev({ wallet: "requested", payments: "requested" }));
    expect(plan.milestones[namedMilestone(plan, "Payments on Celo")].id).toBe("payments");
    expect(plan.milestones[namedMilestone(plan, "connect a wallet.")].id).toBe("wallet");
    expect(namedMilestone(plan, "On-chain features and payments")).toBe(plan.milestones.findIndex((m) => m.id === "payments"));
    expect(namedMilestone(plan, "make it blue")).toBe(-1);
  });
});
