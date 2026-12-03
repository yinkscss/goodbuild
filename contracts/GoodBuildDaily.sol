// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * GoodBuild Daily on Celo (D197).
 *
 * The one transaction a person sends each day of the 28-day build. From their own wallet they call
 * `complete(day, creationCode, salt)`: if `creationCode` is not empty the contract deploys it with CREATE2 (the day's
 * product contract, prepared by GoodBuild's server), and either way it emits `DayCompleted`. GoodBuild's server reads
 * that event from the chain before it counts the day or pays any reward.
 *
 * It holds no funds and takes no payments (nothing is payable). The admin can only pause new completions, for example
 * if a product's bytecode turns out to be wrong; it cannot move anything or touch deployed products. The CREATE2 salt
 * is bound to the sender, so nobody can take another person's address first. Not audited.
 */
contract GoodBuildDaily {
    event DayCompleted(address indexed account, uint16 indexed day, address deployed);
    event Paused(bool paused);
    event AdminChanged(address admin);

    address public admin;
    bool public paused;

    error NotAdmin();
    error IsPaused();
    error BadDay();
    error DeployFailed();

    constructor(address initialAdmin) {
        require(initialAdmin != address(0), "admin");
        admin = initialAdmin;
        emit AdminChanged(initialAdmin);
    }

    function complete(uint16 day, bytes calldata creationCode, bytes32 salt) external returns (address deployed) {
        if (paused) revert IsPaused();
        if (day == 0 || day > 28) revert BadDay();
        if (creationCode.length > 0) {
            bytes memory code = creationCode;
            bytes32 bound = keccak256(abi.encode(msg.sender, salt));
            assembly {
                deployed := create2(0, add(code, 0x20), mload(code), bound)
            }
            if (deployed == address(0)) revert DeployFailed();
        }
        emit DayCompleted(msg.sender, day, deployed);
    }

    /// Where `complete` from `account` with this code and salt will deploy, so the app can show it before signing.
    function predict(address account, bytes calldata creationCode, bytes32 salt) external view returns (address) {
        bytes32 bound = keccak256(abi.encode(account, salt));
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), bound, keccak256(creationCode))))));
    }

    function setPaused(bool value) external {
        if (msg.sender != admin) revert NotAdmin();
        paused = value;
        emit Paused(value);
    }

    function setAdmin(address next) external {
        if (msg.sender != admin) revert NotAdmin();
        require(next != address(0), "admin");
        admin = next;
        emit AdminChanged(next);
    }
}
