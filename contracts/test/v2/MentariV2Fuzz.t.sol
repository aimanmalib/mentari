// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {MentariV2Base} from "./MentariV2Base.sol";
import {MentariV2Core} from "../../src/MentariV2Core.sol";

contract MentariV2FuzzTest is MentariV2Base {
    /// Any amount against any of three vintages: the retirement goes through exactly when the holder has the
    /// certificates (checked here) and the vintage has the watt-hours left (checked on the Native lane).
    function testFuzz_retireSucceedsExactlyWhenBothLanesAgree(uint64 minted, uint256 held, uint64 wh, uint8 pick)
        public
    {
        minted = uint64(bound(minted, 1, MAX_WH));
        held = bound(held, 0, uint256(minted) * 3);
        wh = uint64(bound(wh, 1, uint256(minted) * 3 + 1));
        uint32 first = _fund(3, minted, held);
        uint32 day = first + uint32(pick % 3);
        MentariV2Core.Claim memory c = _claim(alice, day, wh);
        bytes memory sig = _retireSig(ALICE_KEY, c, "");
        bool expectOk = wh <= held && wh <= minted;
        if (!expectOk) vm.expectRevert();
        v2.retire(c, "", sig);
        assertEq(v2.balanceOf(alice), expectOk ? held - wh : held);
        (, uint64 retired) = reg.vintages(SYSTEM, day);
        assertEq(retired, expectOk ? wh : 0);
        assertEq(v2.retired(), reg.totalRetired());
    }

    function testFuzz_signedTransferNeedsTheSendersKey(uint256 wrongKey, uint256 wh) public {
        _fund(1, 1000, 0);
        wh = bound(wh, 1, 1000);
        wrongKey = bound(wrongKey, 4, 50); // anything but the producer's key (3)
        uint64 d = _deadline();
        bytes memory sig = _sign(wrongKey, v2.transferMessage(producer, alice, wh, d));
        vm.expectRevert();
        v2.transfer(producer, alice, wh, d, sig);
        assertEq(v2.balanceOf(producer), 1000);
    }
}
