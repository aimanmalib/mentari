// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {MentariBase} from "../mentari/MentariBase.sol";
import {LibHarness} from "../mocks/LibHarness.sol";
import {ReceiptReply} from "../../src/lib/ReceiptReply.sol";

/// Regression tests for the QCAI stage 2 report of 2 December 2026 (docs/AUDIT.md), on the same unchanged source as
/// stage 1. Findings 1 to 4 repeat stage 1 and keep its tests; these cover the two it phrased differently.
contract QcaiStage2Test is MentariBase {
    LibHarness internal h;

    function setUp() public override {
        super.setUp();
        _fundAlice(1000);
        vm.prank(alice);
        mentari.transfer(producer, 400);
        h = new LibHarness();
    }

    /// Finding 5 (MEDIUM, race on the increasing receipt id): two holders retiring in the same block are executed one
    /// after the other, so each gets the next receipt id and neither transaction can make the other fail.
    function test_twoRetirementsInOneBlockGetConsecutiveReceipts() public {
        uint256 blockBefore = block.number;
        vm.prank(alice);
        (uint256 n1, uint64 r1) = mentari.retire(100, "");
        vm.prank(producer);
        (uint256 n2, uint64 r2) = mentari.retire(100, "");
        assertEq(block.number, blockBefore);
        assertEq(n2, n1 + 1);
        assertEq(r2, r1 + 1);
        assertEq(mentari.retirement(n1).holder, alice);
        assertEq(mentari.retirement(n2).holder, producer);
    }

    /// Finding 6 (LOW, unbounded loop in ReceiptReply): every loop moves forward through the reply and stops at its
    /// end, so the work is linear in the reply's length; nesting deeper than MAX_DEPTH is refused.
    function test_replyParsingIsLinearInLengthAndDepthIsCapped() public {
        uint256 small = _gasFor(1000);
        uint256 large = _gasFor(4000);
        // Four times the bytes costs at most about four times the gas (memory expansion included), not more.
        assertLt(large, small * 5);
        vm.expectRevert(ReceiptReply.BadReply.selector);
        h.readId('{"id":1,"x":[[[[[[[[[1]]]]]]]]]}');
    }

    function _gasFor(uint256 noteLength) internal view returns (uint256 used) {
        bytes memory note = new bytes(noteLength);
        for (uint256 i; i < noteLength; ++i) {
            note[i] = "a";
        }
        bytes memory reply = bytes.concat('{"id":7,"note":"', note, '","height":1}');
        uint256 g = gasleft();
        assertEq(h.readId(reply), 7);
        used = g - gasleft();
    }
}
