export const gd = "${GOODDOLLAR}";
export const publisher = "${DEPLOYER}";

export const sol = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
`;

export const assets = `import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
`;

export const entries = `    struct Entry {
        uint256 id;
        string title;
        address person;
        uint256 amount;
        uint8 state;
    }
`;

// Each publisher gets an isolated standard goal. The adapter owns it and can only
// pay out according to its own rules. Public deposits straight into the child
// never count toward an adapter's tips, shares or progress.
export const pool = assets + `
import {GoodSavings} from "./goodbuild/GoodSavings.sol";
import {GoodBuildContext} from "./goodbuild/GoodBuildContext.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ShortString, ShortStrings} from "@openzeppelin/contracts/utils/ShortStrings.sol";

contract CampusPot is GoodSavings {
    constructor(IERC20 gd_) GoodSavings(gd_) {}
}

error InvalidContribution();
error InvalidPublisher();
error AlreadySetUp();

abstract contract PooledCampusApp is ReentrancyGuard, GoodBuildContext {
    using SafeERC20 for IERC20;
    IERC20 public immutable gd;
    CampusPot public pot;
    address public publisher;
    // A shared master copy (D252): deployed once with publisher_ = 0. Each person's app is then a tiny pointer to it
    // (EIP-1167), set up by setUp() while the pointer is being created, with its own fresh pointer to potTemplate.
    CampusPot public immutable potTemplate;
    ShortString private immutable goal;

    // The person's own wallet, passed in: the app is deployed by GoodBuild's daily contract (CREATE2), so
    // msg.sender here would be that contract, and nobody could ever use the publisher's functions.
    constructor(IERC20 gd_, string memory goal_, address publisher_) {
        gd = gd_;
        goal = ShortStrings.toShortString(goal_);
        if (publisher_ == address(0)) {
            potTemplate = new CampusPot(gd_);
        } else {
            _start(publisher_, new CampusPot(gd_));
        }
    }

    /// Runs only while a pointer to the master is being created: a contract has no code until its creation ends, so
    /// this can never run on the master itself, on a standalone app, on a pointer that is already live, or twice.
    /// pot_ must be a new, empty pointer to potTemplate (the pointer's creation code makes it just before).
    function setUp(address publisher_, CampusPot pot_) external {
        if (address(this).code.length != 0 || address(potTemplate) == address(0)) revert AlreadySetUp();
        bytes32 copy = keccak256(abi.encodePacked(hex"363d3d373d3d3d363d73", address(potTemplate), hex"5af43d82803e903d91602b57fd5bf3"));
        if (address(pot_).codehash != copy || pot_.goalCount() != 0) revert InvalidContribution();
        _start(publisher_, pot_);
    }

    function _start(address publisher_, CampusPot pot_) private {
        if (publisher_ == address(0)) revert InvalidPublisher();
        publisher = publisher_;
        pot = pot_;
        pot_.createGoal(ShortStrings.toString(goal), 0, 0);
        _begin();
    }

    /// A product's own starting values, for a standalone app and a pointer alike.
    function _begin() internal virtual {}

    function _collect(address from, uint256 amount) internal {
        if (amount == 0) revert InvalidContribution();
        gd.safeTransferFrom(from, address(this), amount);
        gd.forceApprove(address(pot), amount);
        pot.deposit(1, amount);
    }

    function _pay(address recipient, uint256 amount) internal {
        pot.withdraw(1, amount);
        gd.safeTransfer(recipient, amount);
    }
}
`;

export const nft = assets + `
import {GoodNFT} from "./goodbuild/GoodNFT.sol";

error CredentialIsNonTransferable();

abstract contract CampusCredential is GoodNFT {
    mapping(address => uint256) public credentialOf;

    // owner_ is the person's own wallet, never msg.sender: the daily contract deploys this with CREATE2.
    constructor(string memory name_, string memory symbol_, IERC20 token_, uint256 price_, uint256 cap_, address owner_)
        GoodNFT(name_, symbol_, token_, price_, cap_, 1, "", owner_) {}

    function _update(address to, uint256 id, address auth) internal virtual override returns (address) {
        if (!(_ownerOf(id) == address(0) && to != address(0))) revert CredentialIsNonTransferable();
        address from = super._update(to, id, auth);
        credentialOf[to] = id;
        return from;
    }
}
`;

export const amountField = '{ key: "amount", label: "Amount (G$)", kind: "amount", example: "100" }';
export const idField = '{ key: "id", label: "Record number", kind: "integer", example: "1" }';
export const titleField = '{ key: "title", label: "Title", kind: "text" }';
export const personField = '{ key: "person", label: "Recipient wallet", kind: "address", example: "0x…" }';
