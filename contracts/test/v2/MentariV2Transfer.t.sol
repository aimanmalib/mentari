// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {MentariV2Base} from "./MentariV2Base.sol";
import {MentariV2} from "../../src/MentariV2.sol";
import {Pqc} from "../../src/lib/Pqc.sol";

contract MentariV2TransferTest is MentariV2Base {
    function setUp() public override {
        super.setUp();
        _fund(1, 1000, 0);
    }

    function test_signedTransferMovesCertificates() public {
        uint64 d = _deadline();
        bytes memory sig = _sign(PRODUCER_KEY, v2.transferMessage(producer, alice, 400, d));
        vm.prank(nobody);
        v2.transfer(producer, alice, 400, d, sig);
        assertEq(v2.balanceOf(producer), 600);
        assertEq(v2.balanceOf(alice), 400);
        assertEq(v2.nonces(producer), 1);
        vm.expectRevert(abi.encodeWithSelector(Pqc.BadSignature.selector, producer));
        v2.transfer(producer, alice, 400, d, sig);
    }

    function test_theSenderAccountAloneMovesNothing() public {
        uint64 d = _deadline();
        bytes memory sig = _sign(ALICE_KEY, v2.transferMessage(producer, alice, 400, d));
        vm.prank(producer);
        vm.expectRevert(abi.encodeWithSelector(Pqc.BadSignature.selector, producer));
        v2.transfer(producer, alice, 400, d, sig);
    }

    function test_recipientMustBeQuantumReadyAndBalanceEnough() public {
        uint64 d = _deadline();
        bytes memory sig = _sign(PRODUCER_KEY, v2.transferMessage(producer, nobody, 1, d));
        vm.expectRevert(abi.encodeWithSelector(MentariV2.NotQuantumReady.selector, nobody));
        v2.transfer(producer, nobody, 1, d, sig);
        sig = _sign(PRODUCER_KEY, v2.transferMessage(producer, alice, 1001, d));
        vm.expectRevert(abi.encodeWithSelector(MentariV2.InsufficientBalance.selector, 1000, 1001));
        v2.transfer(producer, alice, 1001, d, sig);
        vm.expectRevert(MentariV2.ZeroAmount.selector);
        v2.transfer(producer, alice, 0, d, sig);
    }
}
