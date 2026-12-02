// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {MentariV2Base} from "./MentariV2Base.sol";
import {MentariV2} from "../../src/MentariV2.sol";
import {MentariV2Core} from "../../src/MentariV2Core.sol";
import {CrossVm} from "../../src/lib/CrossVm.sol";
import {Pqc} from "../../src/lib/Pqc.sol";
import {QoreChainHybridHolderGuard} from "asset-kit/guard/QoreChainHybridHolderGuard.sol";

contract MentariV2AttestTest is MentariV2Base {
    function test_attestMintsAndRecordsTheVintageInTheRegistry() public {
        _register();
        vm.expectEmit(address(v2));
        emit MentariV2Core.Attested(SYSTEM, TODAY - 1, 12_345, producer);
        _attest(TODAY - 1, 12_345);
        assertEq(v2.balanceOf(producer), 12_345);
        assertTrue(v2.attested(SYSTEM, TODAY - 1));
        (uint64 minted, uint64 retired) = reg.vintages(SYSTEM, TODAY - 1);
        assertEq(minted, 12_345);
        assertEq(retired, 0);
        assertEq(reg.totalMinted(), v2.minted());
    }

    /// The registry already holds the vintage (as if minted by another path): it refuses, and nothing is minted here.
    function test_nativeRefusalUndoesTheMint() public {
        _register();
        reg.preMint(SYSTEM, TODAY - 1, 1);
        bytes memory sig = _sign(METER_KEY, v2.attestMessage(SYSTEM, TODAY - 1, 500));
        vm.expectRevert(
            abi.encodeWithSelector(
                CrossVm.BridgeCallFailed.selector,
                abi.encodeWithSignature("Error(string)", "vintage was already minted")
            )
        );
        v2.attest(SYSTEM, TODAY - 1, 500, sig);
        assertEq(v2.balanceOf(producer), 0);
        assertEq(v2.minted(), 0);
        assertFalse(v2.attested(SYSTEM, TODAY - 1));
    }

    function test_registryNotReachableMeansNoMint() public {
        _register();
        reg.setup("qor1somethingelse", address(v2));
        bytes memory sig = _sign(METER_KEY, v2.attestMessage(SYSTEM, TODAY - 1, 500));
        vm.expectRevert();
        v2.attest(SYSTEM, TODAY - 1, 500, sig);
        assertEq(v2.totalSupply(), 0);
    }

    function test_onlyThisContractCanWriteToTheRegistry() public {
        _register();
        reg.setup(REGISTRY, nobody); // the registry is bound to another controller
        bytes memory sig = _sign(METER_KEY, v2.attestMessage(SYSTEM, TODAY - 1, 500));
        vm.expectRevert();
        v2.attest(SYSTEM, TODAY - 1, 500, sig);
    }

    function test_attestKeepsTheV1Checks() public {
        _register();
        bytes memory sig = _sign(METER_KEY, v2.attestMessage(SYSTEM, TODAY, 500));
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.DayOutOfRange.selector, TODAY, FIRST_DAY, TODAY));
        v2.attest(SYSTEM, TODAY, 500, sig);
        sig = _sign(METER_KEY, v2.attestMessage(SYSTEM, TODAY - 1, MAX_WH + 1));
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.WhOutOfRange.selector, MAX_WH + 1, MAX_WH));
        v2.attest(SYSTEM, TODAY - 1, MAX_WH + 1, sig);
        sig = _sign(PRODUCER_KEY, v2.attestMessage(SYSTEM, TODAY - 1, 500));
        vm.expectRevert(abi.encodeWithSelector(Pqc.BadSignature.selector, meter));
        v2.attest(SYSTEM, TODAY - 1, 500, sig);
        _attest(TODAY - 1, 500);
        sig = _sign(METER_KEY, v2.attestMessage(SYSTEM, TODAY - 1, 500));
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.AlreadyAttested.selector, SYSTEM, TODAY - 1));
        v2.attest(SYSTEM, TODAY - 1, 500, sig);
    }

    function test_registerRequiresTheRegistrarKey() public {
        bytes memory m = v2.registerMessage(SYSTEM, meter, producer, CAPACITY_W, FIRST_DAY);
        bytes memory wrong = _sign(METER_KEY, m);
        vm.expectRevert(abi.encodeWithSelector(Pqc.BadSignature.selector, registrar));
        v2.registerSystem(SYSTEM, meter, producer, CAPACITY_W, FIRST_DAY, wrong);
        _register();
        assertEq(v2.system(SYSTEM).meter, meter);
        assertEq(v2.nonce(), 1);
    }

    function test_constructorChecks() public {
        vm.expectRevert(MentariV2Core.ZeroAddress.selector);
        new MentariV2(address(0), guard, NATIVE_CHAIN, REGISTRY, SUN_X10);
        vm.expectRevert(MentariV2Core.ZeroAddress.selector);
        new MentariV2(registrar, QoreChainHybridHolderGuard(address(0)), NATIVE_CHAIN, REGISTRY, SUN_X10);
        vm.expectRevert(MentariV2Core.EmptyText.selector);
        new MentariV2(registrar, guard, NATIVE_CHAIN, "", SUN_X10);
        vm.expectRevert(MentariV2Core.EmptyText.selector);
        new MentariV2(registrar, guard, "", REGISTRY, SUN_X10);
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.BadMaxSunHours.selector, uint16(241)));
        new MentariV2(registrar, guard, NATIVE_CHAIN, REGISTRY, 241);
        assertEq(v2.nativeTarget(), REGISTRY);
        assertEq(v2.nativeChainId(), NATIVE_CHAIN);
        assertEq(address(v2.guard()), address(guard));
        assertEq(guard.owner(), address(0));
    }
}
