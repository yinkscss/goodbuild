// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";

/**
 * The fixed address of GoodBuild Tap on Celo (D256). Apps keep this address in their code; the tap logic behind it
 * (GoodBuildTap) can be replaced by the owner's admin wallet, which owns the ProxyAdmin this creates. Chosen by the
 * owner, 21 Dec 2026 ("Full upgrade"): whoever holds that admin key can change what every GoodBuild app accepts as
 * the person, so the key must stay with the owner and never be on the server. OpenZeppelin 5.1.0, not audited.
 */
contract GoodBuildTapProxy is TransparentUpgradeableProxy {
    constructor(address logic, address admin) TransparentUpgradeableProxy(logic, admin, "") {}
}
