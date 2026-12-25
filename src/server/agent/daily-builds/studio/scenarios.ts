import { encodePacked, keccak256, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { expect } from "vitest";

import { appChain, GUEST, MEMBER, THIRD, UNIT } from "../apps-fixture";

export type Chain = Awaited<ReturnType<typeof appChain>>;
type Address = typeof GUEST;
export const FOURTH: Address = "0x4000000000000000000000000000000000000001";
/** A chain where every wallet has already allowed the app to take G$, with short names for the common moves. */
export const easy = (c: Chain) => ({
  ...c,
  no: (name: string, args: readonly unknown[] = [], from?: Address) => expect(c.write(name, args, from), name + " should be refused").rejects.toThrow(),
  /** `at` is a page, or a record's number in an app that shows one at a time. Most apps take one; the rest ignore it here. */
  look: (user: Address = MEMBER, at = 0) => {
    const takesPage = c.main.abi.some((item) => item.type === "function" && item.name === "look" && item.inputs.length === 2);
    return c.read("look", takesPage ? [user, BigInt(at)] : [user]) as Promise<Record<string, unknown> & { time: bigint }>;
  },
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
const SALT = ("0x" + "42".repeat(32)) as Hex;
const bits = (v: number) => v.toString(2).replace(/0/g, "").length;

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
    // A hundred people came and went: their places are free again, with everyone's money accounted for.
    const fan = (i: number) => ("0x" + (0x6000 + i).toString(16).padStart(40, "0")) as Address;
    const join = async (who: Address, months = 1) => {
      await c.call(c.gd, "mint", [who, g(300 * months)]);
      await c.approve(g(300 * months), who);
      await c.write("subscribe", [n(months), g(300)], who);
    };
    for (let i = 0; i < 97; i++) await join(fan(i));
    await join(fan(97), 12);
    // The first two left or ran out before the club filled up, so two more fit, and then nobody does.
    for (const i of [98, 99]) await join(fan(i));
    await c.no("subscribe", [n(1), g(300)], FOURTH);
    c.days(31);
    // Most of them ran out, so there is room again. A fan with time left keeps their place and their money.
    await c.write("subscribe", [n(1), g(300)], FOURTH);
    for (let i = 100; i < 105; i++) await join(fan(i));
    expect((await c.look(fan(97)) as unknown as { me: { left: bigint } }).me.left).toBeGreaterThan(g(3000));
    expect((await c.look(FOURTH) as unknown as { active: bigint }).active).toBe(n(7));
    expect(Math.round(await c.gain(FOURTH, () => c.write("leave", [], FOURTH)))).toBe(300);
    // Someone whose place was reused can join again.
    await c.write("subscribe", [n(1), g(300)], GUEST);
    expect(Math.round(await c.gain(GUEST, () => c.write("leave", [], GUEST)))).toBe(300);
    await c.write("collect");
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
    // Strangers asking to join can't fill the team up: the oldest one with no parts and nothing earned makes room, never a paid teammate.
    const stranger = (i: number) => ("0x" + (0x7000 + i).toString(16).padStart(40, "0")) as Address;
    for (let i = 0; i < 20; i++) await c.write("askToJoin", ["Stranger " + i], stranger(i));
    const names = async () => (await c.look() as unknown as { team: { name: string }[] }).team.map((p) => p.name);
    expect(await names()).toEqual(["Ada", "Bola", ...Array.from({ length: 14 }, (_, i) => "Stranger " + (i + 6))]);
    await c.no("setParts", [stranger(0), n(1)]);
    await c.write("askToJoin", ["Chidi"], THIRD);
    await c.write("setParts", [THIRD, n(6)]);
    await c.write("setParts", [GUEST, n(0)]);
    await c.write("payTeam", ["Poster", g(90)], GUEST);
    expect(await c.gain(THIRD, () => c.write("collect", [], THIRD))).toBe(60);
    // Bola has no parts now but was paid before, so the place and the record stay.
    for (let i = 20; i < 40; i++) await c.write("askToJoin", ["Stranger " + i], stranger(i));
    expect((await names()).slice(0, 3)).toEqual(["Ada", "Bola", "Chidi"]);
    for (let i = 27; i < 40; i++) await c.write("setParts", [stranger(i), n(1)]);
    await c.no("askToJoin", ["Too many"], FOURTH);
    expect(await c.gain(MEMBER, () => c.write("collect"))).toBe(30);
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
    // Their host's season is over: a guest can get a pass of their own.
    await c.write("getPass", [g(100)], THIRD);
    expect(await c.read("isIn", [THIRD])).toBe(true);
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
    expect((await c.look(THIRD)).treated).toBe(false);
    expect(await c.gain(GUEST, () => c.write("treat", [n(1)], THIRD))).toBe(5);
    expect((await c.look(THIRD)).treated).toBe(true);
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
    // A seat someone has already used can't be handed back for its price.
    await c.write("takeSeat", [n(6)], GUEST);
    await c.write("resell", [n(6), g(90)], GUEST);
    await c.write("letIn", [n(6)]);
    await c.no("handBack", [n(6)], GUEST);
    // Nor sold on to someone who couldn't get in with it.
    await c.no("buyResale", [n(6), g(90)], THIRD);
    await c.no("resell", [n(6), g(90)], GUEST);
    c.days(2.5);
    await c.no("handBack", [n(5)], THIRD);
    await c.no("collect");
    c.days(1);
    await c.no("letIn", [n(5)], THIRD);
    await c.write("letIn", [n(5)]);
    await c.no("letIn", [n(5)]);
    expect(await c.gain(MEMBER, () => c.write("collect"))).toBe(200);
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
    const { copies, from } = await c.look(MEMBER, 0) as unknown as { copies: { id: bigint; owner: string }[]; from: { id: bigint }[] };
    expect(copies.map((x) => Number(x.id))).toEqual([2, 1]);
    expect(from.map((x) => Number(x.id))).toEqual([1, 1]);
    for (const x of copies) expect(await c.read("ownerOf", [x.id])).toBe(x.owner);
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
  "lights-off": async (c) => {
    await c.no("solve", [n(1)], GUEST);
    await c.write("enter", [], GUEST);
    await c.write("enter", [], THIRD);
    await c.no("enter", [], GUEST);
    const goal = Number((await c.look()).lights as bigint);
    // Every answer, worked out by row chasing: try each first row and see which leaves the last row dark.
    const flip = (l: number, i: number) => [i, i % 5 > 0 ? i - 1 : -1, i % 5 < 4 ? i + 1 : -1, i - 5, i + 5].reduce((o, k) => k >= 0 && k < 25 ? o ^ (1 << k) : o, l);
    const answers: number[] = [];
    for (let first = 0; first < 32; first++) {
      let taps = first, lights = goal;
      for (let i = 0; i < 25; i++) {
        if (i >= 5 && (lights >> (i - 5)) & 1) taps |= 1 << i;
        if ((taps >> i) & 1) lights = flip(lights, i);
      }
      if (!lights) answers.push(taps);
    }
    answers.sort((a, b) => bits(a) - bits(b));
    expect(answers.length).toBe(4);
    await c.no("solve", [n(answers[0] ^ 1)], GUEST);
    await c.write("solve", [n(answers[3])], GUEST);
    await c.write("solve", [n(answers[0])], THIRD);
    await c.no("solve", [n(answers[3])], GUEST);
    const day = c.time() / n(86400);
    await c.no("collect", [day], THIRD);
    c.days(1);
    await c.no("collect", [day], bits(answers[0]) < bits(answers[3]) ? GUEST : MEMBER);
    expect(await c.gain(bits(answers[0]) < bits(answers[3]) ? THIRD : GUEST, () => c.write("collect", [day], bits(answers[0]) < bits(answers[3]) ? THIRD : GUEST))).toBe(40);
    await c.no("collect", [day], THIRD);
    await c.write("enter", [], GUEST);
    c.days(1);
    expect(await c.gain(GUEST, () => c.write("collect", [day + n(1)], GUEST))).toBe(20);
    await c.no("collect", [day + n(1)], GUEST);
  },
  "five-to-go": async (c) => {
    const answer = async (w: Address) => {
      const [tiles, target] = await c.read("puzzle", [w, c.time() / n(86400)]) as [bigint[], bigint];
      for (let m = 0; m < 65536; m++) if (bits(m) === 5 && tiles.reduce((t, v, i) => (m >> i) & 1 ? t + v : t, n(0)) === target) return n(m);
      throw new Error("no answer");
    };
    const day = c.time() / n(86400);
    await c.write("sponsor", [g(100)]);
    for (let i = 0; i < 20; i++) await answer(("0x" + String(i + 10).repeat(20)) as Address);
    await c.no("solve", [n(31744 + 1023)], GUEST);
    await c.write("solve", [await answer(GUEST)], GUEST);
    await c.no("solve", [await answer(GUEST)], GUEST);
    await c.write("solve", [await answer(THIRD)], THIRD);
    await c.no("collect", [day], GUEST);
    c.days(1);
    expect(await c.gain(GUEST, () => c.write("collect", [day], GUEST))).toBe(50);
    await c.no("collect", [day], GUEST);
    await c.no("collect", [day]);
    await c.no("moveOn", [day]);
    await c.write("solve", [await answer(GUEST)], GUEST);
    expect((await c.look(GUEST)).streak).toBe(n(2));
    c.days(1);
    await c.write("sponsor", [g(30)]);
    c.days(1);
    await c.write("moveOn", [day + n(2)]);
    expect(await c.read("prizeOf", [day + n(3)])).toBe(g(30));
  },
  "four-up": async (c) => {
    await c.write("startGame", [g(100)]);
    await c.no("joinGame", [n(0), g(100)]);
    await c.no("joinGame", [n(0), g(1)], GUEST);
    await c.write("joinGame", [n(0), g(100)], GUEST);
    await c.no("drop", [n(0), n(3)]);
    for (let i = 0; i < 3; i++) { await c.write("drop", [n(0), n(i)], GUEST); await c.write("drop", [n(0), n(i)]); }
    await c.no("drop", [n(0), n(3)], THIRD);
    expect(await c.gain(GUEST, () => c.write("drop", [n(0), n(3)], GUEST))).toBe(200);
    await c.no("drop", [n(0), n(3)]);
    // Straight up, then both diagonals.
    for (const [moves, id] of [[[0, 1, 0, 1, 0, 1, 0], 1], [[0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3], 2], [[6, 5, 5, 4, 4, 3, 4, 3, 3, 0, 3], 3]] as [number[], number][]) {
      await c.write("startGame", [g(10)]);
      await c.write("joinGame", [n(id), g(10)], GUEST);
      for (const [i, col] of moves.slice(0, -1).entries()) await c.write("drop", [n(id), n(col)], i % 2 ? MEMBER : GUEST);
      expect(await c.gain(GUEST, () => c.write("drop", [n(id), n(moves.at(-1)!)], GUEST))).toBe(20);
    }
    // A full column, a cancelled game and a player who goes quiet.
    await c.write("startGame", [g(10)]);
    await c.no("cancelGame", [n(4)], GUEST);
    expect(await c.gain(MEMBER, () => c.write("cancelGame", [n(4)]))).toBe(10);
    await c.write("startGame", [g(10)]);
    await c.write("joinGame", [n(5), g(10)], GUEST);
    for (let i = 0; i < 6; i++) await c.write("drop", [n(5), n(0)], i % 2 ? MEMBER : GUEST);
    await c.no("drop", [n(5), n(0)], GUEST);
    await c.no("claimTime", [n(5)]);
    c.days(1.1);
    await c.no("claimTime", [n(5)], THIRD);
    // The one who ran out of time can end it too, and the other player still gets the money.
    await c.no("drop", [n(5), n(1)], GUEST);
    expect(await c.gain(MEMBER, () => c.write("claimTime", [n(5)], GUEST))).toBe(20);
    expect((await c.look(MEMBER, 0) as unknown as { yours: unknown[] }).yours).toHaveLength(0);
    // Six games at once, none lost behind newer ones, and each can be cancelled.
    for (let i = 0; i < 6; i++) await c.write("startGame", [g(1)]);
    await c.no("startGame", [g(1)]);
    for (let i = 0; i < 6; i++) await c.write("startGame", [g(1)], i % 2 ? GUEST : THIRD);
    expect((await c.look(MEMBER, 0) as unknown as { yours: { id: bigint }[] }).yours.map((x) => Number(x.id))).toEqual([6, 7, 8, 9, 10, 11]);
    for (let i = 6; i < 12; i++) await c.write("cancelGame", [n(i)]);
    for (let i = 12; i < 18; i++) await c.write("cancelGame", [n(i)], i % 2 ? GUEST : THIRD);
    expect(await c.read("held")).toBe(n(0));
  },
  "noughts-cup": async (c) => {
    await c.write("openCup", [g(100)]);
    await c.no("openCup", [g(50)], GUEST);
    await c.no("joinCup", [g(100)]);
    await c.write("joinCup", [g(100)], GUEST);
    expect(await c.gain(GUEST, () => c.write("leaveCup", [], GUEST))).toBe(100);
    await c.write("joinCup", [g(100)], GUEST);
    await c.write("joinCup", [g(100)], THIRD);
    await c.no("place", [n(0), n(0)]);
    await c.write("joinCup", [g(100)], FOURTH);
    await c.no("leaveCup");
    const play = async (tie: number, x: Address, o: Address, squares: number[]) => { for (const [i, s] of squares.entries()) await c.write("place", [n(tie), n(s)], i % 2 ? o : x); };
    await c.no("place", [n(0), n(0)], GUEST);
    await play(0, MEMBER, GUEST, [0, 3, 1, 4, 2]);
    await c.no("place", [n(0), n(8)], GUEST);
    await c.no("place", [n(2), n(8)]);
    // A draw sends O through.
    await play(1, THIRD, FOURTH, [0, 1, 2, 4, 3, 5, 7, 6, 8]);
    expect((await c.look() as unknown as { ties: { winner: string; o: string }[] }).ties[2].o).toBe(FOURTH);
    await c.no("callTime", [n(2)], GUEST);
    await c.write("place", [n(2), n(0)]);
    c.days(1.1);
    await c.no("place", [n(2), n(1)], FOURTH);
    const second = await c.balance(FOURTH);
    expect(await c.gain(MEMBER, () => c.write("callTime", [n(2)], GUEST))).toBe(280);
    expect(await c.balance(FOURTH)).toBe(second + g(120));
    await c.write("openCup", [g(10)], GUEST);
    expect((await c.look()).joined).toBe(n(1));
  },
  "three-lanes": async (c) => {
    const nft = c.main.address, lanes = [6, 4, 0] as const;
    const seal = keccak256(encodePacked(["uint8", "uint8", "uint8", "bytes32", "address"], [...lanes, SALT, GUEST]));
    await c.no("sealFight", [seal], GUEST);
    await c.write("getFighter", [], GUEST);
    await c.no("getFighter", [], GUEST);
    await c.no("bringFighter", [nft, n(1)], THIRD);
    await c.write("getFighter", [], THIRD);
    await c.write("sealFight", [seal], GUEST);
    await c.no("answerFight", [n(0), [5, 5, 0]], GUEST);
    await c.no("answerFight", [n(0), [5, 5, 5]], THIRD);
    await c.no("openSeal", [n(0), lanes, SALT], GUEST);
    await c.write("answerFight", [n(0), [0, 0, 10]], THIRD);
    await c.no("openSeal", [n(0), [0, 5, 5], SALT], GUEST);
    await c.write("openSeal", [n(0), lanes, SALT], GUEST);
    expect(await c.read("winsOf", [GUEST])).toBe(n(1));
    await c.no("openSeal", [n(0), lanes, SALT], GUEST);
    await c.write("sealFight", [seal], GUEST);
    await c.write("answerFight", [n(1), [3, 3, 4]], THIRD);
    await c.no("callTime", [n(1)], THIRD);
    c.days(1.1);
    await c.no("openSeal", [n(1), lanes, SALT], GUEST);
    await c.write("callTime", [n(1)], THIRD);
    expect(await c.read("winsOf", [THIRD])).toBe(n(1));
    // An NFT that moved on can't fight for its old owner.
    await c.write("transferFrom", [GUEST, MEMBER, n(1)], GUEST);
    await c.no("sealFight", [seal], GUEST);
    expect((await c.look(GUEST)).ready).toBe(false);
    await c.write("bringFighter", [nft, n(1)]);
  },
  "quick-fire": async (c) => {
    const seal = keccak256(encodePacked(["uint8", "bytes32", "address"], [2, SALT, MEMBER]));
    const ask = [["Q", "A", "B", "C", "D"], seal, n(10), g(100)];
    await c.write("ask", ask);
    await c.no("answer", [n(0), 2]);
    await c.write("answer", [n(0), 2], GUEST);
    await c.no("answer", [n(0), 1], GUEST);
    await c.write("answer", [n(0), 0], THIRD);
    await c.no("openAnswer", [n(0), 2, SALT]);
    c.advance(n(601));
    await c.no("answer", [n(0), 2], THIRD);
    await c.no("openAnswer", [n(0), 0, SALT]);
    await c.no("collect", [n(0)], GUEST);
    await c.no("takeBack", [n(0)]);
    await c.write("openAnswer", [n(0), 2, SALT]);
    await c.no("collect", [n(0)], THIRD);
    expect(await c.gain(GUEST, () => c.write("collect", [n(0)], GUEST))).toBe(100);
    await c.no("collect", [n(0)], GUEST);
    // The host goes quiet: everyone who played shares it.
    await c.write("ask", ask);
    await c.write("answer", [n(1), 1], GUEST);
    await c.write("answer", [n(1), 2], THIRD);
    c.days(1.1);
    await c.no("openAnswer", [n(1), 2, SALT]);
    await c.no("takeBack", [n(1)]);
    expect(await c.gain(THIRD, () => c.write("collect", [n(1)], THIRD))).toBe(50);
    expect(await c.gain(GUEST, () => c.write("collect", [n(1)], GUEST))).toBe(50);
    await c.write("ask", ask);
    c.advance(n(601));
    expect(await c.gain(MEMBER, () => c.write("takeBack", [n(2)]))).toBe(100);
    await c.no("takeBack", [n(2)]);
    await c.no("openAnswer", [n(2), 2, SALT]);
  },
  "danfo-dash": async (c) => {
    await c.no("saveRun", [n(10), n(1)], GUEST);
    await c.write("saveRun", [n(10), n(0)], GUEST);
    await c.write("saveRun", [n(30), n(0)], THIRD);
    await c.write("buyShields", [], GUEST);
    await c.write("saveRun", [n(50), n(2)], GUEST);
    await c.write("saveRun", [n(5), n(1)], GUEST);
    await c.no("saveRun", [n(5), n(1)], GUEST);
    await c.no("saveRun", [n(100001), n(0)], GUEST);
    expect((await c.look() as unknown as { board: { best: bigint }[] }).board.map((s) => Number(s.best))).toEqual([50, 30]);
    expect(await c.read("bestOf", [GUEST])).toBe(n(50));
    expect(await c.gain(MEMBER, () => c.write("collect"))).toBe(15);
  },
  "launch-night": async (c) => {
    await c.no("lightStar", ["Hi", 0], GUEST);
    await c.no("setNight", ["Album", c.time() + n(100)], GUEST);
    await c.write("setNight", ["Album", c.time() + n(1000)]);
    await c.write("lightStar", ["Loud", 2], GUEST);
    await c.no("lightStar", ["Again", 2], GUEST);
    await c.no("setNight", ["Later", c.time() + n(9000)]);
    expect(await c.gain(GUEST, () => c.write("sendSpark", [n(1)], THIRD))).toBe(5);
    c.advance(n(1100));
    await c.no("lightStar", ["Late", 1], THIRD);
    expect(await c.gain(GUEST, () => c.write("sendSpark", [n(1)]))).toBe(5);
    await c.no("sendSpark", [n(1)], GUEST);
    await c.no("sendSpark", [n(2)]);
  },
  "beat-bank": async (c) => {
    await c.write("startBeat", ["Bounce", 0, 0x1111]);
    await c.no("startBeat", ["Second", 0, 1], GUEST);
    await c.no("layTrack", [n(0), 0, 5], GUEST);
    await c.no("layTrack", [n(0), 1, 0], GUEST);
    await c.no("support", [n(0), g(4)], THIRD);
    await c.write("layTrack", [n(0), 1, 5], GUEST);
    await c.write("layTrack", [n(0), 2, 5], GUEST);
    await c.no("layTrack", [n(0), 3, 5], GUEST);
    await c.write("layTrack", [n(0), 3, 9], THIRD);
    await c.write("support", [n(0), g(100)], FOURTH);
    expect(await c.gain(GUEST, () => c.write("collect", [], GUEST))).toBe(50);
    await c.no("collect", [], GUEST);
    expect(await c.gain(MEMBER, () => c.write("collect"))).toBe(25);
    await c.write("startBeat", ["Second", 3, 1], GUEST);
  },
  "boss-bash": async (c) => {
    await c.write("wakeBoss", ["Deadline", n(23), n(1)]);
    await c.write("hit", [n(0), n(1)]);
    await c.no("hit", [n(0), n(1)]);
    await c.no("heavyHit", [n(0), n(2)]);
    await c.write("heavyHit", [n(0), n(1)]);
    await c.write("addLoot", [n(0), g(90)], THIRD);
    await c.no("collect", [n(0)]);
    // 12 health left: 10, then the last 2.
    await c.write("heavyHit", [n(0), n(2)], GUEST);
    await c.write("heavyHit", [n(0), n(2)], FOURTH);
    await c.no("heavyHit", [n(0), n(1)]);
    // Gold hit 12, Red 11. Loot 105: gold 63, red 42.
    expect(await c.gain(GUEST, () => c.write("collect", [n(0)], GUEST))).toBe(52.5);
    expect(await c.gain(FOURTH, () => c.write("collect", [n(0)], FOURTH))).toBe(10.5);
    expect(await c.gain(MEMBER, () => c.write("collect", [n(0)]))).toBe(42);
    await c.no("collect", [n(0)]);
    await c.no("collect", [n(0)], THIRD);
    expect(await c.read("held")).toBe(n(0));
    await c.write("wakeBoss", ["Generator", n(1000), n(1)], GUEST);
    await c.write("heavyHit", [n(1), n(1)], GUEST);
    c.days(1.1);
    expect(await c.gain(GUEST, () => c.write("collect", [n(1)], GUEST))).toBe(5);
    await c.no("hit", [n(1), n(1)], GUEST);
  },
  "fork-tales": async (c) => {
    await c.no("writePage", [n(0), "Go", "On"], GUEST);
    await c.write("openBook", ["Bus", "It stopped."]);
    await c.no("openBook", ["Two", "Again"]);
    await c.no("writePage", [n(0), "Go", "On"]);
    for (const w of [GUEST, THIRD, FOURTH]) await c.write("writePage", [n(0), "Path", "Text"], w);
    await c.no("writePage", [n(0), "Path", "Text"], GUEST);
    await c.write("writePage", [n(1), "Path", "x".repeat(280)]);
    await c.no("writePage", [n(1), "Path", "x".repeat(281)], THIRD);
    expect(await c.gain(GUEST, () => c.write("thank", [n(1), g(20)], THIRD))).toBe(20);
    await c.no("thank", [n(1), g(20)], GUEST);
    expect((await c.look()).mine).toBe(n(2));
  },
  "pop-card": async (c) => {
    const secret = privateKeyToAccount(SALT);
    const sign = async (id: number, w: Address) => secret.signMessage({ message: { raw: await c.read("openingHash", [n(id), w]) as Hex } });
    await c.write("makeCard", ["Ada", "Happy birthday", 0, secret.address, g(100)]);
    // Someone who sees THIRD's opening can't send the gift to themselves.
    await c.no("openCard", [n(0), await sign(0, THIRD)], GUEST);
    expect(await c.gain(THIRD, async () => c.write("openCard", [n(0), await sign(0, THIRD)], THIRD))).toBe(100);
    await c.no("openCard", [n(0), await sign(0, THIRD)], THIRD);
    await c.write("makeCard", ["Ada", "Again", 1, secret.address, g(40)]);
    await c.no("openCard", [n(1), await sign(0, THIRD)], THIRD);
    await c.no("takeBack", [n(1)]);
    c.days(31);
    await c.no("takeBack", [n(1)], GUEST);
    expect(await c.gain(MEMBER, () => c.write("takeBack", [n(1)]))).toBe(40);
    await c.no("openCard", [n(1), await sign(1, THIRD)], THIRD);
  },
  "next-up": async (c) => {
    await c.no("joinLine", ["Ada", g(50)], GUEST);
    await c.write("openLine", ["Salon", g(50), n(15)]);
    for (const w of [GUEST, THIRD, FOURTH]) await c.write("joinLine", ["Ada", g(50)], w);
    await c.no("joinLine", ["Ada", g(50)], GUEST);
    expect((await c.look(FOURTH)).ahead).toBe(n(2));
    expect(await c.gain(GUEST, () => c.write("leaveLine", [], GUEST))).toBe(50);
    await c.no("markServed", [n(2)]);
    await c.write("callNext");
    await c.no("leaveLine", [], THIRD);
    await c.no("markMissed", [n(2)]);
    expect(await c.gain(THIRD, () => c.write("markServed", [n(2)]))).toBe(50);
    await c.no("markServed", [n(2)]);
    await c.write("callNext");
    c.advance(n(601));
    expect(await c.gain(MEMBER, () => c.write("markMissed", [n(3)]))).toBe(50);
    await c.no("callNext");
    await c.write("joinLine", ["Ada", g(50)], GUEST);
    await c.write("callNext");
    c.days(1.1);
    expect(await c.gain(GUEST, () => c.write("leaveLine", [], GUEST))).toBe(50);
    await c.write("closeLine");
    await c.no("joinLine", ["Ada", g(50)], GUEST);
    // Someone called and forgotten stays at the counter however many are called after them.
    await c.write("openLine", ["Salon", g(50), n(15)]);
    await c.write("joinLine", ["Slow", g(50)], GUEST);
    await c.write("callNext");
    const called = async () => (await c.look() as unknown as { called: { id: bigint }[] }).called.map((t) => Number(t.id));
    const [slow] = await called();
    for (let i = 1; i <= 70; i++) {
      await c.write("joinLine", ["Quick", g(50)], THIRD);
      await c.write("callNext");
      expect(await called()).toEqual([slow + i, slow]);
      await c.write("markServed", [n(slow + i)]);
    }
    expect(await c.gain(GUEST, () => c.write("markServed", [n(slow)]))).toBe(50);
    expect(await called()).toEqual([]);
  },
  "wall-of-dots": async (c) => {
    const spot = (place: number, colour: number) => n(place * 16 + colour);
    const at = async (place: number) => { const { walls } = await c.look() as unknown as { walls: { rows: bigint[] }[] }; return Number((walls[0].rows[Math.floor(place / 64)] >> n(place % 64 * 4)) & n(15)); };
    await c.write("paint", [[spot(0, 3), spot(1023, 15), spot(65, 7)]], GUEST);
    await c.no("paint", [[spot(1, 3)]], GUEST);
    expect([await at(0), await at(1023), await at(65), await at(64)]).toEqual([3, 15, 7, 0]);
    await c.write("paint", [[spot(0, 0)]], THIRD);
    expect(await at(0)).toBe(0);
    c.days(7);
    await c.write("paint", [[spot(5, 5)]], GUEST);
    const look = await c.look(GUEST) as unknown as { walls: unknown[]; mine: bigint; painters: bigint };
    expect([look.walls.length, look.mine, look.painters]).toEqual([2, n(4), n(2)]);
  },
  "double-up": async (c) => {
    await c.write("postCause", ["Printer"], GUEST);
    await c.no("support", [n(0), g(10)], THIRD);
    await c.no("check", [n(0), true], GUEST);
    await c.write("check", [n(0), true]);
    await c.write("fillPool", [g(60)]);
    await c.write("support", [n(0), g(100)], THIRD);
    await c.write("support", [n(0), g(100)], THIRD);
    expect((await c.look()).pool).toBe(g(10));
    await c.write("support", [n(0), g(20)], FOURTH);
    await c.no("support", [n(0), g(20)], GUEST);
    expect(await c.gain(GUEST, () => c.write("collect", [n(0)], GUEST))).toBe(280);
    await c.no("collect", [n(0)], GUEST);
    await c.write("postCause", ["Two"], THIRD);
    await c.write("check", [n(1), false]);
    await c.no("check", [n(1), true]);
    expect(await c.read("held")).toBe(n(0));
  },
  "gift-mint": async (c) => {
    await c.write("openShop", ["Print", g(40)]);
    await c.write("joinList", ["Ada"], GUEST);
    await c.no("sendGift", [n(0), THIRD, "Hi", g(40)]);
    await c.no("sendGift", [n(0), GUEST, "Hi", g(39)]);
    await c.no("sendGift", [n(0), GUEST, "Hi", g(40)], GUEST);
    await c.write("sendGift", [n(0), GUEST, "Hi", g(40)], THIRD);
    expect(await c.read("ownerOf", [n(1)])).toBe(GUEST);
    // A real GoodBuild NFT from another app: its own shop is paid, and the friend gets it.
    const other = await c.deployBeside("Badge", `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import {GoodNFT} from "./goodbuild/GoodNFT.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
contract Badge is GoodNFT { constructor(IERC20 gd, address owner) GoodNFT("Badge", "BDG", gd, 25 ether, 100, 0, "ipfs://x", owner) {} }`, [c.gd.address, THIRD]);
    await c.no("stock", ["Badge", other.address], GUEST);
    await c.no("stock", ["Not an NFT", c.gd.address]);
    await c.write("stock", ["Badge", other.address]);
    await c.write("sendGift", [n(1), GUEST, "Well done", g(25)], THIRD);
    expect(await c.balance(other.address)).toBe(g(25));
    expect(await c.readTarget(other, "balanceOf", [GUEST])).toBe(n(1));
    expect(await c.gain(MEMBER, () => c.write("collect"))).toBe(40);
    // One that limits each wallet would stop after its first gift, since the shop does the minting.
    const limited = await c.deployBeside("OneEach", `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import {GoodNFT} from "./goodbuild/GoodNFT.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
contract OneEach is GoodNFT { constructor(IERC20 gd, address owner) GoodNFT("One", "ONE", gd, 25 ether, 100, 1, "ipfs://x", owner) {} }`, [c.gd.address, THIRD]);
    await c.no("stock", ["One each", limited.address]);
  },
  "app-radar": async (c) => {
    await c.no("addApp", ["Person", GUEST]);
    await c.write("addApp", ["Radar", c.main.address], GUEST);
    await c.no("takeReading", [n(1)]);
    await c.call(c.gd, "mint", [c.gd.address, g(70)]);
    await c.write("addApp", ["Dollar", c.gd.address]);
    await c.call(c.gd, "mint", [c.gd.address, g(30)]);
    for (let i = 0; i < 26; i++) { c.advance(n(3600)); await c.write("takeReading", [n(2)], THIRD); }
    const { list } = await c.look() as unknown as { list: { readings: { amount: bigint }[] }[] };
    expect([list[0].readings.length, list[0].readings.at(-1)!.amount]).toEqual([24, g(100)]);
    await c.write("follow", [n(2)], GUEST);
    await c.write("follow", [n(2)], GUEST);
    await c.no("follow", [n(3)], GUEST);
  },
  "triple-crown": async (c) => {
    await c.write("saveReflex", [n(700)], GUEST);
    await c.no("saveReflex", [n(901)], GUEST);
    await c.write("join", ["Ada"], GUEST);
    await c.no("join", ["Ada"], GUEST);
    await c.write("join", ["Bola"], THIRD);
    await c.write("saveReflex", [n(350)], THIRD);
    const game = await c.deployBeside("Game", `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
contract Game { mapping(address => uint256) public bestOf; function play(uint256 score) external { bestOf[msg.sender] = score; } }`);
    await c.no("addGame", [n(1), "Dollar", c.gd.address]);
    await c.no("addGame", [n(0), "Game", game.address]);
    await c.no("addGame", [n(1), "Game", game.address], GUEST);
    await c.write("addGame", [n(1), "Game", game.address]);
    await c.call(game, "play", [n(80)], THIRD);
    await c.call(game, "play", [n(20)], GUEST);
    await c.write("refresh", [THIRD], GUEST);
    await c.write("refresh", [GUEST]);
    await c.no("refresh", [FOURTH]);
    const { players } = await c.look() as unknown as { players: { points: bigint }[] };
    expect(players.map((p) => Number(p.points))).toEqual([125, 150]);
  },
  "duo-studio": async (c) => {
    await c.write("startDuo", ["Braids"], GUEST);
    await c.no("addMoney", [g(10)], GUEST);
    await c.write("askToJoin", [n(1)], FOURTH);
    await c.no("answerPartner", [true], FOURTH);
    await c.write("answerPartner", [false], GUEST);
    await c.write("askToJoin", [n(1)], THIRD);
    await c.no("askToJoin", [n(1)], FOURTH);
    await c.write("answerPartner", [true], GUEST);
    await c.write("addMoney", [g(100)], GUEST);
    await c.write("addMoney", [g(51)], THIRD);
    await c.no("askFor", ["All", g(152)], GUEST);
    await c.write("askFor", ["Combs", g(50)], GUEST);
    await c.no("answerAsk", [n(0), true], GUEST);
    await c.no("answerAsk", [n(0), true], MEMBER);
    expect(await c.gain(GUEST, () => c.write("answerAsk", [n(0), true], THIRD))).toBe(50);
    await c.no("answerAsk", [n(0), true], THIRD);
    await c.write("closeDuo", [], GUEST);
    await c.no("closeDuo", [], GUEST);
    await c.write("keepGoing", [], THIRD);
    await c.write("closeDuo", [], THIRD);
    c.days(31);
    const before = await c.balance(GUEST);
    expect(await c.gain(THIRD, () => c.write("closeDuo", [], THIRD))).toBe(50.5);
    expect(await c.balance(GUEST)).toBe(before + g(50.5));
    await c.write("startDuo", ["Again"], GUEST);
    await c.write("closeDuo", [], GUEST);
    await c.no("askToJoin", [n(2)], THIRD);
  },
  "top-ten": async (c) => {
    await c.no("listApp", ["A", "https://a.b", g(9)]);
    for (let i = 0; i < 12; i++) await c.write("listApp", ["App", "https://a.b", g(10 + (i * 7) % 12)], i % 2 ? GUEST : THIRD);
    const top = async () => (await c.look() as unknown as { top: { behind: bigint }[] }).top.map((e) => Number(e.behind / UNIT));
    expect(await top()).toEqual([21, 20, 19, 18, 17, 16, 15, 14, 13, 12]);
    await c.write("backApp", [n(0), g(90)], FOURTH);
    expect((await top())[0]).toBe(100);
    await c.no("takeBack", [n(0)], FOURTH);
    await c.no("hide", [n(0), true], GUEST);
    await c.write("hide", [n(0), true]);
    expect((await top())[0]).toBe(21);
    expect(await c.gain(FOURTH, () => c.write("takeBack", [n(0)], FOURTH))).toBe(90);
    await c.no("takeBack", [n(0)], FOURTH);
    await c.no("backApp", [n(0), g(10)], FOURTH);
    c.days(3.1);
    expect(await c.gain(GUEST, () => c.write("takeBack", [n(1)], GUEST))).toBe(17);
  },
  "remix-tree": async (c) => {
    await c.write("plant", [n(0), "Seed"], GUEST);
    await c.write("plant", [n(1), "Sprout"], THIRD);
    await c.write("plant", [n(2), "Leaf"], FOURTH);
    await c.no("plant", [n(4), "Lost"], FOURTH);
    await c.write("love", [n(3), g(100)]);
    await c.no("love", [n(3), g(100)], FOURTH);
    expect(await c.gain(FOURTH, () => c.write("collect", [], FOURTH))).toBe(70);
    expect(await c.gain(THIRD, () => c.write("collect", [], THIRD))).toBe(20);
    expect(await c.gain(GUEST, () => c.write("collect", [], GUEST))).toBe(10);
    await c.no("collect", [], GUEST);
    await c.write("love", [n(1), g(5)]);
    expect(await c.gain(GUEST, () => c.write("collect", [], GUEST))).toBe(5);
  },
  "show-up": async (c) => {
    await c.write("makeEvent", ["Football", c.time() + n(86400 * 2), g(60), n(3)]);
    for (const w of [GUEST, THIRD, FOURTH]) await c.write("sayYes", [n(0), "Ada", g(60)], w);
    await c.no("sayYes", [n(0), "Ada", g(60)]);
    expect(await c.gain(FOURTH, () => c.write("cancelMine", [n(0)], FOURTH))).toBe(60);
    await c.write("sayYes", [n(0), "Ada", g(60)], FOURTH);
    await c.no("markHere", [n(0), GUEST]);
    c.days(2);
    await c.no("cancelMine", [n(0)], GUEST);
    await c.no("markHere", [n(0), GUEST], GUEST);
    await c.write("markHere", [n(0), GUEST]);
    await c.write("markHere", [n(0), THIRD]);
    await c.no("markHere", [n(0), THIRD]);
    await c.no("collect", [n(0)], GUEST);
    c.days(1);
    expect(await c.gain(GUEST, () => c.write("collect", [n(0)], GUEST))).toBe(90);
    expect(await c.gain(THIRD, () => c.write("collect", [n(0)], THIRD))).toBe(90);
    await c.no("collect", [n(0)], FOURTH);
    await c.no("collect", [n(0)], GUEST);
    // Marking one friend can't empty everyone else: the extra stops at double, and the rest goes back.
    await c.write("makeEvent", ["Rigged", c.time() + n(100), g(30), n(5)], GUEST);
    for (const w of [MEMBER, THIRD, FOURTH]) await c.write("sayYes", [n(1), "Ada", g(30)], w);
    await c.write("markHere", [n(1), FOURTH], GUEST);
    c.days(1.1);
    expect(await c.gain(FOURTH, () => c.write("collect", [n(1)], FOURTH))).toBe(60);
    expect(await c.gain(THIRD, () => c.write("collect", [n(1)], THIRD))).toBe(15);
    expect(await c.gain(MEMBER, () => c.write("collect", [n(1)]))).toBe(15);
    // An older event opens by its number, with its own guests.
    const first = await c.look(MEMBER, 1) as unknown as { list: { name: string }[]; guests: unknown[] };
    expect([first.list[0].name, first.guests.length]).toEqual(["Football", 3]);
    // A host who marks nobody can't make anyone lose out.
    await c.write("makeEvent", ["Quiet", c.time() + n(100), g(10), n(3)]);
    await c.write("sayYes", [n(2), "Ada", g(10)], GUEST);
    c.days(2);
    expect(await c.gain(GUEST, () => c.write("collect", [n(2)], GUEST))).toBe(10);
    expect(await c.read("held")).toBe(n(0));
  },
  "split-it": async (c) => {
    await c.write("startBill", ["Dinner"], GUEST);
    await c.no("addItem", [n(1), "Suya", g(100), n(3)]);
    await c.write("addItem", [n(1), "Suya", g(100), n(3)], GUEST);
    await c.write("addItem", [n(1), "Zobo", g(50), n(1)], GUEST);
    const { bill } = await c.look() as unknown as { bill: { items: { price: bigint }[]; total: bigint } };
    const part = bill.items[0].price / n(3);
    await c.no("payMine", [n(1), [n(1), n(1)], g(50)], THIRD);
    await c.no("payMine", [n(1), [n(1), n(1)], part + g(50)], GUEST);
    expect(await c.gain(GUEST, () => c.write("payMine", [n(1), [n(1), n(1)], part + g(50)], THIRD))).toBeCloseTo(83.333, 2);
    await c.no("payMine", [n(1), [n(0), n(1)], g(50)]);
    await c.no("payMine", [n(1), [n(3), n(0)], part * n(3)]);
    await c.write("payMine", [n(1), [n(2)], part * n(2)]);
    expect(await c.read("settled")).toBe(bill.total);
    // An older bill opens by its number, however many came after it.
    await c.write("startBill", ["Lunch"], THIRD);
    const named = async (no: number) => (await c.look(MEMBER, no) as unknown as { bill: { name: string } }).bill.name;
    expect([await named(0), await named(1), await named(2), await named(9)]).toEqual(["Lunch", "Dinner", "Lunch", "Lunch"]);
  },
  "skip-ahead": async (c) => {
    await c.no("join", ["Ada", n(0)], GUEST);
    await c.write("openList", ["Market"]);
    await c.write("join", ["Ada", n(9)], GUEST);
    await c.write("join", ["Bola", n(0)], THIRD);
    await c.write("join", ["Efe", n(2)], FOURTH);
    await c.no("join", ["Efe", n(2)], FOURTH);
    await c.no("letIn", [n(1)], GUEST);
    await c.no("letIn", [n(4)]);
    await c.write("letIn", [n(2)]);
    const { people } = await c.look() as unknown as { people: { inside: boolean }[] };
    expect(people.map((p) => p.inside)).toEqual([true, true, false]);
    await c.no("letIn", [n(2)]);
  },
  "seven-straight": async (c) => {
    await c.write("begin", ["Read", g(70)], GUEST);
    await c.write("begin", ["Run", g(70)], THIRD);
    await c.no("begin", ["Two", g(70)], GUEST);
    for (let i = 0; i < 7; i++) {
      await c.write("tick", ["Done"], GUEST);
      await c.no("tick", ["Done"], GUEST);
      if (i < 2) await c.write("tick", ["Done"], THIRD);
      if (i < 6) await c.no("finish", [], GUEST);
      c.days(1);
    }
    await c.no("tick", ["Late"], THIRD);
    expect(await c.gain(THIRD, () => c.write("finish", [], THIRD))).toBe(20);
    expect(await c.gain(GUEST, () => c.write("finish", [], GUEST))).toBe(75);
    await c.no("finish", [], GUEST);
    expect(await c.read("bonus")).toBe(g(45));
    await c.write("begin", ["Again", g(7)], THIRD);
    await c.write("cheer", [n(3)], GUEST);
    await c.no("cheer", [n(3)], GUEST);
    await c.no("cheer", [n(3)], THIRD);
  },
  "kiosk-till": async (c) => {
    await c.write("addProduct", ["Kiosk", "Puff puff", g(100)]);
    await c.write("addProduct", ["Ignored", "Indomie", g(600)]);
    await c.no("addProduct", ["Mine", "Mine", g(1)], GUEST);
    await c.no("buy", [n(0), g(1)], GUEST);
    for (let i = 0; i < 9; i++) await c.write("buy", [n(0), g(100)], GUEST);
    // Buying alone earns nothing: a stamp needs the shop to hand the order over.
    await c.no("buyFree", [n(0)], GUEST);
    await c.no("collect");
    await c.no("handOver", [n(1)], GUEST);
    for (let i = 1; i < 10; i++) await c.write("handOver", [n(i)]);
    await c.no("buyFree", [n(1)], GUEST);
    await c.write("buyFree", [n(0)], GUEST);
    await c.no("buyFree", [n(0)], GUEST);
    await c.no("refund", [n(1)]);
    await c.write("buy", [n(0), g(100)], GUEST);
    await c.no("refund", [n(11)], GUEST);
    expect(await c.gain(MEMBER, () => c.write("collect"))).toBe(900);
    c.days(1.1);
    expect((await c.look()).waiting).toBe(n(2));
    expect(await c.gain(GUEST, () => c.write("refund", [n(11)], GUEST))).toBe(100);
    expect(await c.read("stampsOf", [GUEST])).toBe(n(0));
    await c.no("refund", [n(10)], THIRD);
    // The free one was never handed over: its nine stamps come back once, and still buy the same thing.
    await c.write("refund", [n(10)], GUEST);
    await c.no("refund", [n(10)], GUEST);
    expect(await c.look(GUEST)).toMatchObject({ stamps: n(9), average: g(100) });
    await c.write("setProduct", [n(0), g(100), true]);
    await c.no("buy", [n(0), g(100)], GUEST);
    expect((await c.look(THIRD) as unknown as { orders: unknown[] }).orders).toHaveLength(0);
    // Everyone can page back to their first order.
    for (const w of [MEMBER, GUEST]) {
      await c.write("setProduct", [n(0), g(100), false]);
      for (let i = 0; i < 4; i++) await c.write("buy", [n(0), g(1 + 99)], GUEST);
      const page = async (at: number) => (await c.look(w, at) as unknown as { orders: { id: bigint }[] }).orders.map((o) => Number(o.id));
      expect((await page(0)).length + (await page(1)).length).toBe(w === MEMBER ? 15 : 19);
      if (w === GUEST) expect((await page(1)).at(-1)).toBe(1);
    }
  },
  "treasure-trail": async (c) => {
    const codes = [1, 2, 3, 4].map((i) => privateKeyToAccount(("0x" + String(i).repeat(64)) as Hex));
    const make = [["Run", "A", "B", "C", "D"], codes.map((k) => k.address), g(100), n(2)];
    const find = async (id: number, spot: number, w: Address, code = spot) => c.write("claimSpot", [n(id), n(spot), await codes[code].signMessage({ message: { raw: await c.read("findHash", [n(id), n(spot), w]) as Hex } })], w);
    await c.write("makeTrail", make);
    await c.no("makeTrail", make, GUEST);
    await expect(find(0, 1, GUEST)).rejects.toThrow();
    await expect(find(0, 0, GUEST, 1)).rejects.toThrow();
    await expect(find(0, 0, MEMBER)).rejects.toThrow();
    for (let i = 0; i < 3; i++) await find(0, i, GUEST);
    // A find copied from someone else's tap doesn't work.
    const theirs = await codes[0].signMessage({ message: { raw: await c.read("findHash", [n(0), n(0), GUEST]) as Hex } });
    await c.no("claimSpot", [n(0), n(0), theirs], THIRD);
    expect(await c.gain(GUEST, () => find(0, 3, GUEST))).toBe(50);
    await expect(find(0, 3, GUEST)).rejects.toThrow();
    await c.no("closeTrail", [n(0)]);
    c.days(15);
    await c.no("closeTrail", [n(0)], GUEST);
    expect(await c.gain(MEMBER, () => c.write("closeTrail", [n(0)]))).toBe(50);
    await expect(find(0, 0, THIRD)).rejects.toThrow();
    await c.write("makeTrail", make, GUEST);
  },
  "shout-swap": async (c) => {
    const start = async (id: number) => { await c.write("offer", ["Story", "Reel", g(50), n(3)], GUEST); await c.write("accept", [n(id), g(50)], THIRD); };
    await c.write("offer", ["Story", "Reel", g(50), n(3)], GUEST);
    await c.no("accept", [n(0), g(50)], GUEST);
    expect(await c.gain(GUEST, () => c.write("takeDown", [n(0)], GUEST))).toBe(50);
    await start(1);
    await c.no("looksGood", [n(1)], GUEST);
    await c.no("posted", [n(1), "https://x.y"]);
    await c.write("posted", [n(1), "https://x.y"], GUEST);
    await c.write("posted", [n(1), "https://x.y"], THIRD);
    await c.write("looksGood", [n(1)], GUEST);
    const before = await c.balance(GUEST);
    expect(await c.gain(THIRD, () => c.write("looksGood", [n(1)], THIRD))).toBe(50);
    expect(await c.balance(GUEST)).toBe(before + g(50));
    await start(2);
    await c.write("posted", [n(2), "https://x.y"], THIRD);
    await c.no("settle", [n(2)], THIRD);
    c.days(3.1);
    await c.no("posted", [n(2), "https://x.y"], GUEST);
    expect(await c.gain(THIRD, () => c.write("settle", [n(2)], THIRD))).toBe(100);
    await c.no("settle", [n(2)], THIRD);
  },
  "clap-wall": async (c) => {
    await c.write("hang", ["One", "Line", "https://a.b"], GUEST);
    await c.no("clapFor", [n(0), n(1)], GUEST);
    await c.write("clapFor", [n(0), n(7)], THIRD);
    await c.no("clapFor", [n(0), n(4)], THIRD);
    await c.write("clapFor", [n(0), n(3)], THIRD);
    await c.no("clapFor", [n(0), n(1)], THIRD);
    c.days(8);
    await c.write("clapFor", [n(0), n(2)], THIRD);
    await c.write("hang", ["Mine", "Line", "https://a.b"]);
    await c.write("hang", ["Mine too", "Line", "https://a.b"]);
    await c.write("hang", ["Quiet", "Line", "https://a.b"]);
    await c.write("clapFor", [n(1), n(1)], THIRD);
    await c.write("clapFor", [n(2), n(3)], THIRD);
    expect((await c.look() as unknown as { best: { title: string }[] }).best.map((x) => x.title)).toEqual(["Mine too", "One", "Mine"]);
    for (const id of [1, 2, 3]) await c.write("takeDown", [n(id)]);
    const { wall, left } = await c.look(THIRD) as unknown as { wall: { claps: bigint; week: bigint }[]; left: bigint };
    expect([wall.at(-1)!.claps, wall.at(-1)!.week, left]).toEqual([n(12), n(2), n(4)]);
    for (let i = 0; i < 5; i++) await c.write("hang", ["More", "Line", "https://a.b"], GUEST);
    await c.no("hang", ["Seven", "Line", "https://a.b"], GUEST);
    await c.no("takeDown", [n(0)], THIRD);
    await c.write("takeDown", [n(0)]);
    await c.no("takeDown", [n(0)], GUEST);
    await c.no("clapFor", [n(0), n(1)], THIRD);
    await c.write("hang", ["Again", "Line", "https://a.b"], GUEST);
  },
  "pitch-thirty": async (c) => {
    await c.write("takeStage", ["One", "A", "B", "C"], GUEST);
    await c.no("takeStage", ["Two", "A", "B", "C"], GUEST);
    for (const w of [GUEST, THIRD, FOURTH]) { await c.write("askToJudge", [], w); await c.write("pickJudge", [w]); }
    await c.no("pickJudge", [GUEST]);
    await c.no("score", [n(0), [n(9), n(9), n(9)]], GUEST);
    await c.no("score", [n(0), [n(11), n(9), n(9)]], THIRD);
    await c.write("score", [n(0), [n(9), n(9), n(9)]], THIRD);
    await c.no("score", [n(0), [n(9), n(9), n(9)]], THIRD);
    const score = async () => (await c.look() as unknown as { pitches: { score: bigint }[] }).pitches[0].score;
    expect(await score()).toBe(n(0));
    await c.write("score", [n(0), [n(6), n(7), n(8)]], FOURTH);
    expect(await score()).toBe(n(80));
  },
  "thread-mill": async (c) => {
    await c.no("saveThread", ["None", []], GUEST);
    await c.no("saveThread", ["Long", ["x".repeat(281)]], GUEST);
    await c.write("saveThread", ["One", ["First", "Second"]], GUEST);
    await c.no("keep", [n(0)], GUEST);
    await c.write("keep", [n(0)], THIRD);
    await c.no("keep", [n(0)], THIRD);
    expect(await c.read("savesFor", [GUEST])).toBe(n(1));
  },
  "live-questions": async (c) => {
    await c.no("ask", ["Early?"], GUEST);
    await c.write("openSession", ["Talk"], GUEST);
    await c.no("openSession", ["Other"], THIRD);
    await c.write("ask", ["One?"], THIRD);
    await c.write("ask", ["Two?"], FOURTH);
    await c.no("up", [n(0)], THIRD);
    await c.write("up", [n(0)], FOURTH);
    await c.write("boost", [n(0), g(30)], THIRD);
    await c.write("boost", [n(1), g(10)], THIRD);
    await c.write("boost", [n(1), g(15)], THIRD);
    await c.no("takeBack", [n(1)], THIRD);
    expect(await c.gain(GUEST, () => c.write("markAnswered", [n(0)], GUEST))).toBe(30);
    await c.no("markAnswered", [n(0)], GUEST);
    await c.no("endSession", [], THIRD);
    await c.write("endSession", [], GUEST);
    await c.no("markAnswered", [n(1)], GUEST);
    expect((await c.look(THIRD) as unknown as { owed: { id: bigint }[] }).owed.map((q) => q.id)).toEqual([n(1)]);
    expect(await c.gain(THIRD, () => c.write("takeBack", [n(1)], THIRD))).toBe(25);
    await c.no("takeBack", [n(1)], THIRD);
    // A host who walks away can't keep the floor.
    await c.write("openSession", ["Two"], GUEST);
    c.days(1.1);
    await c.no("ask", ["Late?"], THIRD);
    await c.write("openSession", ["Three"], THIRD);
  },
  "before-after": async (c) => {
    await c.no("begin", ["Same", "pages", n(5), n(5)], GUEST);
    await c.write("begin", ["Lose weight", "kilos", n(90), n(80)], GUEST);
    await c.no("vouch", [n(0), n(0)], THIRD);
    await c.write("update", [n(0), n(85), "Walking"], GUEST);
    await c.write("vouch", [n(0), n(0)], THIRD);
    await c.no("vouch", [n(0), n(0)], THIRD);
    await c.write("update", [n(0), n(79), "Swimming"], GUEST);
    await c.no("vouch", [n(0), n(0)], FOURTH);
    for (const w of [THIRD, FOURTH]) await c.write("vouch", [n(0), n(1)], w);
    expect(await c.read("proven")).toBe(n(0));
    await c.write("vouch", [n(0), n(1)]);
    expect(await c.read("proven")).toBe(n(1));
    await c.no("update", [n(0), n(78), "More"], GUEST);
    await c.no("update", [n(9), n(78), "None"], GUEST);
  },
  "mentor-match": async (c) => {
    const book = () => c.write("book", [GUEST, "Poster", g(40)], THIRD);
    await c.write("teach", ["Bola", "Canva", "@bola", g(40)], GUEST);
    await c.no("teach", ["Bola", "Canva", "@bola", g(40)], GUEST);
    await c.no("book", [GUEST, "Poster", g(39)], THIRD);
    await c.no("book", [GUEST, "Poster", g(40)], GUEST);
    await book();
    expect(await c.gain(THIRD, () => c.write("refund", [n(0)], THIRD))).toBe(40);
    await book();
    await c.no("release", [n(1), n(5)], THIRD);
    await c.write("accept", [n(1)], GUEST);
    await c.no("refund", [n(1)], THIRD);
    await c.no("collectLate", [n(1)], GUEST);
    expect(await c.gain(GUEST, () => c.write("release", [n(1), n(4)], THIRD))).toBe(40);
    await c.no("refund", [n(1)], GUEST);
    // A quiet student: the mentor is paid after seven days. One who objects: the money waits.
    await book();
    await book();
    await c.write("accept", [n(2)], GUEST);
    await c.write("accept", [n(3)], GUEST);
    await c.write("object", [n(3)], THIRD);
    c.days(7.1);
    expect(await c.gain(GUEST, () => c.write("collectLate", [n(2)], GUEST))).toBe(40);
    await c.no("collectLate", [n(3)], GUEST);
    expect(await c.gain(THIRD, () => c.write("refund", [n(3)], GUEST))).toBe(40);
    await c.write("setAway", [true], GUEST);
    await c.no("book", [GUEST, "Poster", g(40)], THIRD);
    const { mentors } = await c.look() as unknown as { mentors: { lessons: bigint; stars: bigint }[] };
    expect([mentors[0].lessons, mentors[0].stars]).toEqual([n(1), n(4)]);
  },
  "demo-day": async (c) => {
    await c.no("addPrize", [g(10)], GUEST);
    await c.write("openDay", ["Demo", n(3)]);
    await c.write("addPrize", [g(100)], FOURTH);
    await c.write("enter", ["One", "Line", "https://a.b"], GUEST);
    await c.write("enter", ["Two", "Line", "https://a.b"], THIRD);
    await c.no("enter", ["Three", "Line", "https://a.b"], THIRD);
    await c.no("vote", [n(0), n(1)], GUEST);
    await c.write("vote", [n(0), n(4)], FOURTH);
    await c.no("vote", [n(1), n(4)], FOURTH);
    await c.write("vote", [n(1), n(3)], FOURTH);
    await c.write("vote", [n(0), n(3)], FOURTH);
    await c.write("vote", [n(1), n(4)], FOURTH);
    expect(await c.read("spentBy", [FOURTH])).toBe(n(25));
    await c.write("vote", [n(1), n(1)], GUEST);
    await c.no("claimPrize", [n(1)], THIRD);
    c.days(3.1);
    await c.no("vote", [n(0), n(1)]);
    expect(await c.gain(THIRD, () => c.write("claimPrize", [n(1)], THIRD))).toBe(50);
    await c.no("claimPrize", [n(1)], THIRD);
    expect(await c.gain(GUEST, () => c.write("claimPrize", [n(0)], GUEST))).toBe(30);
    expect(await c.gain(FOURTH, () => c.write("takeBack", [], FOURTH))).toBe(20);
    await c.no("takeBack", [], FOURTH);
    expect(await c.read("held")).toBe(n(0));
  },
  "launch-vows": async (c) => {
    const vow = async (id: number) => { await c.write("makeVow", ["Shop", g(90), n(3)], GUEST); for (const w of [THIRD, FOURTH, MEMBER]) await c.write("support", [n(id)], w); };
    await vow(0);
    await c.no("support", [n(0)], THIRD);
    await c.no("judge", [n(0), true], THIRD);
    await c.write("prove", [n(0), "https://a.b"], GUEST);
    c.days(3.1);
    await c.no("prove", [n(0), "https://a.c"], GUEST);
    await c.write("judge", [n(0), true], THIRD);
    await c.no("judge", [n(0), true], THIRD);
    await c.write("judge", [n(0), false], FOURTH);
    await c.no("settle", [n(0)], GUEST);
    c.days(3);
    await c.no("judge", [n(0), false]);
    // A tie goes to the maker.
    expect(await c.gain(GUEST, () => c.write("settle", [n(0)], THIRD))).toBe(90);
    await vow(1);
    c.days(3.1);
    await c.write("judge", [n(1), false], THIRD);
    await c.write("judge", [n(1), false], FOURTH);
    await c.write("judge", [n(1), true]);
    c.days(3);
    expect(await c.gain(GUEST, () => c.write("settle", [n(1)], GUEST))).toBe(0);
    expect(await c.read("bonus")).toBe(g(90));
    // The next vow that's kept earns a tenth extra, but only if a supporter confirmed it.
    await vow(2);
    await c.write("prove", [n(2), "https://a.b"], GUEST);
    c.days(3.1);
    await c.write("judge", [n(2), true], THIRD);
    c.days(3);
    expect(await c.gain(GUEST, () => c.write("settle", [n(2)], GUEST))).toBe(99);
    await c.no("settle", [n(2)], GUEST);
    await vow(3);
    c.days(6.1);
    expect(await c.gain(GUEST, () => c.write("settle", [n(3)], GUEST))).toBe(90);
    expect(await c.read("held")).toBe(g(81));
    expect(await c.read("launched")).toBe(n(2));
  },
};

/** Fills an app past its first page, one record at a time. `list` is where look() puts them. */
export const longLists: Record<string, { count: number; list: string; add: (c: Easy, i: number) => Promise<unknown>; before?: (c: Easy) => Promise<unknown> }> = {
  "safe-trade": { count: 26, list: "deals", add: (c, i) => c.write("listItem", ["Item " + i, g(1)]) },
  "group-buy": { count: 26, list: "list", add: (c, i) => c.write("startOrder", ["Order " + i, g(1), n(2), n(3)]) },
  "rent-it": { count: 26, list: "things", add: (c, i) => c.write("listThing", ["Thing " + i, g(1), g(2)]) },
  "print-shop": { count: 26, list: "shop", add: (c, i) => c.write("publishWork", ["Work " + i, 0, g(1), n(2)]) },
  "four-up": { count: 14, list: "list", add: async (c, i) => { await c.write("startGame", [g(1)]); await c.write("cancelGame", [n(i)]); } },
  "three-lanes": { count: 14, list: "list", before: (c) => c.write("getFighter"), add: (c) => c.write("sealFight", [SALT]) },
  "quick-fire": { count: 18, list: "list", add: (c) => c.write("ask", [["Q", "A", "B", "C", "D"], SALT, n(10), g(1)]) },
  "boss-bash": { count: 10, list: "old", add: async (c, i) => { await c.write("wakeBoss", ["Boss", n(20), n(1)]); await c.write("addLoot", [n(i), g(1)]); c.days(1.1); } },
  "pop-card": { count: 26, list: "sent", add: (c) => c.write("makeCard", ["Ada", "Hi", 0, GUEST, g(1)]) },
  "double-up": { count: 26, list: "list", add: (c, i) => c.write("postCause", ["Cause " + i]) },
  "top-ten": { count: 42, list: "fresh", add: (c, i) => c.write("listApp", ["App " + i, "https://a.b", g(10)]) },
  "shout-swap": { count: 26, list: "list", add: (c) => c.write("offer", ["Story", "Reel", g(1), n(3)]) },
  "clap-wall": { count: 24, list: "wall", add: async (c, i) => { await c.write("hang", ["Piece", "Line", "https://a.b"]); if (i < 19) await c.write("takeDown", [n(i)]); } },
  "thread-mill": { count: 14, list: "threads", add: (c) => c.write("saveThread", ["Title", ["One"]]) },
  "before-after": { count: 14, list: "list", add: (c, i) => c.write("begin", ["Read", "pages", n(0), n(9)], i % 2 ? GUEST : MEMBER) },
  "mentor-match": { count: 26, list: "lessons", before: (c) => c.write("teach", ["Bola", "Canva", "@bola", g(1)], GUEST), add: (c) => c.write("book", [GUEST, "Poster", g(1)]) },
  "launch-vows": { count: 26, list: "list", add: (c) => c.write("makeVow", ["Launch", g(1), n(3)]) },
};
