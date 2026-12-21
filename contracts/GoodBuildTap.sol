// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * GoodBuild Tap on Celo (D255).
 *
 * Every tap inside a GoodBuild app goes through this contract, so it is a transaction the person sent to a registered
 * GoodBuild address and counts as GoodBuild activity. The person's own wallet calls `tap(app, data)`. This contract
 * calls the app with `data` and the person's address added at the end (the ERC-2771 pattern). An app that trusts this
 * contract (OpenZeppelin `ERC2771Context` with this address as its trusted forwarder) reads the person as
 * `_msgSender()`. Calling the app directly still works, because the app reads the added address only when the caller
 * is this contract.
 *
 * Rules:
 * - The person sends the transaction themselves. There is no signed-message relay, so `tx.origin` is always the person.
 * - It forwards only to an app that says it trusts this contract (`isTrustedForwarder(this)`), never to itself, so it
 *   can't be used to call a token or any contract that didn't opt in.
 * - It holds nothing and is never approved to spend anything: CELO sent with a tap goes straight on to the app.
 * - No owner, no pause, no upgrade. Apps keep its address in their code, so it is deployed once and never replaced.
 *
 * `Tapped` is the one record GoodBuild's quest checks read (verified users per app, one builder using another's app).
 * Not audited.
 */
contract GoodBuildTap {
    /// No day field: GoodDollar days start at noon UTC, so the server works the day out from the block's time.
    event Tapped(address indexed account, address indexed app, bytes4 indexed selector);

    error NotAnApp(address app);

    function tap(address app, bytes calldata data) external payable returns (bytes memory result) {
        if (app == address(this) || !trusts(app)) revert NotAnApp(app);
        bool ok;
        (ok, result) = app.call{value: msg.value}(abi.encodePacked(data, msg.sender));
        if (!ok) {
            assembly {
                revert(add(result, 32), mload(result))
            }
        }
        emit Tapped(msg.sender, app, data.length >= 4 ? bytes4(data[:4]) : bytes4(0));
    }

    /** True when `app` has code and names this contract as its trusted forwarder. */
    function trusts(address app) public view returns (bool) {
        if (app.code.length == 0) return false;
        (bool ok, bytes memory r) = app.staticcall{gas: 30_000}(abi.encodeWithSignature("isTrustedForwarder(address)", address(this)));
        return ok && r.length >= 32 && abi.decode(r, (bool));
    }
}
