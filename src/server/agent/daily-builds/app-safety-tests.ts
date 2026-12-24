import { sol } from "./app-contracts";

const harness = `
import {Test, Actor} from "@goodbuild/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface PaymentObserver { function onFixturePayment() external; }

contract CallbackDollar is ERC20 {
    PaymentObserver private observer;
    uint256 public callbacks;

    constructor() ERC20("Test Dollar", "TEST") {}
    function mint(address to, uint256 amount) external { _mint(to, amount); }
    function observe(PaymentObserver next) external { observer = next; }

    function _update(address from, address to, uint256 amount) internal override {
        super._update(from, to, amount);
        PaymentObserver next = observer;
        if (address(next) != address(0)) {
            delete observer;
            ++callbacks;
            next.onFixturePayment();
        }
    }
}
`;

export interface CustodyCase {
  setup?: string;
  access: string;
  /** One G$ payment. Empty when the app never moves G$: then `state` is an ordinary tap, checked to move none. */
  action: string;
  nested: string;
  state: string;
  extra?: string;
  /**
   * The person's role, when the app has one: the constructor takes their wallet (here the test contract) because
   * GoodBuild's daily contract deploys the app, so msg.sender in the constructor is never the person. These lines check
   * the wallet passed in holds the role and can use it.
   */
  owner?: string;
}

const custodyChecks: Record<string, CustodyCase> = {
  AfterClassTips: {
    owner: `assertEq(app.publisher(), address(this), "the wallet passed in is the publisher");
        app.leaveTip(10 ether, "Thanks");
        uint256 before = gd.balanceOf(address(this));
        app.collectTips();
        assertEq(gd.balanceOf(address(this)), before + 10 ether, "the publisher collected the tips");`,
    access: `app.leaveTip(10 ether, "Thanks");
        expectRevert(guest, address(app), abi.encodeCall(app.collectTips, ()), "only the publisher collects");
        assertEq(app.available(), 10 ether, "tip remains collectible");`,
    action: 'app.leaveTip(10 ether, "Thanks");',
    nested: 'app.leaveTip(10 ether, "Second note")',
    state: 'assertEq(app.tipped(), 10 ether, "recorded exactly one tip");',
  },
  StudioTicket: {
    owner: `assertEq(app.owner(), address(this), "the wallet passed in owns the tickets");
        app.mint();
        app.checkIn(1, address(this));
        assertEq(app.admissions(), 1, "the owner checked a holder in");`,
    access: `app.mint();
        expectRevert(guest, address(app), abi.encodeCall(app.checkIn, (1, address(this))), "only the door crew can check in");
        expectRevert(guest, address(app), abi.encodeWithSignature("withdraw(address)", address(guest)), "only the publisher collects sales");`,
    action: "app.mint();",
    nested: "app.mint()",
    state: 'assertEq(app.totalMinted(), 1, "minted exactly one ticket");',
  },
  HostelAjo: {
    owner: `assertEq(app.publisher(), address(this), "the wallet passed in is the publisher");`,
    setup: `app.join();
        guest.exec(address(app), abi.encodeCall(app.join, ()));
        another.exec(address(app), abi.encodeCall(app.join, ()));`,
    access: `app.putIn();
        expectRevert(guest, address(app.pot()), abi.encodeWithSignature("withdraw(uint256,uint256)", 1, 200 ether), "a member cannot take custody directly");
        assertEq(app.potAmount(), 200 ether, "the share remains in the pot");`,
    action: "app.putIn();",
    nested: "app.putIn()",
    state: 'assertEq(app.potAmount(), 200 ether, "same member credited once");',
  },
  LabLightFund: {
    owner: `assertEq(app.publisher(), address(this), "the wallet passed in is the publisher");`,
    access: `app.pledge(500 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.collectFund, ()), "only the publisher can collect a successful campaign");
        expectRevert(guest, address(app.pot()), abi.encodeWithSignature("withdraw(uint256,uint256)", 1, 500 ether), "the pledge stays in custody");`,
    action: "app.pledge(500 ether);",
    nested: "app.pledge(500 ether)",
    state: 'assertEq(app.raised(), 500 ether, "credited one pledge");',
    extra: `function testExploitDonationInflation() public {
        gd.transfer(address(app.pot()), 1000 ether);
        app.pledge(1 ether);
        assertEq(app.pledged(address(this)), 1 ether, "donation does not change a pledge");
        assertEq(app.raised(), 1 ether, "untracked donation does not count toward goal");
    }`,
  },
  DepartmentBounties: {
    owner: `assertEq(app.publisher(), address(this), "the wallet passed in is the publisher");`,
    access: `app.postTask("Flyer", 250 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.cancelTask, (1)), "stranger cannot cancel a task");
        expectRevert(guest, address(app), abi.encodeCall(app.approveWork, (1, address(guest))), "stranger cannot pay themselves");
        assertEq(app.openJobs(), 1, "the task remains open");`,
    action: 'app.postTask("Flyer", 250 ether);',
    nested: 'app.postTask("Second", 250 ether)',
    state: 'assertEq(app.openJobs(), 1, "funded exactly one task");',
  },
  HostelShelf: {
    setup: 'guest.exec(address(app), abi.encodeCall(app.listItem, ("Lab coat", 100 ether)));',
    access: `expectRevert(another, address(app), abi.encodeCall(app.delist, (1)), "only the seller removes a listing");
        assertEq(app.available(), 1, "listing stays on shelf");`,
    action: "app.buy(1, 100 ether);",
    nested: "app.buy(1, 100 ether)",
    state: `assertEq(app.sold(), 1, "one sale settled");
        assertEq(gd.balanceOf(address(guest)), 10100 ether, "seller received one payment");`,
  },
  DeliveryEscrow: {
    setup: "app.createDeal(address(guest), address(0), 100 ether, uint64(block.timestamp + 7 days));",
    access: `expectRevert(another, address(app), abi.encodeWithSignature("release(uint256)", 1), "stranger cannot release");
        expectRevert(another, address(app), abi.encodeWithSignature("refund(uint256)", 1), "stranger cannot refund");
        assertEq(gd.balanceOf(address(app)), 100 ether, "deal stays funded");`,
    action: "app.release(1);",
    nested: "app.release(1)",
    state: 'assertEq(gd.balanceOf(address(guest)), 10100 ether, "recipient paid once");',
  },
  ClubTreasury: {
    owner: `assertEq(ERC20(address(app.token())).balanceOf(address(this)), 100 ether, "the wallet passed in holds the founding votes");`,
    access: `app.fundTreasury(600 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.pay, (address(guest), 600 ether)), "treasury requires a successful vote");
        assertEq(gd.balanceOf(address(app)), 600 ether, "unapproved funds stayed in the treasury");`,
    action: "app.fundTreasury(600 ether);",
    nested: "app.fundTreasury(600 ether)",
    state: 'assertEq(gd.balanceOf(address(app)), 600 ether, "received exactly one transfer");',
  },
  WorkshopPass: {
    owner: `assertEq(app.owner(), address(this), "the wallet passed in owns the pass");
        guest.exec(address(gd), abi.encodeWithSignature("approve(address,uint256)", address(app), 900 ether));
        guest.exec(address(app), abi.encodeWithSignature("mint()"));
        uint256 before = gd.balanceOf(address(this));
        guest.exec(address(app), abi.encodeCall(app.renew, ()));
        assertEq(gd.balanceOf(address(this)), before + 450 ether, "a renewal pays the owner's wallet");`,
    setup: "app.mint();",
    access: `expectRevert(guest, address(app), abi.encodeWithSignature("withdraw(address)", address(guest)), "only the publisher collects mint sales");
        expectRevert(guest, address(app), abi.encodeCall(app.renew, ()), "membership must be minted first");`,
    action: "app.renew();",
    nested: "app.renew()",
    state: 'assertEq(app.expires(address(this)), block.timestamp + 60 days, "extended by just one month");',
  },
  CampusLockStake: {
    owner: `assertEq(app.publisher(), address(this), "the wallet passed in is the publisher");
        assertGt(app.pool().finishAt(), block.timestamp, "the publisher started the rewards");`,
    setup: "app.startRewards(1000 ether);",
    access: `expectRevert(guest, address(app), abi.encodeCall(app.startRewards, (100 ether)), "only the publisher funds rewards");
        app.lockStake(100 ether);
        expectRevert(guest, address(app.positions(address(this))), abi.encodeWithSignature("unlock()"), "only the app controls the position");`,
    action: "app.lockStake(100 ether);",
    nested: "app.lockStake(100 ether)",
    state: 'assertEq(app.pool().totalStaked(), 100 ether, "one stake credited");',
    extra: `function testExploitDonationInflation() public {
        app.lockStake(1 ether);
        gd.transfer(address(app.pool()), 1000 ether);
        guest.exec(address(gd), abi.encodeWithSignature("approve(address,uint256)", address(app), 20 ether));
        guest.exec(address(app), abi.encodeCall(app.lockStake, (20 ether)));
        assertEq(app.pool().stakedOf(address(app.positions(address(this)))), 1 ether, "first stake stays exact");
        assertEq(app.pool().stakedOf(address(app.positions(address(guest)))), 20 ether, "guest credited the full stake");
    }`,
  },
};

export function custodyTests(name: string, tests: CustodyCase) {
  return sol + harness + `
import {${name}} from "../${name}.sol";

contract ${name}Test is Test, PaymentObserver {
    CallbackDollar private gd;
    ${name} private app;
    Actor private guest;
    Actor private another;
    bool private nestedBlocked;

    function setUp() public {
        gd = new CallbackDollar();
        app = new ${name}(gd${tests.owner ? ", address(this)" : ""});
        guest = newActor();
        another = newActor();
        gd.mint(address(this), 10000 ether);
        gd.mint(address(guest), 10000 ether);
        gd.approve(address(app), 10000 ether);
        ${tests.setup ?? ""}
    }

    function testExploitUnauthorizedCall() public {
        ${tests.access}
    }

    function testExploitReentrancy() public {
        gd.observe(this);
        ${tests.action || tests.state}
        ${tests.action ? `assertEq(gd.callbacks(), 1, "ERC20 observer ran during payment");
        assertTrue(nestedBlocked, "the nested operation was blocked");
        ${tests.state}` : `assertEq(gd.callbacks(), 0, "a free tap moves no G$");
        assertTrue(!nestedBlocked, "nothing called back in");
        assertEq(gd.balanceOf(address(app)), 0, "the app holds no G$");`}
    }

    function onFixturePayment() external {
        require(msg.sender == address(gd));
        ${tests.nested ? `try ${tests.nested} {} catch { nestedBlocked = true; }` : "nestedBlocked = true;"}
    }

    ${tests.owner ? `function testOwnerIsTheWalletPassedIn() public {
        ${tests.owner}
    }` : ""}

    ${tests.extra ?? ""}
}
`;
}

// The check statically treats inherited GoodNFT.mint() as token custody, including
// subclasses with an immutable zero price. Check those contracts' actual free path.
function freeTests(name: string) {
  const badge = name === "NewsroomBadge";
  return sol + `
import {Test, Actor} from "@goodbuild/Test.sol";
import {${name}} from "../${name}.sol";

contract ${name}Test is Test {
    ${name} private app;
    uint256 public receiverCallbacks;

    // The wallet that owns the app is passed in (GoodBuild's daily contract deploys it, so it can't be msg.sender).
    function setUp() public { app = new ${name}(address(this)); }

    function testOwnerIsTheWalletPassedIn() public {
        assertEq(app.owner(), address(this), "the wallet passed in owns the app");
        ${badge ? `Actor reporter = newActor();
        app.approveReporter(address(reporter));
        reporter.exec(address(app), abi.encodeWithSignature("mint()"));
        assertEq(app.totalMinted(), 1, "the owner approved a reporter, who minted");` : ""}
    }

    function testExploitUnauthorizedCall() public {
        Actor guest = newActor();
        expectRevert(guest, address(app), abi.encodeWithSignature("withdraw(address)", address(guest)), "stranger cannot withdraw");
        ${badge ? 'expectRevert(guest, address(app), abi.encodeWithSignature("mint()"), "off-roster wallet cannot mint");' :
          'expectRevert(guest, address(app), abi.encodeCall(app.reveal, ()), "cannot reveal before the draw block");'}
    }

    function testExploitReentrancy() public {
        app.mint();
        assertEq(receiverCallbacks, 0, "plain mint invokes no receiver callback");
        assertEq(app.totalMinted(), 1, "one free credential minted");
        assertEq(address(app.payToken()), address(0), "free mint invokes no payment token");
    }

    function onERC721Received(address, address, uint256, bytes calldata) external returns (bytes4) {
        ++receiverCallbacks;
        return this.onERC721Received.selector;
    }
}
`;
}

export function appSafetyTests(name: string): Record<string, string> {
  const custody = custodyChecks[name];
  if (custody) return { ["contracts/test/" + name + ".t.sol"]: custodyTests(name, custody) };
  if (name === "NewsroomBadge" || name === "LibraryDraw") {
    return { ["contracts/test/" + name + ".t.sol"]: freeTests(name) };
  }
  return {};
}
