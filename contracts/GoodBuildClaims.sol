// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * GoodBuild Claims on Celo (D192).
 *
 * A check-in for free credits. A person signs `claim(kind)` from their own wallet and the contract emits `Claimed`.
 * It holds no funds, takes no payments, has no owner and no upgrade path, and stores nothing. It does not decide who
 * gets credits: GoodBuild's server still checks GoodDollar verification and the daily limits before it adds them.
 * Its only purpose is to make each free-credit claim a transaction the person sent to this contract, so it shows up
 * as their own on-chain activity with GoodBuild. Not audited.
 */
contract GoodBuildClaims {
    /// `kind` is keccak256 of a short label such as "refill" or "welcome".
    event Claimed(address indexed account, bytes32 indexed kind, uint64 day);

    function claim(bytes32 kind) external {
        emit Claimed(msg.sender, kind, uint64(block.timestamp / 1 days));
    }
}
