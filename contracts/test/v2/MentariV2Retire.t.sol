// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {MentariV2Base} from "./MentariV2Base.sol";
import {MentariV2} from "../../src/MentariV2.sol";
import {MentariV2Core} from "../../src/MentariV2Core.sol";
import {CrossVm} from "../../src/lib/CrossVm.sol";
import {Pqc} from "../../src/lib/Pqc.sol";

contract MentariV2RetireTest is MentariV2Base {
    uint32 internal day1;

    function setUp() public override {
        super.setUp();
        // Two vintages of 1,000 Wh; alice holds 1,500 Wh of them.
        day1 = _fund(2, 1000, 1500);
    }

    function _retire(address holder, uint256 key, uint32 day, uint64 wh) internal returns (uint256 n, uint64 id) {
        MentariV2Core.Claim memory c = _claim(holder, day, wh);
        return v2.retire(c, "Q-Day ready", _retireSig(key, c, "Q-Day ready"));
    }

    function test_signedRetireBurnsAndRecordsTheVintage() public {
        MentariV2Core.Claim memory c = _claim(alice, day1, 600);
        bytes memory sig = _retireSig(ALICE_KEY, c, "Q-Day ready");
        vm.expectEmit(address(v2));
        emit MentariV2Core.Retired(1, alice, SYSTEM, day1, 600, 1, "Q-Day ready");
        vm.prank(nobody); // anyone may submit; the signature is the authority
        (uint256 n, uint64 id) = v2.retire(c, "Q-Day ready", sig);
        assertEq(n, 1);
        assertEq(id, 1);
        assertEq(v2.balanceOf(alice), 900);
        assertEq(v2.retired(), 600);
        assertEq(v2.nonces(alice), 1);
        MentariV2Core.Retirement memory r = v2.retirement(1);
        assertEq(r.holder, alice);
        assertEq(r.day, day1);
        assertEq(r.wh, 600);
        assertEq(r.receiptId, 1);
        (uint64 minted, uint64 retired) = reg.vintages(SYSTEM, day1);
        assertEq(minted, 1000);
        assertEq(retired, 600);
        assertEq(reg.holderOf(1), alice);
    }

    /// The holder has the certificates on this lane, but the vintage has only 1,000 Wh: the Native registry refuses
    /// and the burn is undone with it.
    function test_nativeRefusesToOverRetireAVintage() public {
        MentariV2Core.Claim memory c = _claim(alice, day1, 1200);
        bytes memory sig = _retireSig(ALICE_KEY, c, "Q-Day ready");
        vm.expectRevert(
            abi.encodeWithSelector(
                CrossVm.BridgeCallFailed.selector,
                abi.encodeWithSignature("Error(string)", "vintage has less left to retire than asked")
            )
        );
        v2.retire(c, "Q-Day ready", sig);
        assertEq(v2.balanceOf(alice), 1500);
        assertEq(v2.retired(), 0);
        assertEq(v2.nonces(alice), 0);
        assertEq(v2.retirementsCount(), 0);
        // The same claim against a vintage with room goes through.
        _retire(alice, ALICE_KEY, day1 + 1, 1000);
        assertEq(v2.balanceOf(alice), 500);
    }

    function test_vintageRunsOutAcrossHolders() public {
        _transfer(PRODUCER_KEY, producer, bob, 500);
        _retire(alice, ALICE_KEY, day1, 700);
        MentariV2Core.Claim memory c = _claim(bob, day1, 301);
        bytes memory sig = _retireSig(BOB_KEY, c, "Q-Day ready");
        vm.expectRevert();
        v2.retire(c, "Q-Day ready", sig);
        _retire(bob, BOB_KEY, day1, 300);
        (, uint64 retired) = reg.vintages(SYSTEM, day1);
        assertEq(retired, 1000);
        assertEq(v2.retirementsCount(), 2);
    }

    /// A vintage this contract never minted is refused here, before any bridge call.
    function test_unknownVintageIsRefusedBeforeTheBridge() public {
        MentariV2Core.Claim memory c = _claim(alice, TODAY - 5, 10);
        bytes memory sig = _retireSig(ALICE_KEY, c, "Q-Day ready");
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.UnknownVintage.selector, SYSTEM, TODAY - 5));
        v2.retire(c, "Q-Day ready", sig);
    }

    function test_aSignatureIsUsedOnce() public {
        MentariV2Core.Claim memory c = _claim(alice, day1, 100);
        bytes memory sig = _retireSig(ALICE_KEY, c, "Q-Day ready");
        v2.retire(c, "Q-Day ready", sig);
        vm.expectRevert(abi.encodeWithSelector(Pqc.BadSignature.selector, alice));
        v2.retire(c, "Q-Day ready", sig);
    }

    function test_onlyTheHoldersKeyCanRetire() public {
        MentariV2Core.Claim memory c = _claim(alice, day1, 100);
        bytes memory forged = _retireSig(BOB_KEY, c, "Q-Day ready");
        vm.prank(alice); // even alice's own classical account cannot retire without her ML-DSA-87 key
        vm.expectRevert(abi.encodeWithSelector(Pqc.BadSignature.selector, alice));
        v2.retire(c, "Q-Day ready", forged);
        // Changing any signed field breaks the signature.
        bytes memory good = _retireSig(ALICE_KEY, c, "Q-Day ready");
        vm.expectRevert(abi.encodeWithSelector(Pqc.BadSignature.selector, alice));
        v2.retire(c, "another memo", good);
        c.wh = 101;
        vm.expectRevert(abi.encodeWithSelector(Pqc.BadSignature.selector, alice));
        v2.retire(c, "Q-Day ready", good);
    }

    function test_deadlines() public {
        MentariV2Core.Claim memory c = _claim(alice, day1, 100);
        c.deadline = uint64(block.timestamp - 1);
        bytes memory sig = _retireSig(ALICE_KEY, c, "");
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.Expired.selector, c.deadline));
        v2.retire(c, "", sig);
        c.deadline = uint64(block.timestamp + 1 days + 1);
        sig = _retireSig(ALICE_KEY, c, "");
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.DeadlineTooFar.selector, c.deadline));
        v2.retire(c, "", sig);
    }

    function test_balanceMemoAndAmountAreCheckedHere() public {
        MentariV2Core.Claim memory c = _claim(alice, day1, 1501);
        bytes memory sig = _retireSig(ALICE_KEY, c, "");
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.InsufficientBalance.selector, 1500, 1501));
        v2.retire(c, "", sig);
        c.wh = 1;
        vm.expectRevert(MentariV2Core.BadMemo.selector);
        v2.retire(c, 'quote"', sig);
        c.wh = 0;
        vm.expectRevert(MentariV2Core.ZeroAmount.selector);
        v2.retire(c, "", sig);
    }

    function test_theReplyIdMustBeThisRetirementsNumber() public {
        reg.setOverrideReply('{"id":2,"system":1,"day":1,"wh":1,"remaining":0}');
        MentariV2Core.Claim memory c = _claim(alice, day1, 100);
        bytes memory sig = _retireSig(ALICE_KEY, c, "");
        vm.expectRevert(abi.encodeWithSelector(MentariV2.ReceiptIdMismatch.selector, uint64(2), uint256(1)));
        v2.retire(c, "", sig);
    }
}
