// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {MentariBase} from "../mentari/MentariBase.sol";
import {Mentari} from "../../src/Mentari.sol";

/// Regression tests for the QCAI stage 1 report of 2 December 2026 (docs/AUDIT.md). The deployed contract is
/// unchanged; these tests pin the behaviour docs/AUDIT.md relies on for the findings no other test names directly.
contract QcaiStage1Test is MentariBase {
    function setUp() public override {
        super.setUp();
        _fundAlice(1000);
    }

    /// Finding 3 (LOW, overflow in maxWh): for every capacity and every sun-hour setting the constructor accepts,
    /// `maxWh` returns capacity × hours / 10 without reverting. The largest product is 2^32 × 240 < 2^40.
    function testFuzz_maxWhNeverOverflows(uint32 capacityW, uint16 sunX10) public {
        sunX10 = uint16(bound(sunX10, 1, 240));
        Mentari m = new Mentari(registrar, "qor1book", sunX10);
        assertEq(uint256(m.maxWh(capacityW)), uint256(capacityW) * sunX10 / 10);
        assertLe(uint256(m.maxWh(type(uint32).max)), uint256(type(uint32).max) * 24);
    }

    /// Finding 5 (MEDIUM, front-running): a third party who submits the meter's signed reading first only mints
    /// it to the system's producer, and the same reading cannot be submitted twice.
    function test_frontRunAttestStillMintsToTheProducer() public {
        uint32 day = TODAY - 2;
        uint64 wh = 777;
        bytes memory sig = _sign(METER_KEY, mentari.attestMessage(SYSTEM, day, wh));
        uint256 before = mentari.balanceOf(producer);
        vm.prank(nobody);
        mentari.attest(SYSTEM, day, wh, sig);
        assertEq(mentari.balanceOf(producer), before + wh);
        assertEq(mentari.balanceOf(nobody), 0);
        vm.expectRevert(abi.encodeWithSelector(Mentari.AlreadyAttested.selector, SYSTEM, day));
        mentari.attest(SYSTEM, day, wh, sig);
    }

    /// Finding 5 (MEDIUM, front-running): `retire` burns only the caller's own balance, so a transaction placed
    /// before alice's cannot spend her certificates; it only shifts which retirement number she gets.
    function test_retireOnlyBurnsTheCallersBalance() public {
        vm.prank(nobody);
        vm.expectRevert(abi.encodeWithSelector(Mentari.InsufficientBalance.selector, uint256(0), uint256(10)));
        mentari.retire(10, "");
        vm.prank(alice);
        (uint256 n,) = mentari.retire(10, "");
        assertEq(n, 1);
        assertEq(mentari.retirement(1).holder, alice);
        assertEq(mentari.balanceOf(alice), 990);
    }

    /// Finding 6 (LOW, unbounded storage): reading a retirement costs the same whether it is the first or the
    /// fiftieth (both read from cold slots); no function loops over `_retirements`.
    function test_retirementLookupDoesNotGrowWithTheList() public {
        vm.startPrank(alice);
        for (uint256 i; i < 50; ++i) {
            mentari.retire(1, "");
        }
        vm.stopPrank();
        mentari.retirement(25); // warms the contract account, so both reads below touch only cold slots
        uint256 g0 = gasleft();
        mentari.retirement(1);
        uint256 first = g0 - gasleft();
        g0 = gasleft();
        mentari.retirement(50);
        uint256 last = g0 - gasleft();
        assertEq(first, last);
        assertEq(mentari.retirementsCount(), 50);
    }
}
