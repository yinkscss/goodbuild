import { expect } from "vitest";

import { appChain, GUEST, MEMBER, THIRD, UNIT } from "../apps-fixture";

export type Chain = Awaited<ReturnType<typeof appChain>>;
type Address = typeof GUEST;
/** A chain where every wallet has already allowed the app to take G$, with short names for the common moves. */
export const easy = (c: Chain) => ({
  ...c,
  no: (name: string, args: readonly unknown[] = [], from?: Address) => expect(c.write(name, args, from), name + " should be refused").rejects.toThrow(),
  look: (user: Address = MEMBER) => c.read("look", [user]) as Promise<Record<string, unknown> & { time: bigint }>,
  days: (n: number) => c.advance(BigInt(Math.round(n * 86400))),
  /** How much a wallet's G$ changed while `run` ran. */
  gain: async (who: Address, run: () => Promise<unknown>) => {
    const before = await c.balance(who);
    await run();
    return Number((await c.balance(who) - before) / (UNIT / BigInt(1000))) / 1000;
  },
});
type Easy = ReturnType<typeof easy>;
export const g = (n: number) => BigInt(Math.round(n * 1000)) * (UNIT / BigInt(1000));
const n = (v: number) => BigInt(v);

/** What each app is for, played through on a local chain, with the ways to cheat it that matter most. */
export const studioScenarios: Record<string, (c: Easy) => Promise<void>> = {
  "ajo-ring": async (c) => {
    await c.no("join", [], GUEST);
    await c.write("openRing", [g(100), n(3), n(7)]);
    for (const w of [MEMBER, GUEST, THIRD]) await c.write("join", [], w);
    await c.no("leave", [], GUEST);
    for (const w of [MEMBER, GUEST, THIRD]) await c.write("payShare", [], w);
    await c.no("payShare", [], GUEST);
    expect(await c.gain(MEMBER, () => c.write("closeTurn", [], GUEST))).toBe(300);
    await c.write("payShare", [], MEMBER);
    await c.write("payShare", [], GUEST);
    await c.no("closeTurn");
    c.days(8);
    // THIRD missed: their deposit pays.
    expect(await c.gain(GUEST, () => c.write("closeTurn", [], THIRD))).toBe(300);
    await c.write("payShare", [], MEMBER);
    await c.write("payShare", [], GUEST);
    c.days(8);
    expect(await c.gain(THIRD, () => c.write("closeTurn"))).toBe(200);
    expect(await c.read("held")).toBe(n(0));
    await c.write("openRing", [g(50), n(2), n(1)]);
    expect((await c.look()).turn).toBe(n(0));
  },
  "safe-trade": async (c) => {
    await c.write("listItem", ["Lab coat", g(100)], GUEST);
    await c.no("buy", [n(1), g(90)]);
    await c.no("buy", [n(1), g(100)], GUEST);
    await c.write("buy", [n(1), g(100)]);
    await c.no("sellerCollect", [n(1)], GUEST);
    await c.no("buyerTakeBack", [n(1)]);
    await c.write("handOver", [n(1)], GUEST);
    await c.no("sellerCollect", [n(1)], GUEST);
    c.days(3);
    expect(await c.gain(GUEST, () => c.write("sellerCollect", [n(1)], GUEST))).toBe(100);
    await c.no("allGood", [n(1)]);
    await c.write("listItem", ["Fan", g(60)], GUEST);
    await c.write("buy", [n(2), g(60)], THIRD);
    await c.write("handOver", [n(2)], GUEST);
    await c.write("reportProblem", [n(2)], THIRD);
    await c.no("decide", [n(2), true], THIRD);
    expect(await c.gain(THIRD, () => c.write("decide", [n(2), true]))).toBe(60);
    await c.write("listItem", ["Desk", g(50)]);
    await c.write("buy", [n(3), g(50)], THIRD);
    await c.write("handOver", [n(3)]);
    await c.write("reportProblem", [n(3)], THIRD);
    await c.no("decide", [n(3), false]);
    c.days(7);
    expect(await c.gain(THIRD, () => c.write("splitIt", [n(3)], THIRD))).toBe(25);
  },
  "fan-club": async (c) => {
    await c.no("subscribe", [n(1), g(300)], GUEST);
    await c.write("setPrice", [g(300)]);
    await c.no("subscribe", [n(1), g(1)], GUEST);
    await c.write("subscribe", [n(2), g(300)], GUEST);
    c.days(15);
    expect(Math.round(await c.gain(MEMBER, () => c.write("collect")))).toBe(150);
    expect(Math.round(await c.gain(GUEST, () => c.write("leave", [], GUEST)))).toBe(450);
    await c.no("leave", [], GUEST);
    await c.write("writePost", ["Hello"]);
    await c.no("writePost", ["Hello"], GUEST);
    await c.write("heart", [n(0)], GUEST);
    await c.no("heart", [n(0)], GUEST);
    await c.write("subscribe", [n(1), g(300)], THIRD);
    c.days(40);
    expect(Math.round(await c.gain(MEMBER, () => c.write("collect")))).toBe(300);
    expect(await c.read("held")).toBe(n(0));
  },
  "stage-fund": async (c) => {
    await c.write("open", [g(900), n(7), "Parts", "Build", "Paint"]);
    await c.write("back", [g(600)], GUEST);
    await c.write("back", [g(300)], THIRD);
    await c.no("ask", ["Early"]);
    c.days(7);
    await c.no("back", [g(1)], GUEST);
    await c.no("stopFund", [], GUEST);
    await c.write("ask", ["Parts bought"]);
    await c.no("answer", [true]);
    await c.write("answer", [false], THIRD);
    await c.no("closeVote", [], GUEST);
    await c.write("answer", [true], GUEST);
    await c.no("answer", [true], GUEST);
    expect(await c.gain(MEMBER, () => c.write("closeVote", [], GUEST))).toBe(300);
    await c.write("ask", ["Built, honest"]);
    await c.write("answer", [false], GUEST);
    await c.write("closeVote");
    await c.no("ask", ["Again"]);
    expect(await c.gain(GUEST, () => c.write("takeRefund", [], GUEST))).toBe(400);
    expect(await c.gain(THIRD, () => c.write("takeRefund", [], THIRD))).toBe(200);
    await c.no("takeRefund", [], THIRD);
    expect(await c.read("held")).toBe(n(0));
  },
  "pay-split": async (c) => {
    await c.no("payTeam", ["Too early", g(10)], THIRD);
    await c.write("askToJoin", ["Ada"]);
    await c.write("askToJoin", ["Bola"], GUEST);
    await c.no("setParts", [GUEST, n(9)], GUEST);
    await c.write("setParts", [MEMBER, n(3)]);
    await c.write("setParts", [GUEST, n(1)]);
    await c.write("payTeam", ["Logo", g(400)], THIRD);
    await c.write("setParts", [GUEST, n(3)]);
    await c.write("payTeam", ["Site", g(600)], THIRD);
    expect(await c.gain(GUEST, () => c.write("collect", [], GUEST))).toBe(400);
    expect(await c.gain(MEMBER, () => c.write("collect"))).toBe(600);
    await c.no("collect", [], GUEST);
    await c.no("collect", [], THIRD);
  },
  "group-buy": async (c) => {
    await c.write("startOrder", ["Rice", g(50), n(2), n(3)]);
    await c.write("join", [n(1), g(50)], GUEST);
    await c.no("join", [n(1), g(50)], GUEST);
    await c.no("takeBack", [n(1)], GUEST);
    await c.write("join", [n(1), g(50)], THIRD);
    await c.no("join", [n(1), g(50)]);
    expect(await c.gain(MEMBER, () => c.write("gotIt", [n(1)], GUEST))).toBe(50);
    await c.no("takeBack", [n(1)], THIRD);
    c.days(14);
    expect(await c.gain(THIRD, () => c.write("takeBack", [n(1)], THIRD))).toBe(50);
    await c.no("takeBack", [n(1)], GUEST);
    await c.write("startOrder", ["Hoodies", g(20), n(9), n(1)]);
    await c.write("join", [n(2), g(20)], GUEST);
    c.days(1);
    await c.no("join", [n(2), g(20)], THIRD);
    expect(await c.gain(GUEST, () => c.write("takeBack", [n(2)], GUEST))).toBe(20);
  },
  "rent-it": async (c) => {
    await c.write("listThing", ["Camera", g(10), g(50)], GUEST);
    await c.no("rent", [n(1), n(2), g(1), g(50)]);
    await c.write("rent", [n(1), n(2), g(10), g(50)], THIRD);
    await c.no("itsBack", [n(1)], THIRD);
    c.days(2.5);
    // Half a day late counts as one day.
    expect(await c.gain(GUEST, () => c.write("itsBack", [n(1)], GUEST))).toBe(30);
    await c.write("rent", [n(1), n(1), g(10), g(50)], THIRD);
    await c.write("iReturnedIt", [n(1)], THIRD);
    await c.no("finish", [n(1)], THIRD);
    c.days(2);
    expect(await c.gain(THIRD, () => c.write("finish", [n(1)], THIRD))).toBe(50);
    await c.write("rent", [n(1), n(1), g(10), g(50)], THIRD);
    await c.write("iReturnedIt", [n(1)], THIRD);
    await c.write("notBackYet", [n(1)], GUEST);
    await c.no("decide", [n(1), true], THIRD);
    expect(await c.gain(GUEST, () => c.write("decide", [n(1), false]))).toBe(60);
    await c.write("rent", [n(1), n(1), g(10), g(50)], THIRD);
    await c.no("keepDeposit", [n(1)], GUEST);
    c.days(6);
    expect(await c.gain(GUEST, () => c.write("keepDeposit", [n(1)], GUEST))).toBe(60);
    expect(await c.read("held")).toBe(n(0));
  },
  "crew-pass": async (c) => {
    await c.no("getPass", [g(100)], GUEST);
    await c.write("openSeason", [g(100), n(30)]);
    await c.write("getPass", [g(100)], GUEST);
    await c.write("askToBeGuest", [n(1)], THIRD);
    await c.no("tapIn", [], THIRD);
    await c.no("answerGuest", [THIRD, true]);
    await c.write("answerGuest", [THIRD, true], GUEST);
    await c.write("tapIn", [], THIRD);
    await c.no("tapIn", [], THIRD);
    await c.write("tapIn", [], GUEST);
    await c.write("transferFrom", [GUEST, MEMBER, n(1)], GUEST);
    expect(await c.read("isIn", [GUEST])).toBe(false);
    expect(await c.read("isIn", [THIRD])).toBe(true);
    c.days(31);
    expect(await c.read("isIn", [THIRD])).toBe(false);
    expect(await c.gain(MEMBER, () => c.write("collect"))).toBe(100);
    expect(await c.read("tokenURI", [n(1)])).toMatch(/^data:application\/json;base64,/);
  },
  "pocket-beast": async (c) => {
    await c.write("adopt", ["Biscuit"], GUEST);
    await c.no("adopt", ["Two"], GUEST);
    for (let i = 0; i < 3; i++) {
      await c.write("feed", [i], GUEST);
      await c.no("feed", [i], GUEST);
      c.days(1);
    }
    expect(await c.read("levelOf", [n(1)])).toBe(n(2));
    expect(await c.gain(GUEST, () => c.write("treat", [n(1)], THIRD))).toBe(5);
    await c.no("treat", [n(1)], THIRD);
    await c.no("treat", [n(1)], GUEST);
    await c.write("adopt", ["Mimi"], THIRD);
    await c.no("transferFrom", [GUEST, THIRD, n(1)], GUEST);
    await c.write("transferFrom", [GUEST, MEMBER, n(1)], GUEST);
    expect((await c.look()).mine).toBe(n(1));
  },
  "front-row": async (c) => {
    await c.write("openEvent", ["Film", g(100), c.time() + n(86400 * 3)]);
    await c.write("takeSeat", [n(5)], GUEST);
    await c.no("takeSeat", [n(5)], THIRD);
    await c.no("takeSeat", [n(41)], THIRD);
    await c.no("resell", [n(5), g(101)], GUEST);
    await c.write("resell", [n(5), g(80)], GUEST);
    expect(await c.gain(GUEST, () => c.write("buyResale", [n(5), g(80)], THIRD))).toBe(80);
    await c.no("buyResale", [n(5), g(80)], GUEST);
    await c.write("takeSeat", [n(6)], GUEST);
    expect(await c.gain(GUEST, () => c.write("handBack", [n(6)], GUEST))).toBe(100);
    c.days(2.5);
    await c.no("handBack", [n(5)], THIRD);
    await c.no("collect");
    c.days(1);
    await c.no("letIn", [n(5)], THIRD);
    await c.write("letIn", [n(5)]);
    await c.no("letIn", [n(5)]);
    expect(await c.gain(MEMBER, () => c.write("collect"))).toBe(100);
    await c.no("collect");
    await c.no("handBack", [n(5)], THIRD);
    expect(await c.read("held")).toBe(n(0));
  },
  "full-set": async (c) => {
    const kinds = new Map<number, [Address, bigint][]>();
    let id = 0;
    for (let d = 0; d < 6; d++) {
      for (const w of [GUEST, THIRD]) {
        await c.write("openCard", [], w);
        id++;
        const kind = Number(await c.read("kindOf", [n(id)]));
        kinds.set(kind, [...(kinds.get(kind) ?? []), [w, n(id)]]);
      }
      await c.no("openCard", [], GUEST);
      c.days(1);
    }
    const all = [...kinds.entries()].flatMap(([kind, cards]) => cards.map(([w, card]) => ({ kind, w, card })));
    const mine = all.find((x) => x.w === GUEST)!, theirs = all.find((x) => x.w === THIRD && x.kind !== mine.kind)!;
    await c.no("offerSwap", [mine.card, theirs.kind], THIRD);
    await c.write("offerSwap", [mine.card, theirs.kind], GUEST);
    const wrong = all.find((x) => x.w === THIRD && x.kind !== theirs.kind);
    if (wrong) await c.no("takeSwap", [n(0), wrong.card], THIRD);
    await c.write("takeSwap", [n(0), theirs.card], THIRD);
    await c.no("takeSwap", [n(0), theirs.card], THIRD);
    expect(await c.read("ownerOf", [mine.card])).toBe(THIRD);
    expect(await c.read("ownerOf", [theirs.card])).toBe(GUEST);
    await c.no("finishSet", [], GUEST);
    const look = await c.look(GUEST) as unknown as { mine: bigint[]; firstCard: bigint[] };
    for (let k = 0; k < 12; k++) if (look.mine[k]) expect(await c.read("ownerOf", [look.firstCard[k]])).toBe(GUEST);
  },
  "skill-proof": async (c) => {
    await c.write("openCourse", ["Phones", "One", "Two", "Three", "Four", g(50)]);
    await c.write("addToFund", [g(70)], THIRD);
    for (const w of [GUEST, THIRD]) {
      await c.write("joinCourse", ["Ada"], w);
      for (let i = 0; i < 4; i++) {
        await c.no("checkWork", [w, true]);
        await c.write("sendWork", ["Done"], w);
        await c.no("checkWork", [w, true], w);
        if (!i) { await c.write("checkWork", [w, false]); await c.write("sendWork", ["Better"], w); }
        const paid = await c.gain(w, () => c.write("checkWork", [w, true]));
        expect(paid).toBe(i < 3 ? 0 : w === GUEST ? 50 : 20);
      }
      await c.no("sendWork", ["More"], w);
    }
    await c.no("transferFrom", [GUEST, THIRD, n(1)], GUEST);
    expect(await c.read("ownerOf", [n(1)])).toBe(GUEST);
  },
  "print-shop": async (c) => {
    await c.write("publishWork", ["Sunrise", 0, g(100), n(2)], GUEST);
    await c.no("buyPrint", [n(1), g(1)], THIRD);
    expect(await c.gain(GUEST, () => c.write("buyPrint", [n(1), g(100)], THIRD))).toBe(100);
    await c.no("resell", [n(1), g(200)]);
    await c.write("resell", [n(1), g(200)], THIRD);
    const before = await c.balance(THIRD);
    expect(await c.gain(GUEST, () => c.write("buyResale", [n(1), g(200)]))).toBe(20);
    expect(await c.balance(THIRD)).toBe(before + g(180));
    await c.no("buyResale", [n(1), g(200)], GUEST);
    await c.write("buyPrint", [n(1), g(100)], THIRD);
    await c.no("buyPrint", [n(1), g(100)], THIRD);
  },
  "golden-hour": async (c) => {
    await c.write("startDrop", ["Bridge", g(200), g(100), n(10), n(3)]);
    await c.write("buy", [g(200)], GUEST);
    c.advance(n(18000));
    await c.no("buy", [g(100)], THIRD);
    await c.write("buy", [g(151)], THIRD);
    await c.no("takeDifference", [], GUEST);
    await c.no("collect");
    c.advance(n(18100));
    await c.no("buy", [g(200)], THIRD);
    const last = await c.read("last") as bigint;
    expect(Math.round(await c.gain(GUEST, () => c.write("takeDifference", [], GUEST)))).toBe(50);
    await c.no("takeDifference", [], GUEST);
    await c.no("takeDifference", [], THIRD);
    expect(await c.gain(MEMBER, () => c.write("collect"))).toBeCloseTo(Number(last * n(2) / (UNIT / n(1000))) / 1000, 2);
    expect(await c.read("held")).toBe(n(0));
  },
};
