// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {Text} from "./Text.sol";

/// @title RegistryMsg
/// @notice The JSON messages MentariV2 sends to the Native `mentari-registry` contract through the CrossVM bridge.
/// Built from typed fields only: numbers are decimal digits and the holder is `0x` plus 40 lowercase hex digits, so
/// no field can add a quote, a key or a control character. The Rust tests of the registry pin the same strings
/// (`native/contracts/mentari-registry/src/tests.rs`, `wire_format_matches_what_mentari_v2_sends_and_reads`).
library RegistryMsg {
    /// `{"record_mint":{"system":S,"day":D,"wh":W}}`
    function recordMint(uint32 system, uint32 day, uint64 wh) internal pure returns (bytes memory) {
        return bytes(
            string.concat(
                '{"record_mint":{"system":', Text.dec(system), ',"day":', Text.dec(day), ',"wh":', Text.dec(wh), "}}"
            )
        );
    }

    /// `{"retire":{"retirement_id":N,"system":S,"day":D,"wh":W,"holder":"0x…"}}`
    function retire(uint64 id, uint32 system, uint32 day, uint64 wh, address holder)
        internal
        pure
        returns (bytes memory)
    {
        string memory head = string.concat('{"retire":{"retirement_id":', Text.dec(id), ',"system":', Text.dec(system));
        return bytes(
            string.concat(
                head, ',"day":', Text.dec(day), ',"wh":', Text.dec(wh), ',"holder":"', Text.hexAddress(holder), '"}}'
            )
        );
    }
}
