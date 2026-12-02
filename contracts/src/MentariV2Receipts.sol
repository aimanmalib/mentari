// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {IHolderEligibility} from "asset-kit/interfaces/IHolderEligibility.sol";
import {MentariV2Core} from "./MentariV2Core.sol";
import {CrossVm} from "./lib/CrossVm.sol";
import {ReceiptNote} from "./lib/ReceiptNote.sol";
import {ReceiptReply} from "./lib/ReceiptReply.sol";
import {Text} from "./lib/Text.sol";

/// @title MentariV2Receipts
/// @notice Mentari v2 on the shared `qday-receipts` book (decision 0047): the same signed retirements and transfers as
/// MentariV2, for when Mentari's own registry is not on the bridge allowlist. The book only records, so this contract
/// refuses over-retirement itself: a vintage never has more retired than its meter attested. Each retirement writes a
/// note `MTR2 n=… v=system/day wh=… by=0x… m=…` to the book in the same transaction; the book's receipt id must be
/// larger than the last one this contract saw.
contract MentariV2Receipts is MentariV2Core {
    /// The highest receipt id the book has returned to this contract.
    uint64 public lastReceiptId;

    /// Vintage (`system`, `day`) has `remaining` watt-hours left; `wh` were asked.
    error VintageExhausted(uint32 system, uint32 day, uint64 remaining, uint64 wh);
    error ReceiptIdNotIncreasing(uint64 id, uint64 last);

    constructor(
        address registrar_,
        IHolderEligibility guard_,
        string memory nativeChainId_,
        string memory receiptsBook_,
        uint16 maxSunHoursX10_
    ) MentariV2Core(registrar_, guard_, nativeChainId_, receiptsBook_, maxSunHoursX10_) {}

    /// The book has no mint record; minting stays on this lane, as in v1.
    // forge-lint: disable-next-line(empty-block)
    function _onMint(uint32, uint32, uint64) internal pure override {}

    function _onRetire(uint256 n, Claim calldata c, string calldata memo) internal override returns (uint64 receiptId) {
        Vintage memory v = _vintages[c.system][c.day];
        if (v.retired > v.minted) revert VintageExhausted(c.system, c.day, v.minted - (v.retired - c.wh), c.wh);
        string memory noteText = string.concat(
            "MTR2 n=", Text.dec(n), " v=", Text.dec(c.system), "/", Text.dec(c.day), " wh=", Text.dec(c.wh)
        );
        noteText = string.concat(noteText, " by=", Text.hexAddress(c.holder), " m=", memo);
        receiptId = ReceiptReply.readId(CrossVm.callNative(nativeTarget, ReceiptNote.recordPayload(noteText)));
        if (receiptId <= lastReceiptId) revert ReceiptIdNotIncreasing(receiptId, lastReceiptId);
        lastReceiptId = receiptId;
    }
}
