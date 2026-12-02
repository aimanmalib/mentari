// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {RegistryMsg} from "../../src/lib/RegistryMsg.sol";
import {Text} from "../../src/lib/Text.sol";

contract RegistryMsgHarness {
    function recordMint(uint32 s, uint32 d, uint64 w) external pure returns (bytes memory) {
        return RegistryMsg.recordMint(s, d, w);
    }

    function retire(uint64 id, uint32 s, uint32 d, uint64 w, address h) external pure returns (bytes memory) {
        return RegistryMsg.retire(id, s, d, w, h);
    }

    function lowerHex(address a) external pure returns (string memory) {
        return Text.hexAddress(a);
    }
}

/// The exact strings the Rust registry test pins (`wire_format_matches_what_mentari_v2_sends_and_reads`).
contract RegistryMsgTest is Test {
    RegistryMsgHarness internal h = new RegistryMsgHarness();

    function test_recordMintMatchesTheRustWireTest() public view {
        assertEq(string(h.recordMint(1, 20_424, 5000)), '{"record_mint":{"system":1,"day":20424,"wh":5000}}');
    }

    function test_retireMatchesTheRustWireTest() public view {
        assertEq(
            string(h.retire(7, 1, 20_424, 500, 0x859bA2e40f7e892e53cE25Ae67b79F3A8af7F2b3)),
            '{"retire":{"retirement_id":7,"system":1,"day":20424,"wh":500,"holder":"0x859ba2e40f7e892e53ce25ae67b79f3a8af7f2b3"}}'
        );
    }

    function test_numbersAtTheirLimits() public view {
        assertEq(string(h.recordMint(0, 0, 1)), '{"record_mint":{"system":0,"day":0,"wh":1}}');
        assertEq(
            string(h.recordMint(type(uint32).max, type(uint32).max, type(uint64).max)),
            '{"record_mint":{"system":4294967295,"day":4294967295,"wh":18446744073709551615}}'
        );
    }

    function test_holderIsLowercaseWithPrefix() public view {
        assertEq(h.lowerHex(address(0)), "0x0000000000000000000000000000000000000000");
        assertEq(h.lowerHex(0xFcdaD2B7A5782e4ee9e890a4bF24bE51801bAC44), "0xfcdad2b7a5782e4ee9e890a4bf24be51801bac44");
    }

    function testFuzz_decimalRoundTrips(uint64 wh) public view {
        bytes memory m = h.recordMint(1, 2, wh);
        bytes memory head = '{"record_mint":{"system":1,"day":2,"wh":';
        uint256 v;
        for (uint256 i = head.length; i < m.length - 2; ++i) {
            v = v * 10 + (uint8(m[i]) - 48);
        }
        assertEq(v, wh);
        assertEq(string(abi.encodePacked(m[m.length - 2], m[m.length - 1])), "}}");
    }

    function testFuzz_holderRoundTrips(address a) public view {
        assertEq(vm.parseAddress(h.lowerHex(a)), a);
        assertEq(h.lowerHex(a), vm.toLowercase(vm.toString(a)));
    }
}
