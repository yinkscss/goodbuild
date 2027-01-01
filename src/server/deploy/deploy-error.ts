export type DeployErrorCode =
  | "mainnet_disabled"
  | "unsupported_chain"
  | "manifest_missing"
  | "manifest_invalid"
  | "compile_failed"
  | "exploit_tests_failed"
  | "tests_failed"
  // D270: a known way to lose or trap people's money, whatever the tests say
  | "money_at_risk"
  // GB-02: money-holding code outside the known vault/DAO shapes, and a mainnet record with no passed gate
  | "needs_owner_review"
  // D284: the second reader reported a way to lose money and it is still open. The owner can go on after reading it.
  | "open_findings"
  | "not_reviewed"
  | "gooddollar_missing"
  | "source_changed"
  | "tx_not_found"
  | "tx_failed"
  | "not_contract_creation"
  | "wrong_sender"
  | "bytecode_mismatch"
  | "wrong_contract"
  // Upgradeable contracts (D33)
  | "upgradeable_testnet_only"
  | "upgradeable_not_ready"
  | "upgrade_refused"
  | "wrong_upgrade"
  | "chain_read_failed";

export class DeployError extends Error {
  constructor(
    readonly code: DeployErrorCode,
    message: string,
    readonly details: string[] = [],
  ) {
    super(message);
    this.name = "DeployError";
  }
}
