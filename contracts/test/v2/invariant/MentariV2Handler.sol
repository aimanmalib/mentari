// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {CommonBase} from "forge-std/Base.sol";
import {StdUtils} from "forge-std/StdUtils.sol";
import {MentariV2} from "../../../src/MentariV2.sol";
import {MentariV2Core} from "../../../src/MentariV2Core.sol";
import {MockPqc} from "../../mocks/MockPqc.sol";
import {MockRegistryBridge} from "../../mocks/MockRegistryBridge.sol";

/// Random sequences of attests, signed transfers and signed retirements, honest and over-reaching. Retirements ask
/// for up to twice what a vintage holds, so the Native refusal is exercised all the time.
contract MentariV2Handler is CommonBase, StdUtils {
    MentariV2 internal immutable v2;
    MockPqc internal constant KEYS = MockPqc(0x0000000000000000000000000000000000000a02);
    MockRegistryBridge internal constant REG = MockRegistryBridge(0x0000000000000000000000000000000000000901);
    uint32 internal immutable firstDay;
    address[3] internal holders;
    uint256[3] internal seeds;
    bytes[3] internal pubkeys;
    bytes internal meterKey;

    uint256 public attests;
    /// Outcomes that contradict the rules of one lane or the other. Must stay zero.
    uint256 public mismatches;
    uint256 public retiresOk;
    uint256 public nativeRefusals;
    mapping(uint32 => bool) public dayTouched;
    uint32[] public touchedDays;

    constructor(
        MentariV2 v2_,
        uint32 firstDay_,
        address[3] memory holders_,
        uint256[3] memory seeds_,
        bytes[3] memory pubkeys_,
        bytes memory meterKey_
    ) {
        v2 = v2_;
        firstDay = firstDay_;
        holders = holders_;
        seeds = seeds_;
        pubkeys = pubkeys_;
        meterKey = meterKey_;
    }

    function daysLength() external view returns (uint256) {
        return touchedDays.length;
    }

    function attest(uint32 offset, uint64 wh) external {
        uint32 day = firstDay + uint32(bound(offset, 0, 9));
        wh = uint64(bound(wh, 1, 40_000));
        if (v2.attested(1, day)) return;
        bytes memory sig = KEYS.sign(meterKey, v2.attestMessage(1, day, wh));
        try v2.attest(1, day, wh, sig) {
            ++attests;
            if (!dayTouched[day]) {
                dayTouched[day] = true;
                touchedDays.push(day);
            }
        } catch {
            ++mismatches; // a fresh day with an honest reading must mint
        }
    }

    function transfer(uint256 from, uint256 to, uint256 wh) external {
        from = bound(from, 0, 2);
        to = bound(to, 0, 2);
        uint256 bal = v2.balanceOf(holders[from]);
        if (bal == 0) return;
        wh = bound(wh, 1, bal);
        uint64 d = uint64(block.timestamp + 60);
        bytes memory sig = KEYS.sign(pubkeys[from], v2.transferMessage(holders[from], holders[to], wh, d));
        v2.transfer(holders[from], holders[to], wh, d, sig);
    }

    function retire(uint256 who, uint32 offset, uint64 wh) external {
        who = bound(who, 0, 2);
        uint32 day = firstDay + uint32(bound(offset, 0, 9));
        (uint64 minted, uint64 retired) = REG.vintages(1, day);
        uint256 bal = v2.balanceOf(holders[who]);
        if (bal == 0) return;
        wh = uint64(bound(wh, 1, bal < 2 * uint256(minted) + 1 ? bal : 2 * uint256(minted) + 1));
        MentariV2Core.Claim memory c = MentariV2Core.Claim({
            holder: holders[who], system: 1, day: day, wh: wh, deadline: uint64(block.timestamp + 60)
        });
        bytes memory sig = KEYS.sign(pubkeys[who], v2.retireMessage(c, ""));
        try v2.retire(c, "", sig) {
            ++retiresOk;
            if (minted == 0 || wh > minted - retired) ++mismatches; // retired more than the vintage held
        } catch {
            ++nativeRefusals;
            if (minted != 0 && wh <= minted - retired) ++mismatches; // refused what both lanes allow
        }
    }
}
