// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC2771Context} from "@openzeppelin/contracts/metatx/ERC2771Context.sol";
import {Context} from "@openzeppelin/contracts/utils/Context.sol";

/// Test stand-in for a GoodBuild app that trusts GoodBuildTap (D256). Records who it saw and what was paid.
contract TapTestApp is ERC2771Context {
    address public lastSender;
    uint256 public lastValue;
    mapping(address => uint256) public taps;

    error Nope(uint256 code);

    constructor(address tapRouter) ERC2771Context(tapRouter) {}

    function poke() external payable {
        lastSender = _msgSender();
        lastValue = msg.value;
        taps[_msgSender()] += 1;
    }

    function fail() external pure {
        revert Nope(7);
    }
}

/// An app built before the router (plain msg.sender): the router must refuse it.
contract TapLegacyApp is Context {
    address public lastSender;

    function poke() external {
        lastSender = _msgSender();
    }
}
