// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

/// @title RegistryMsg
/// @notice The JSON messages MentariV2 sends to the Native `mentari-registry` contract through the CrossVM bridge.
/// Built from typed fields only: numbers are decimal digits and the holder is `0x` plus 40 lowercase hex digits, so
/// no field can add a quote, a key or a control character. The Rust tests of the registry pin the same strings
/// (`native/contracts/mentari-registry/src/tests.rs`, `wire_format_matches_what_mentari_v2_sends_and_reads`).
library RegistryMsg {
    /// `{"record_mint":{"system":S,"day":D,"wh":W}}`
    function recordMint(uint32 system, uint32 day, uint64 wh) internal pure returns (bytes memory) {
        return bytes(
            string.concat('{"record_mint":{"system":', _uint(system), ',"day":', _uint(day), ',"wh":', _uint(wh), "}}")
        );
    }

    /// `{"retire":{"retirement_id":N,"system":S,"day":D,"wh":W,"holder":"0x…"}}`
    function retire(uint64 id, uint32 system, uint32 day, uint64 wh, address holder)
        internal
        pure
        returns (bytes memory)
    {
        return bytes(
            string.concat(
                '{"retire":{"retirement_id":',
                _uint(id),
                ',"system":',
                _uint(system),
                ',"day":',
                _uint(day),
                ',"wh":',
                _uint(wh),
                ',"holder":"',
                lowerHex(holder),
                '"}}'
            )
        );
    }

    /// `0x` followed by the 40 hex digits of `a`, lowercase: the only holder form the registry accepts.
    function lowerHex(address a) internal pure returns (string memory) {
        bytes20 raw = bytes20(a);
        bytes memory out = new bytes(42);
        out[0] = "0";
        out[1] = "x";
        for (uint256 i; i < 20; ++i) {
            uint8 b = uint8(raw[i]);
            out[2 + 2 * i] = _nibble(b >> 4);
            out[3 + 2 * i] = _nibble(b & 0x0f);
        }
        return string(out);
    }

    /// Decimal digits of `v`, no sign, no leading zero (`0` for zero). At most 20 digits for a uint64.
    function _uint(uint256 v) private pure returns (string memory) {
        bytes memory buf = new bytes(20);
        uint256 at = 20;
        do {
            // casting to uint8 is safe because v % 10 is below 10
            // forge-lint: disable-next-line(unsafe-typecast)
            buf[--at] = bytes1(uint8(48 + v % 10));
            v /= 10;
        } while (v != 0);
        bytes memory out = new bytes(20 - at);
        for (uint256 k; k < out.length; ++k) {
            out[k] = buf[at + k];
        }
        return string(out);
    }

    function _nibble(uint8 n) private pure returns (bytes1) {
        return n < 10 ? bytes1(n + 48) : bytes1(n + 87);
    }
}
