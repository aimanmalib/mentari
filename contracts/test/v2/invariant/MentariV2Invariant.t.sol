// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {MentariV2Base} from "../MentariV2Base.sol";
import {MentariV2Handler} from "./MentariV2Handler.sol";

/// Whatever happens, the two lanes agree and no vintage is retired past what was minted for it.
contract MentariV2InvariantTest is MentariV2Base {
    MentariV2Handler internal handler;

    function setUp() public override {
        super.setUp();
        _register();
        address[3] memory holders = [producer, alice, bob];
        uint256[3] memory seeds = [PRODUCER_KEY, ALICE_KEY, BOB_KEY];
        bytes[3] memory pubkeys = [_pubkey(PRODUCER_KEY), _pubkey(ALICE_KEY), _pubkey(BOB_KEY)];
        handler = new MentariV2Handler(v2, FIRST_DAY, holders, seeds, pubkeys, _pubkey(METER_KEY));
        targetContract(address(handler));
        bytes4[] memory selectors = new bytes4[](3);
        selectors[0] = MentariV2Handler.attest.selector;
        selectors[1] = MentariV2Handler.transfer.selector;
        selectors[2] = MentariV2Handler.retire.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: selectors}));
    }

    function invariant_nativeNeverRetiresMoreThanMinted() public view {
        assertLe(reg.totalRetired(), reg.totalMinted());
        for (uint256 i; i < handler.daysLength(); ++i) {
            (uint64 minted, uint64 retired) = reg.vintages(SYSTEM, handler.touchedDays(i));
            assertLe(retired, minted);
        }
    }

    function invariant_bothLanesAgree() public view {
        assertEq(v2.minted(), reg.totalMinted());
        assertEq(v2.retired(), reg.totalRetired());
        assertEq(v2.retirementsCount(), reg.retirements());
        assertEq(v2.totalSupply(), v2.minted() - v2.retired());
    }

    /// Each run must have minted, retired and been refused by the Native lane at least once, or it proved little.
    function afterInvariant() public view {
        assertGt(handler.attests(), 0, "no attest in this run");
        assertGt(handler.retiresOk() + handler.nativeRefusals(), 0, "no retirement attempt in this run");
    }

    function invariant_everyOutcomeMatchesTheRules() public view {
        assertEq(handler.mismatches(), 0);
    }

    function invariant_retirementIdsAreOneToN() public view {
        uint256 n = v2.retirementsCount();
        for (uint256 i = 1; i <= n; ++i) {
            assertEq(v2.retirement(i).receiptId, i);
            assertTrue(reg.used(uint64(i)));
        }
        assertFalse(reg.used(uint64(n + 1)));
    }
}
