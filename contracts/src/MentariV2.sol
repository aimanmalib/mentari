// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {IHolderEligibility} from "asset-kit/interfaces/IHolderEligibility.sol";
import {MentariV2Core} from "./MentariV2Core.sol";
import {CrossVm} from "./lib/CrossVm.sol";
import {ReceiptReply} from "./lib/ReceiptReply.sol";
import {RegistryMsg} from "./lib/RegistryMsg.sol";

/// @title MentariV2
/// @notice Mentari v2 with its own Native contract (decision 0047). Every mint is recorded in `mentari-registry`
/// through the CrossVM bridge, and every retirement asks the registry, which refuses a vintage it never minted or one
/// with less left than asked. A refusal there reverts the whole transaction here, burn included. The registry's
/// reply id must equal this contract's retirement number: only this contract writes to it.
contract MentariV2 is MentariV2Core {
    /// The registry replied with an id other than this retirement's number.
    error ReceiptIdMismatch(uint64 id, uint256 expected);

    constructor(
        address registrar_,
        IHolderEligibility guard_,
        string memory nativeChainId_,
        string memory registry_,
        uint16 maxSunHoursX10_
    ) MentariV2Core(registrar_, guard_, nativeChainId_, registry_, maxSunHoursX10_) {}

    /// The registry refuses a vintage it already holds; its reply only has to exist (CrossVm checks that).
    function _onMint(uint32 id, uint32 day, uint64 wh) internal override {
        CrossVm.callNative(nativeTarget, RegistryMsg.recordMint(id, day, wh));
    }

    function _onRetire(uint256 n, Claim calldata c, string calldata) internal override returns (uint64 receiptId) {
        // forge-lint: disable-next-line(unsafe-typecast) one retirement per call cannot reach 2^64
        bytes memory payload = RegistryMsg.retire(uint64(n), c.system, c.day, c.wh, c.holder);
        receiptId = ReceiptReply.readId(CrossVm.callNative(nativeTarget, payload));
        if (receiptId != n) revert ReceiptIdMismatch(receiptId, n);
    }
}
