// TEST-ONLY safety prototype. No production imports or callers, no private keys, chain sender,
// database migration or execution service. Production implementation must use locked durable rows.
export type Funding = { gd: bigint; celo: bigint; dailyGd: bigint; dailyCelo: bigint; recentGd: bigint; recentCelo: bigint; chainPendingNonce: number };
export type Intent = { id: string; source: "daily" | "prize"; recipient: string; amount: bigint; fee: bigint; rank?: number };
export type State = "prepared" | "broadcast_unknown" | "observed" | "confirmed" | "review";
export type Row = Intent & { nonce: number; fakeHash: string; state: State };
export class OutboxModel {
  // Map models the transactionally committed store, not a deployable lock.
  private rows = new Map<string, Row>();
  private authorized = false;
  private rank3Released = false;
  private last = Promise.resolve<void>(undefined);
  // Serialize callers as a test analogue of the database advisory lock.
  private async locked<T>(f:()=>T|Promise<T>):Promise<T>{
    let done!:()=>void;
    const previous=this.last;
    this.last=new Promise<void>(r=>{done=r});
    await previous;
    try{return await f()}finally{done()}
  }
  authorizeOwner(confirmation:boolean){this.authorized=confirmation;}
  releaseRank3(explicitReview:boolean){this.rank3Released=explicitReview;}
  async prepare(input:Intent, funding:Funding|null){
    return this.locked(()=>{
      const old=this.rows.get(input.id);
      if(old){
        if(old.source!==input.source||old.recipient!==input.recipient||old.amount!==input.amount||old.fee!==input.fee||old.rank!==input.rank) throw Error("Immutable business intent");
        return {...old};
      }
      if(!funding||!Number.isInteger(funding.chainPendingNonce)||funding.chainPendingNonce<0||input.amount<=BigInt(0)||input.fee<=BigInt(0)) throw Error("Unavailable funding");
      if(input.source==="prize"){
        if(!this.authorized||!Number.isInteger(input.rank)||input.rank!<1||input.rank!>10)throw Error("Owner review required");
        if(input.rank===3&&!this.rank3Released)throw Error("Rank 3 hold");
        if(input.rank!>=6){
          for(const rank of [1,2,4,5,...(this.rank3Released?[3]:[])]){
            if(![...this.rows.values()].some(r=>r.source==="prize"&&r.rank===rank&&r.state==="confirmed")) throw Error("First batch not reconciled");
          }
        }
        if([...this.rows.values()].some(r=>r.source==="prize"&&r.rank===input.rank)) throw Error("Rank already has a business intent");
      }
      const pending=[...this.rows.values()].filter(r=>r.state!=="confirmed");
      const reservedGd=pending.reduce((n,r)=>n+r.amount,BigInt(0));
      const reservedCelo=pending.reduce((n,r)=>n+r.fee,BigInt(0));
      const dailyGd=input.source==="prize"?funding.dailyGd:BigInt(0);
      const dailyCelo=input.source==="prize"?funding.dailyCelo:BigInt(0);
      if(funding.gd<reservedGd+funding.recentGd+dailyGd+input.amount||funding.celo<reservedCelo+funding.recentCelo+dailyCelo+input.fee)throw Error("Insufficient uncommitted reserve");
      const nonce=Math.max(funding.chainPendingNonce,...[...this.rows.values()].map(r=>r.nonce+1));
      // Fake hash stands for already-signed bytes/hash durably persisted in the same transaction.
      const row:Row={...input,nonce,fakeHash:`fixture:${nonce}:${input.id}`,state:"prepared"};
      this.rows.set(row.id,row);
      return {...row};
    });
  }
  async noteUnknown(id:string,hash:string){return this.locked(()=>this.update(id,hash,"broadcast_unknown"))}
  async observe(id:string,hash:string){return this.locked(()=>this.update(id,hash,"observed"))}
  async confirm(id:string,hash:string,proof:{canonical:boolean;exactTransfer:boolean;confirmations:number}){
    return this.locked(()=>{
      if(!proof.canonical||!proof.exactTransfer||proof.confirmations<30)throw Error("Receipt not verified");
      return this.update(id,hash,"confirmed");
    });
  }
  private update(id:string,hash:string,state:State){
    const r=this.rows.get(id);if(!r)throw Error("Unknown intent");
    if(r.fakeHash!==hash)throw Error("Unexpected hash, hold for review");
    if(r.state==="confirmed")return {...r};
    this.rows.set(id,{...r,state});return {...r,state};
  }
  list(){return [...this.rows.values()].map(r=>({...r}))}
}
