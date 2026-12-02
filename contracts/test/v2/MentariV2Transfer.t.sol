// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {MentariV2Base} from "./MentariV2Base.sol";
import {MentariV2Core} from "../../src/MentariV2Core.sol";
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
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.NotQuantumReady.selector, nobody));
        v2.transfer(producer, nobody, 1, d, sig);
        sig = _sign(PRODUCER_KEY, v2.transferMessage(producer, alice, 1001, d));
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.InsufficientBalance.selector, 1000, 1001));
        v2.transfer(producer, alice, 1001, d, sig);
        vm.expectRevert(MentariV2Core.ZeroAmount.selector);
        v2.transfer(producer, alice, 0, d, sig);
    }
}

contract MentariV2ViewsTest is MentariV2Base {
    function test_viewsAndTheirRefusals() public {
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.UnknownSystem.selector, SYSTEM));
        v2.system(SYSTEM);
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.UnknownRetirement.selector, 0));
        v2.retirement(0);
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.UnknownRetirement.selector, 1));
        v2.retirement(1);
        assertEq(v2.currentDay(), TODAY);
        assertEq(v2.maxWh(CAPACITY_W), MAX_WH);
        assertTrue(v2.isQuantumReady(alice));
        assertFalse(v2.isQuantumReady(nobody));
        _fund(1, 700, 0);
        (uint256 minted, uint256 retired, uint256 supply) = v2.totals();
        assertEq(minted, 700);
        assertEq(retired, 0);
        assertEq(supply, 700);
        assertEq(v2.retirementsCount(), 0);
        assertEq(v2.name(), "Mentari Solar Watt-hour v2");
        assertEq(v2.decimals(), 0);
    }

    function test_unknownSystemAndProducerChecksOnAttest() public {
        bytes memory sig = _sign(METER_KEY, v2.attestMessage(9, TODAY - 1, 1));
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.UnknownSystem.selector, 9));
        v2.attest(9, TODAY - 1, 1, sig);
        _register();
        keys.setKey(producer, false, 0, "", false); // the producer drops its key
        sig = _sign(METER_KEY, v2.attestMessage(SYSTEM, TODAY - 1, 1));
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.NotQuantumReady.selector, producer));
        v2.attest(SYSTEM, TODAY - 1, 1, sig);
    }

    function test_registrationChecks() public {
        bytes memory m = v2.registerMessage(SYSTEM, meter, producer, 0, FIRST_DAY);
        bytes memory sig = _sign(REGISTRAR_KEY, m);
        vm.expectRevert(MentariV2Core.ZeroCapacity.selector);
        v2.registerSystem(SYSTEM, meter, producer, 0, FIRST_DAY, sig);
        _register();
        m = v2.registerMessage(SYSTEM, meter, producer, CAPACITY_W, FIRST_DAY);
        sig = _sign(REGISTRAR_KEY, m);
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.SystemExists.selector, SYSTEM));
        v2.registerSystem(SYSTEM, meter, producer, CAPACITY_W, FIRST_DAY, sig);
        m = v2.registerMessage(2, nobody, producer, CAPACITY_W, FIRST_DAY);
        sig = _sign(REGISTRAR_KEY, m);
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.NotQuantumReady.selector, nobody));
        v2.registerSystem(2, nobody, producer, CAPACITY_W, FIRST_DAY, sig);
    }
}
