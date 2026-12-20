/** Each regular voter (one GoodDollar identity, however many wallets) has this many approvals in total (D155). */
export const MAX_APPROVALS_PER_PERSON = 3;
export const JUDGE_APPROVALS = 100;
export const APPROVAL_RULES = `Each verified community voter gets ${MAX_APPROVALS_PER_PERSON} approvals. The designated judge gets ${JUDGE_APPROVALS} approvals in total and can approve directly after signing in, without GoodDollar verification or FlowState support. Voters and the judge may use all their approvals on one project or split them across projects. Each approval counts equally toward rankings and rewards.`;

export interface VoteStatus {
  max: number;
  used: number;
  /** One entry ID per approval unit; an ID can appear more than once. */
  entryIds: string[];
  signedIn: boolean;
  judge?: boolean;
  verified: boolean;
  /** A confirmed on-chain FlowState vote for GoodBuild. */
  voted: boolean;
  /** Celo couldn't be read, so `verified: false` means "unknown", not "not verified". */
  checkFailed?: boolean;
  /** D249: the person's own project, which they can't approve, so the Approve tap never opens the wallet for it. */
  ownEntryId?: string | null;
}
