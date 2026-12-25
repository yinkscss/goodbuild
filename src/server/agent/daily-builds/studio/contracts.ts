import { templateById, templateFiles } from "../../contract-templates";
import { assets, sol } from "../app-contracts";

/** GoodBuildContext.sol as the contract templates ship it, so every tap counts as the person's own (D255). */
export const CONTEXT_FILE = Object.fromEntries(
  Object.entries(templateFiles(templateById("nft")!)).filter(([path]) => path.endsWith("/GoodBuildContext.sol")),
);

/**
 * The base every quest app's contract shares (D265). It holds G$ itself and counts what it owes in `held`, so G$ sent
 * to it by mistake never changes anyone's share. Built to be used three ways with the same code:
 * a full contract (publisher_ given), a shared master (publisher_ = 0) and a tiny pointer to that master (setUp, D252).
 * So nothing here may be given a starting value where it is declared: starting values go in _begin().
 */
const base = assets + `
import {GoodBuildContext} from "./goodbuild/GoodBuildContext.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

error AlreadySetUp();
error NotForThisWallet();
error CheckTheDetails();
error NotOpenRightNow();
error AlreadyDone();
error NothingToCollect();

abstract contract StudioApp is ReentrancyGuard, GoodBuildContext {
    using SafeERC20 for IERC20;

    IERC20 public immutable gd;
    /// The person this app belongs to: their own wallet, passed in, because GoodBuild's daily contract deploys it.
    address public publisher;
    /// G$ this app holds for people. Never more than its balance.
    uint256 public held;

    event MoneyIn(address indexed from, uint256 amount);
    event MoneyOut(address indexed to, uint256 amount);

    constructor(IERC20 gd_, address publisher_) {
        gd = gd_;
        if (publisher_ != address(0)) _start(publisher_);
    }

    /// Runs only while a pointer to the master is being created: a contract has no code until its creation ends.
    function setUp(address publisher_) external {
        if (address(this).code.length != 0 || publisher_ == address(0)) revert AlreadySetUp();
        _start(publisher_);
    }

    function _start(address publisher_) private {
        publisher = publisher_;
        _begin();
    }

    function _begin() internal virtual {}

    modifier onlyPublisher() {
        if (_msgSender() != publisher) revert NotForThisWallet();
        _;
    }

    function _take(uint256 amount) internal {
        if (amount == 0) revert CheckTheDetails();
        held += amount;
        emit MoneyIn(_msgSender(), amount);
        gd.safeTransferFrom(_msgSender(), address(this), amount);
    }

    function _give(address to, uint256 amount) internal {
        if (amount == 0) return;
        held -= amount;
        emit MoneyOut(to, amount);
        gd.safeTransfer(to, amount);
    }

    function _words(string calldata text) internal pure {
        if (bytes(text).length == 0 || bytes(text).length > 96) revert CheckTheDetails();
    }

    /// Longer writing: a page, a pitch, a message.
    function _long(string calldata text) internal pure {
        if (bytes(text).length == 0 || bytes(text).length > 280) revert CheckTheDetails();
    }

    /// Which records a page holds, newest first: the place after its newest one, and how many it has.
    function _page(uint256 count, uint256 back, uint256 size) internal pure returns (uint256 top, uint256 shown) {
        top = back > count / size ? 0 : count - back * size;
        shown = _min(top, size);
    }

    function _pages(uint256 count, uint256 size) internal pure returns (uint256) { return count == 0 ? 1 : (count + size - 1) / size; }

    function _min(uint256 a, uint256 b) internal pure returns (uint256) {
        return a < b ? a : b;
    }
}
`;

/** An app contract: the licence line, the shared base, then the app's own contract. */
export const studio = (name: string, body: string, extraImports = "") => `${sol}${extraImports}${base}
contract ${name} is StudioApp {
    constructor(IERC20 gd_, address publisher_) StudioApp(gd_, publisher_) {}
${body}}
`;

/** The same for an NFT app. The name and symbol are constants, since a pointer has no constructor to store them. */
export const studioNft = (name: string, title: string, symbol: string, body: string) => `${sol}import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Context} from "@openzeppelin/contracts/utils/Context.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
${base}
contract ${name} is ERC721, StudioApp {
    using Strings for uint256;

    uint256 public minted;

    constructor(IERC20 gd_, address publisher_) ERC721("", "") StudioApp(gd_, publisher_) {}

    function name() public pure override returns (string memory) { return ${JSON.stringify(title)}; }
    function symbol() public pure override returns (string memory) { return ${JSON.stringify(symbol)}; }

    function _msgSender() internal view override(Context, GoodBuildContext) returns (address) { return GoodBuildContext._msgSender(); }
    function _msgData() internal view override(Context, GoodBuildContext) returns (bytes calldata) { return GoodBuildContext._msgData(); }
    function _contextSuffixLength() internal view override(Context, GoodBuildContext) returns (uint256) { return GoodBuildContext._contextSuffixLength(); }

    /// The whole NFT is on Celo: its picture and details come from this contract, not from a website.
    function _art(string memory title, string memory line, string memory colour, uint256 id) private pure returns (string memory) {
        string memory image = Base64.encode(abi.encodePacked(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 420"><rect width="320" height="420" rx="24" fill="', colour,
            '"/><circle cx="160" cy="165" r="', (50 + id * 17 % 45).toString(), '" fill="#fff" opacity=".22"/><circle cx="', (90 + id * 53 % 140).toString(),
            '" cy="150" r="34" fill="#fff" opacity=".5"/><g fill="#fff" font-family="sans-serif" text-anchor="middle"><text x="160" y="318" font-size="26" font-weight="700">', title,
            '</text><text x="160" y="350" font-size="17">', line, "</text></g></svg>"));
        return string.concat("data:application/json;base64,", Base64.encode(abi.encodePacked(
            '{"name":"', title, " #", id.toString(), '","description":"', line, '","image":"data:image/svg+xml;base64,', image, '"}')));
    }
${body}}
`;
