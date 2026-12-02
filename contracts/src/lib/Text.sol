// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

/// @title Text
/// @notice Decimal numbers and lowercase `0x` addresses as text, for the plain-text messages holders sign and for the
/// JSON MentariV2 sends to the Native lane.
library Text {
    /// Decimal digits of `v`, no sign, no leading zero (`0` for zero).
    function dec(uint256 v) internal pure returns (string memory) {
        bytes memory buf = new bytes(78);
        uint256 at = 78;
        do {
            // casting to uint8 is safe because v % 10 is below 10
            // forge-lint: disable-next-line(unsafe-typecast)
            buf[--at] = bytes1(uint8(48 + v % 10));
            v /= 10;
        } while (v != 0);
        bytes memory out = new bytes(78 - at);
        for (uint256 k; k < out.length; ++k) {
            out[k] = buf[at + k];
        }
        return string(out);
    }

    /// `0x` followed by the 40 hex digits of `a`, lowercase.
    function hexAddress(address a) internal pure returns (string memory) {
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

    function _nibble(uint8 n) private pure returns (bytes1) {
        return n < 10 ? bytes1(n + 48) : bytes1(n + 87);
    }
}
