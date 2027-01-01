// @vitest-environment node
// Isolated PGlite schema proof. Not a deployed migration, not a production service.
import { PGlite } from "@electric-sql/pglite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const schema=`
create table wallet_outbox_fixture (
  chain_id integer not null check (chain_id=42220),
  wallet text not null,
  nonce integer not null check(nonce>=0),
  intent text not null primary key,
  source text not null check(source in ('day','bonus','prize')),
  recipient text not null,
  amount numeric(78,0) not null check(amount>0),
  max_fee numeric(78,0) not null check(max_fee>0),
  signed_bytes text not null,
  expected_hash text not null unique,
  status text not null default 'signed' check(status in ('signed','unknown','observed','review','confirmed')),
  unique(chain_id,wallet,nonce)
);
create function fixture_immutable() returns trigger language plpgsql as $$
begin
  if (new.chain_id,new.wallet,new.nonce,new.intent,new.source,new.recipient,new.amount,new.max_fee,new.signed_bytes,new.expected_hash)
     is distinct from (old.chain_id,old.wallet,old.nonce,old.intent,old.source,old.recipient,old.amount,old.max_fee,old.signed_bytes,old.expected_hash)
     or (old.status='confirmed' and new.status<>'confirmed') then
    raise exception 'immutable intent or final state';
  end if;
  return new;
end
$$;
create trigger fixture_guard before update on wallet_outbox_fixture for each row execute function fixture_immutable();
`;
const row=(intent:string,nonce:number,source:string,amount:number)=>[42220,"synthetic-wallet",nonce,intent,source,"synthetic-recipient",amount,5,`fake-signed-${intent}`,`fake-hash-${intent}`];
const insert="insert into wallet_outbox_fixture(chain_id,wallet,nonce,intent,source,recipient,amount,max_fee,signed_bytes,expected_hash) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)";
describe("durable wallet outbox SQL proof",()=>{
  it("shares nonce uniqueness and pending reservations across sources, retaining ambiguous bytes and intent after restart",async()=>{
    const dir=await mkdtemp(join(tmpdir(),"gb-outbox-fixture-"));
    let db=new PGlite(dir);
    try{
      await db.exec(schema);
      await db.query(insert,row("daily:1",2,"day",100));
      await db.query(insert,row("hackathon:1",3,"prize",1000));
      await expect(db.query(insert,row("bonus:1",3,"bonus",100))).rejects.toThrow();
      await expect(db.query(insert,row("hackathon:1",4,"prize",1000))).rejects.toThrow();
      await db.query("update wallet_outbox_fixture set status='unknown' where intent='hackathon:1'");
      await db.close();
      db=new PGlite(dir);
      const {rows:pending}=await db.query<{gd:string;celo:string;nonce:number}>("select sum(amount)::text gd,sum(max_fee)::text celo,max(nonce) nonce from wallet_outbox_fixture where status<>'confirmed'");
      expect(pending[0]).toEqual({gd:"1100",celo:"10",nonce:3});
      const {rows:stored}=await db.query<{expected_hash:string;signed_bytes:string;status:string;nonce:number}>("select expected_hash,signed_bytes,status,nonce from wallet_outbox_fixture where intent='hackathon:1'");
      expect(stored[0]).toEqual({expected_hash:"fake-hash-hackathon:1",signed_bytes:"fake-signed-hackathon:1",status:"unknown",nonce:3});
      await expect(db.query("update wallet_outbox_fixture set nonce=4 where intent='hackathon:1'")).rejects.toThrow("immutable");
      await expect(db.query("update wallet_outbox_fixture set amount=900 where intent='hackathon:1'")).rejects.toThrow("immutable");
      await db.query("update wallet_outbox_fixture set status='confirmed' where intent='hackathon:1'");
      await expect(db.query("update wallet_outbox_fixture set status='signed' where intent='hackathon:1'")).rejects.toThrow("immutable");
    }finally{await db.close();await rm(dir,{recursive:true,force:true})}
  },20000);
});
