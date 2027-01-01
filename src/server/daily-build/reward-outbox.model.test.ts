// @vitest-environment node
import {describe,expect,it} from "vitest";
import {OutboxModel,type Funding,type Intent} from "./reward-outbox.model";
const f:Funding={gd:BigInt(1500),celo:BigInt(50),dailyGd:BigInt(400),dailyCelo:BigInt(10),recentGd:BigInt(30),recentCelo:BigInt(1),chainPendingNonce:12};
const prize=(rank:number,amount=BigInt(100)):Intent=>({id:`prize:${rank}`,source:"prize",rank,recipient:`fixture:${rank}`,amount,fee:BigInt(2)});
const daily=(id:string,amount=BigInt(100)):Intent=>({id,source:"daily",recipient:"fixture:daily",amount,fee:BigInt(2)});
const receipt={canonical:true,exactTransfer:true,confirmations:30};
describe("wallet-wide safety model (no live send implementation)",()=>{
  it("serializes daily/prize/bonus allocations across one nonce sequence, dedupes identical intent",async()=>{
    const o=new OutboxModel();o.authorizeOwner(true);
    const [a,b,c,replay]=await Promise.all([o.prepare(daily("day"),f),o.prepare(prize(1),f),o.prepare(daily("bonus"),f),o.prepare(prize(1),f)]);
    expect([a.nonce,b.nonce,c.nonce]).toEqual([12,13,14]);
    expect(replay).toEqual(b);expect(o.list()).toHaveLength(3);
    await expect(o.prepare({...prize(1),amount:BigInt(101)},f)).rejects.toThrow("Immutable");
  });
  it("rejects a prize before owner confirmation, preserves daily and recent confirmation reserves",async()=>{
    const o=new OutboxModel();
    await expect(o.prepare(prize(1),f)).rejects.toThrow("Owner review");
    o.authorizeOwner(true);
    await expect(o.prepare(prize(1,BigInt(1071)),f)).rejects.toThrow("Insufficient");
    await expect(o.prepare({...prize(1),fee:BigInt(40)},f)).rejects.toThrow("Insufficient");
    await expect(o.prepare(prize(1),null)).rejects.toThrow("Unavailable");
    await o.prepare(prize(1,BigInt(1000)),f);
    await expect(o.prepare(daily("day",BigInt(500)),f)).rejects.toThrow("Insufficient");
    expect(o.list()).toHaveLength(1);
  });
  it("holds rank 3 and batch 2 until explicit review and exact confirmation of first-batch eligible awards",async()=>{
    const o=new OutboxModel();o.authorizeOwner(true);
    await expect(o.prepare(prize(3),f)).rejects.toThrow("Rank 3 hold");
    await expect(o.prepare(prize(6),f)).rejects.toThrow("First batch");
    for(const rank of [1,2,4,5]){const a=await o.prepare(prize(rank),f);await o.confirm(a.id,a.fakeHash,receipt);}
    expect((await o.prepare(prize(6),f)).rank).toBe(6);
    o.releaseRank3(true);await expect(o.prepare(prize(3),f)).resolves.toMatchObject({rank:3});
  });
  it("retains ambiguous transaction reservation and same nonce/hash when retried; rejects invalid or insufficient proof",async()=>{
    const o=new OutboxModel();o.authorizeOwner(true);const a=await o.prepare(prize(1),f);
    await o.noteUnknown(a.id,a.fakeHash);const again=await o.prepare(prize(1),f);
    expect(again).toMatchObject({nonce:a.nonce,fakeHash:a.fakeHash,state:"broadcast_unknown"});
    await expect(o.confirm(a.id,"wrong",receipt)).rejects.toThrow("Unexpected hash");
    for(const invalid of [{...receipt,canonical:false},{...receipt,exactTransfer:false},{...receipt,confirmations:29}])
      await expect(o.confirm(a.id,a.fakeHash,invalid)).rejects.toThrow("Receipt not verified");
    await o.observe(a.id,a.fakeHash);await o.confirm(a.id,a.fakeHash,receipt);
    expect((await o.noteUnknown(a.id,a.fakeHash)).state).toBe("confirmed");expect(o.list()).toHaveLength(1);
  });
});
