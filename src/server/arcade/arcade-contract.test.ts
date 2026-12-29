// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { decodeErrorResult, encodeDeployData, encodeFunctionData, getAddress, hexToBytes, parseEventLogs, parseSignature, type Abi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { LocalChain } from "@/server/deploy/local-chain";
import { ARCADE_ABI, ITEM, gameKey } from "@/lib/arcade/contract";
import { PERMIT_TYPES, ZERO_PERMIT } from "@/lib/cashout/contract";
import { compileArcade, compileCashoutMock } from "../../../scripts/compile-credits.mjs";

/** GoodBuildArcade (D275) on a real EVM with the real compiled bytecode. Never on a real chain. */
const ADMIN = getAddress("0x00000000000000000000000000000000000000a1");
const alice = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const ALICE = alice.address;
const BOB = getAddress("0x00000000000000000000000000000000000000b2");
const BUILDER = getAddress("0x00000000000000000000000000000000000000c3");
const OTHER = getAddress("0x00000000000000000000000000000000000000c4");
const ZERO = "0x0000000000000000000000000000000000000000" as Address;
const SNAKE = gameKey("snake"), WEAVE = gameKey("lane-racer");
const n = BigInt;
const G = (x: number) => n(x) * n(10) ** n(18);
const DAY = n(86_400);

type C = { abi: Abi; bytecode: Hex };
type Permit = { value: bigint; deadline: bigint; v: number; r: Hex; s: Hex };

describe("GoodBuildArcade contract", () => {
  let chain: LocalChain;
  let arcadeAbi: Abi, tokenAbi: Abi;
  let gd: Address, arcade: Address;

  const deploy = async (c: C, args: unknown[]) => chain.receipts.get(await chain.send({ from: ADMIN, data: encodeDeployData({ abi: c.abi, bytecode: c.bytecode, args }) }))!;
  const tx = async (from: Address, to: Address, abi: Abi, fn: string, args: unknown[] = []) => chain.receipts.get(await chain.send({ from, to, data: encodeFunctionData({ abi, functionName: fn, args }) }))!;
  const call = (from: Address, fn: string, args: unknown[] = []) => tx(from, arcade, arcadeAbi, fn, args);
  const bal = (who: Address) => chain.read<bigint>(gd, tokenAbi, "balanceOf", [who]);
  const why = (r: { status: string; revert?: Hex }) => (r.status === "success" ? "success" : decodeErrorResult({ abi: arcadeAbi, data: r.revert! }).errorName);

  const playArgs = (o: { builder?: Address; game?: Hex; before: number; runs?: number; score?: number; boosted?: number; used?: number[] }) =>
    [o.builder ?? BUILDER, o.game ?? SNAKE, n(o.before), n(o.runs ?? 1), n(o.score ?? 0), n(o.boosted ?? 0), o.used ?? []];
  const play = (from: Address, o: Parameters<typeof playArgs>[0]) => call(from, "play", playArgs(o));
  const buy = (from: Address, item: number, o: { builder?: Address; game?: Hex; quantity?: number; max?: bigint; permit?: Permit } = {}) =>
    call(from, "buy", [o.builder ?? BUILDER, o.game ?? SNAKE, item, n(o.quantity ?? 1), o.max ?? G(100_000), o.permit ?? ZERO_PERMIT]);
  const record = async (who: Address, game: Hex = SNAKE, builder: Address = BUILDER) => (await chain.read<bigint[]>(arcade, arcadeAbi, "recordOf", [who, builder, game])).map(Number);
  const left = async (who: Address, item: number, game: Hex = SNAKE, builder: Address = BUILDER) => Number(await chain.read<bigint>(arcade, arcadeAbi, "left", [who, builder, game, item]));
  const permit = async (o: { value: bigint; nonce?: bigint; deadline?: bigint }): Promise<Permit> => {
    const deadline = o.deadline ?? chain.now + n(600);
    const signature = await alice.signTypedData({
      domain: { name: "GoodDollar", version: "1", chainId: 1, verifyingContract: gd },
      types: PERMIT_TYPES, primaryType: "Permit",
      message: { owner: ALICE, spender: arcade, value: o.value, nonce: o.nonce ?? (await chain.read<bigint>(gd, tokenAbi, "nonces", [ALICE])), deadline },
    });
    const { r, s, yParity } = parseSignature(signature);
    return { value: o.value, deadline, v: 27 + yParity, r, s };
  };

  beforeAll(() => {
    const token = compileCashoutMock("MockPermitToken") as C;
    tokenAbi = token.abi;
    arcadeAbi = (compileArcade() as C).abi;
  }, 60_000);

  beforeEach(async () => {
    chain = await LocalChain.start();
    gd = (await deploy(compileCashoutMock("MockPermitToken") as C, ["GoodDollar", 18])).contractAddress!;
    arcade = (await deploy(compileArcade() as C, [ADMIN, gd])).contractAddress!;
    for (const who of [ALICE, BOB]) {
      await tx(ADMIN, gd, tokenAbi, "mint", [who, G(10_000)]);
      await tx(who, gd, tokenAbi, "approve", [arcade, G(10_000)]);
    }
  }, 60_000);

  it("matches the ABI the app uses, and opens with the four approved prices", async () => {
    const shape = (a: Abi) => a.filter((i) => "name" in i).map((i) => `${i.type} ${(i as { name: string }).name}(${("inputs" in i ? i.inputs ?? [] : []).map((x) => x.type).join()})`);
    for (const item of shape(ARCADE_ABI)) expect(shape(arcadeAbi)).toContain(item);
    const price = async (item: number) => (await chain.read<[bigint, number, number, boolean]>(arcade, arcadeAbi, "items", [item]));
    expect(await price(ITEM.secondChance)).toEqual([G(100), 1, 1, true]);
    expect(await price(ITEM.powerPack)).toEqual([G(150), 1, 1, true]);
    expect(await price(ITEM.newLook)).toEqual([G(300), 1, 2, true]);
    expect(await price(ITEM.weekPass)).toEqual([G(500), 7, 3, true]);
  });

  describe("playing", () => {
    it("records every play, and changes the best only when it is beaten", async () => {
      expect((await play(ALICE, { before: 0, score: 120 })).status).toBe("success");
      const r = await play(ALICE, { before: 1, score: 80 });
      expect(parseEventLogs({ abi: ARCADE_ABI, logs: r.logs as never, eventName: "Played" })[0].args).toEqual({ player: ALICE, builder: BUILDER, game: SNAKE, runs: n(1), score: n(80), boostedScore: n(0), plays: n(2) });
      expect(await record(ALICE)).toEqual([2, 120, 0]);
    });

    it("never counts the same play twice", async () => {
      await play(ALICE, { before: 0, score: 10 });
      expect(why(await play(ALICE, { before: 0, score: 10 }))).toBe("AlreadyCounted");
      expect(why(await play(ALICE, { before: 5, score: 10 }))).toBe("AlreadyCounted");
      expect(await record(ALICE)).toEqual([1, 10, 0]);
    });

    it("a repeated send doesn't take a bought item twice", async () => {
      await buy(ALICE, ITEM.powerPack, { quantity: 2 });
      await play(ALICE, { before: 0, boosted: 50, used: [ITEM.powerPack] });
      await play(ALICE, { before: 0, boosted: 50, used: [ITEM.powerPack] });
      expect(await left(ALICE, ITEM.powerPack)).toBe(1);
    });

    it("carries plays that couldn't be sent, up to 50 at once", async () => {
      expect((await play(ALICE, { before: 0, runs: 50, score: 9 })).status).toBe("success");
      expect(why(await play(ALICE, { before: 50, runs: 51 }))).toBe("BadInput");
      expect(why(await play(ALICE, { before: 50, runs: 0 }))).toBe("BadInput");
      expect(await record(ALICE)).toEqual([50, 9, 0]);
    });

    it("keeps players, games and builders apart, and boosted bests apart from normal ones", async () => {
      await play(ALICE, { before: 0, score: 10, boosted: 90 });
      await play(ALICE, { before: 0, score: 20, game: WEAVE });
      await play(ALICE, { before: 0, score: 30, builder: OTHER });
      await play(BOB, { before: 0, score: 40 });
      expect(await record(ALICE)).toEqual([1, 10, 90]);
      expect(await record(ALICE, WEAVE)).toEqual([1, 20, 0]);
      expect(await record(ALICE, SNAKE, OTHER)).toEqual([1, 30, 0]);
      expect(await record(BOB)).toEqual([1, 40, 0]);
    });

    it("goes on while buying is paused, and bought items still work", async () => {
      await buy(ALICE, ITEM.secondChance);
      await call(ADMIN, "setPaused", [true]);
      expect((await play(ALICE, { before: 0, boosted: 5, used: [ITEM.secondChance] })).status).toBe("success");
      expect(await left(ALICE, ITEM.secondChance)).toBe(0);
    });

    it("refuses items the player doesn't have, and records nothing", async () => {
      expect(why(await play(ALICE, { before: 0, used: [ITEM.powerPack] }))).toBe("NothingLeft");
      await buy(ALICE, ITEM.powerPack);
      expect(why(await play(ALICE, { before: 0, used: [ITEM.powerPack, ITEM.powerPack] }))).toBe("NothingLeft");
      expect(why(await play(ALICE, { before: 0, game: WEAVE, used: [ITEM.powerPack] }))).toBe("NothingLeft");
      expect(why(await play(ALICE, { before: 0, builder: OTHER, used: [ITEM.powerPack] }))).toBe("NothingLeft");
      expect(why(await play(BOB, { before: 0, used: [ITEM.powerPack] }))).toBe("NothingLeft");
      expect(await left(ALICE, ITEM.powerPack)).toBe(1);
      expect(await record(ALICE)).toEqual([0, 0, 0]);
    });

    it("a skin or a pass can't be used up, and an unknown item is refused", async () => {
      await buy(ALICE, ITEM.newLook);
      await buy(ALICE, ITEM.weekPass);
      for (const used of [ITEM.newLook, ITEM.weekPass, 77]) expect(why(await play(ALICE, { before: 0, used: [used] }))).toBe("BadInput");
      expect(await left(ALICE, ITEM.newLook)).toBe(1);
    });
  });

  describe("buying", () => {
    it("moves exactly the price from the player to the builder, and keeps nothing", async () => {
      const r = await buy(ALICE, ITEM.powerPack, { quantity: 3 });
      expect(parseEventLogs({ abi: ARCADE_ABI, logs: r.logs as never, eventName: "Bought" })[0].args).toMatchObject({ player: ALICE, builder: BUILDER, item: ITEM.powerPack, quantity: n(3), paid: G(450) });
      expect([await bal(ALICE), await bal(BUILDER), await bal(arcade)]).toEqual([G(9_550), G(450), n(0)]);
      expect(await left(ALICE, ITEM.powerPack)).toBe(3);
    });

    it("refuses a price above what the player agreed to, and takes nothing", async () => {
      await call(ADMIN, "setItem", [ITEM.powerPack, G(151), true]);
      expect(why(await buy(ALICE, ITEM.powerPack, { max: G(150) }))).toBe("PriceChanged");
      expect(why(await buy(ALICE, ITEM.powerPack, { quantity: 2, max: G(151) }))).toBe("PriceChanged");
      expect(await bal(ALICE)).toBe(G(10_000));
    });

    it("pays with one signature, and the leftover permission is nothing", async () => {
      await tx(ALICE, gd, tokenAbi, "approve", [arcade, n(0)]);
      expect((await buy(ALICE, ITEM.secondChance, { max: G(100), permit: await permit({ value: G(100) }) })).status).toBe("success");
      expect(await bal(BUILDER)).toBe(G(100));
      expect(await chain.read<bigint>(gd, tokenAbi, "allowance", [ALICE, arcade])).toBe(n(0));
    });

    it("someone else can't spend a player's signature, and it can't be used twice", async () => {
      await tx(ALICE, gd, tokenAbi, "approve", [arcade, n(0)]);
      await tx(BOB, gd, tokenAbi, "approve", [arcade, n(0)]);
      const p = await permit({ value: G(100) });
      expect((await buy(BOB, ITEM.secondChance, { permit: p })).status).toBe("reverted");
      expect((await buy(ALICE, ITEM.secondChance, { permit: p })).status).toBe("success");
      expect((await buy(ALICE, ITEM.secondChance, { permit: p })).status).toBe("reverted");
      expect([await bal(ALICE), await bal(BOB)]).toEqual([G(9_900), G(10_000)]);
    });

    it("still works when someone sends the signature to G$ first, and refuses an expired one", async () => {
      await tx(ALICE, gd, tokenAbi, "approve", [arcade, n(0)]);
      const old = await permit({ value: G(100), deadline: chain.now - n(1) });
      expect((await buy(ALICE, ITEM.secondChance, { permit: old })).status).toBe("reverted");
      const p = await permit({ value: G(100) });
      expect((await tx(BOB, gd, tokenAbi, "permit", [ALICE, arcade, p.value, p.deadline, p.v, p.r, p.s])).status).toBe("success");
      expect((await buy(ALICE, ITEM.secondChance, { permit: p })).status).toBe("success");
    });

    it("gives nothing when the G$ can't be paid", async () => {
      await tx(ALICE, gd, tokenAbi, "approve", [arcade, G(99)]);
      expect((await buy(ALICE, ITEM.secondChance)).status).toBe("reverted");
      expect(await left(ALICE, ITEM.secondChance)).toBe(0);
    });

    it("refuses while paused, off sale, unknown, zero, too many, your own shop and no builder", async () => {
      await call(ADMIN, "setItem", [ITEM.newLook, G(300), false]);
      expect(why(await buy(ALICE, ITEM.newLook))).toBe("NotOnSale");
      expect(why(await buy(ALICE, 77))).toBe("NotOnSale");
      expect(why(await buy(ALICE, ITEM.powerPack, { quantity: 0 }))).toBe("BadInput");
      expect(why(await buy(ALICE, ITEM.powerPack, { quantity: 21 }))).toBe("BadInput");
      expect(why(await buy(ALICE, ITEM.powerPack, { builder: ALICE }))).toBe("OwnShop");
      expect(why(await buy(ALICE, ITEM.powerPack, { builder: ZERO }))).toBe("BadInput");
      await call(ADMIN, "setPaused", [true]);
      expect(why(await buy(ALICE, ITEM.powerPack))).toBe("IsPaused");
      expect(await bal(ALICE)).toBe(G(10_000));
    });

    it("sells a skin once per game", async () => {
      expect(why(await buy(ALICE, ITEM.newLook, { quantity: 2 }))).toBe("BadInput");
      expect((await buy(ALICE, ITEM.newLook)).status).toBe("success");
      expect(why(await buy(ALICE, ITEM.newLook))).toBe("AlreadyYours");
      expect((await buy(ALICE, ITEM.newLook, { game: WEAVE })).status).toBe("success");
    });
  });

  describe("week pass", () => {
    const usePack = (before: number) => play(ALICE, { before, boosted: 1, used: [ITEM.powerPack] });
    const ends = () => chain.read<bigint>(arcade, arcadeAbi, "passEnds", [ALICE, BUILDER, SNAKE]);

    it("gives one pack a day, exactly on the day, and stops at seven", async () => {
      const start = chain.now;
      await buy(ALICE, ITEM.weekPass);
      expect(await ends()).toBe(start + n(7) * DAY);
      expect(await left(ALICE, ITEM.powerPack)).toBe(1);
      await usePack(0);
      expect(why(await usePack(1))).toBe("NothingLeft");
      chain.now = start + DAY - n(1);
      expect(await left(ALICE, ITEM.powerPack)).toBe(0);
      chain.now = start + DAY;
      expect(await left(ALICE, ITEM.powerPack)).toBe(1);
      chain.now = start + n(100) * DAY;
      expect(await left(ALICE, ITEM.powerPack)).toBe(6);
    });

    it("uses the pass before bought packs", async () => {
      await buy(ALICE, ITEM.powerPack);
      await buy(ALICE, ITEM.weekPass);
      await usePack(0);
      chain.now += DAY;
      expect(await left(ALICE, ITEM.powerPack)).toBe(2);
    });

    it("renewed early, it adds seven days and loses nothing", async () => {
      const start = chain.now;
      await buy(ALICE, ITEM.weekPass);
      await usePack(0);
      chain.now = start + n(3) * DAY;
      await buy(ALICE, ITEM.weekPass);
      expect(await ends()).toBe(start + n(14) * DAY);
      expect(await left(ALICE, ITEM.powerPack)).toBe(3);
      chain.now = start + n(14) * DAY;
      expect(await left(ALICE, ITEM.powerPack)).toBe(13);
    });

    it("renewed late, it starts today and keeps the packs still owed", async () => {
      const start = chain.now;
      await buy(ALICE, ITEM.weekPass);
      await usePack(0);
      chain.now = start + n(7) * DAY;
      await buy(ALICE, ITEM.weekPass);
      expect(await ends()).toBe(start + n(14) * DAY);
      expect(await left(ALICE, ITEM.powerPack)).toBe(6 + 1);
    });
  });

  describe("the owner", () => {
    it("is the only one who can change the store, and can't change what an item is", async () => {
      for (const [fn, args] of [["setPaused", [true]], ["setItem", [2, n(1), true]], ["addItem", [9, 1, 1, G(100)]], ["transferOwnership", [BOB]]] as const) expect(why(await call(BOB, fn, [...args]))).toBe("OwnableUnauthorizedAccount");
      expect(why(await call(ADMIN, "addItem", [ITEM.powerPack, 2, 1, G(1)]))).toBe("BadInput");
      expect(why(await call(ADMIN, "setItem", [ITEM.powerPack, n(0), true]))).toBe("BadInput");
      expect(why(await call(ADMIN, "setItem", [77, G(1), true]))).toBe("BadInput");
      expect((await call(ADMIN, "addItem", [9, 2, 1, G(200)])).status).toBe("success");
      expect((await buy(ALICE, 9)).status).toBe("success");
    });
  });

  it("costs what the plan says", async () => {
    /** What a wallet pays for: 21,000, the bytes sent, and the work. */
    const gas = async (fn: string, args: unknown[]) => {
      const data = encodeFunctionData({ abi: arcadeAbi, functionName: fn, args });
      const run = await chain.dryRun({ from: ALICE, to: arcade, data });
      expect(run.ok).toBe(true);
      return Number(run.gas) + 21_000 + hexToBytes(data).reduce((sum, b) => sum + (b ? 16 : 4), 0);
    };
    const first = await gas("play", playArgs({ before: 0, score: 1234 }));
    await play(ALICE, { before: 0, score: 1234 });
    const next = await gas("play", playArgs({ before: 1, score: 99 }));
    await tx(ALICE, gd, tokenAbi, "approve", [arcade, n(0)]);
    const firstBuy = await gas("buy", [BUILDER, SNAKE, ITEM.powerPack, n(1), G(150), await permit({ value: G(150) })]);
    console.info("GoodBuildArcade gas", JSON.stringify({ first, next, firstBuy }));
    expect(first).toBeLessThan(60_000);
    expect(next).toBeLessThan(36_000);
    expect(firstBuy).toBeLessThan(150_000);
  });
});
