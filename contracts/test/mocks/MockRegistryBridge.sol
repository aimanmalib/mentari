// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

/// @title MockRegistryBridge
/// @notice Test stand-in for the CrossVM bridge at 0x…0901 with Mentari's Native `mentari-registry` behind it. Install
/// it with `vm.etch`, then configure it through the same address. It follows the Rust contract
/// (`native/contracts/mentari-registry/src/lib.rs`) rule for rule and reply for reply:
/// - only the allowlisted target is reached, only VM 1, no value;
/// - only the bound controller writes;
/// - `{"record_mint":{"system":S,"day":D,"wh":W}}`: a vintage is minted once, W > 0;
///   reply `{"system":S,"day":D,"minted":W}`;
/// - `{"retire":{"retirement_id":N,"system":S,"day":D,"wh":W,"holder":"0x…"}}`: N unused and next in order, W > 0,
///   the vintage exists and has at least W left, the holder is a lowercase 0x address;
///   reply `{"id":N,"system":S,"day":D,"wh":W,"remaining":R}`;
/// - anything else is refused. Refusals revert with the Rust error text.
/// It parses exactly the field order MentariV2's `RegistryMsg` writes, which is also the order the Rust test pins.
contract MockRegistryBridge {
    struct Vintage {
        uint64 minted;
        uint64 retired;
    }

    string public target;
    address public controller;
    bool public replyOverride;
    bytes public overrideReply;

    uint64 public totalMinted;
    uint64 public totalRetired;
    uint64 public retirements;
    mapping(uint32 => mapping(uint32 => Vintage)) public vintages;
    mapping(uint64 => bool) public used;
    mapping(uint64 => address) public holderOf;

    function setup(string calldata target_, address controller_) external {
        target = target_;
        controller = controller_;
    }

    /// Replace every successful reply with `reply` (to test what MentariV2 does with a wrong id).
    function setOverrideReply(bytes calldata reply) external {
        replyOverride = true;
        overrideReply = reply;
    }

    /// Record a vintage directly, as if minted by an earlier call, to make the registry refuse a duplicate.
    function preMint(uint32 system, uint32 day, uint64 wh) external {
        vintages[system][day].minted = wh;
        totalMinted += wh;
    }

    function executeCrossVMCall(uint8 vmId, string calldata t, bytes calldata payload)
        external
        payable
        returns (bytes memory reply)
    {
        require(msg.value == 0, "REFUSED by the bridge: value is not accepted");
        require(vmId == 1, "REFUSED by the bridge: unknown target VM");
        require(keccak256(bytes(t)) == keccak256(bytes(target)), "REFUSED by the bridge: target is not allowlisted");
        require(msg.sender == controller, "only the controller (the MentariV2 contract) can write to the registry");
        if (_startsWith(payload, '{"record_mint":{"system":')) reply = _recordMint(payload);
        else if (_startsWith(payload, '{"retire":{"retirement_id":')) reply = _retire(payload);
        else revert("unknown message");
        if (replyOverride) reply = overrideReply;
    }

    function _recordMint(bytes calldata p) private returns (bytes memory) {
        uint256 i = _lit(p, 0, '{"record_mint":{"system":');
        uint256 system;
        uint256 day;
        uint256 wh;
        (system, i) = _num(p, i);
        i = _lit(p, i, ',"day":');
        (day, i) = _num(p, i);
        i = _lit(p, i, ',"wh":');
        (wh, i) = _num(p, i);
        i = _lit(p, i, "}}");
        require(i == p.length, "unknown message");
        require(wh > 0, "amount must be above zero");
        Vintage storage v = vintages[uint32(system)][uint32(day)];
        require(v.minted == 0, "vintage was already minted");
        v.minted = uint64(wh);
        totalMinted += uint64(wh);
        return bytes(string.concat('{"system":', _dec(system), ',"day":', _dec(day), ',"minted":', _dec(wh), "}"));
    }

    function _retire(bytes calldata p) private returns (bytes memory) {
        uint256 i = _lit(p, 0, '{"retire":{"retirement_id":');
        uint256 id;
        uint256 system;
        uint256 day;
        uint256 wh;
        (id, i) = _num(p, i);
        i = _lit(p, i, ',"system":');
        (system, i) = _num(p, i);
        i = _lit(p, i, ',"day":');
        (day, i) = _num(p, i);
        i = _lit(p, i, ',"wh":');
        (wh, i) = _num(p, i);
        i = _lit(p, i, ',"holder":"');
        require(p.length >= i + 42 + 3, "unknown message");
        bytes calldata holder = p[i:i + 42];
        i = _lit(p, i + 42, '"}}');
        require(i == p.length, "unknown message");
        require(wh > 0, "amount must be above zero");
        require(_isLowerAddress(holder), "holder must be a lowercase 0x EVM address");
        require(!used[uint64(id)], "retirement was already recorded");
        require(id == retirements + 1, "retirement is out of order");
        Vintage storage v = vintages[uint32(system)][uint32(day)];
        require(v.minted > 0, "vintage was never minted");
        uint64 remaining = v.minted - v.retired;
        require(wh <= remaining, "vintage has less left to retire than asked");
        v.retired += uint64(wh);
        totalRetired += uint64(wh);
        retirements = uint64(id);
        used[uint64(id)] = true;
        holderOf[uint64(id)] = _parseAddress(holder);
        return bytes(
            string.concat(
                '{"id":',
                _dec(id),
                ',"system":',
                _dec(system),
                ',"day":',
                _dec(day),
                ',"wh":',
                _dec(wh),
                ',"remaining":',
                _dec(remaining - wh),
                "}"
            )
        );
    }

    function _startsWith(bytes calldata p, bytes memory head) private pure returns (bool) {
        return p.length >= head.length && keccak256(p[:head.length]) == keccak256(head);
    }

    function _lit(bytes calldata p, uint256 i, bytes memory lit) private pure returns (uint256) {
        require(p.length >= i + lit.length && keccak256(p[i:i + lit.length]) == keccak256(lit), "unknown message");
        return i + lit.length;
    }

    /// Plain decimal digits, no leading zero, at most 20 digits.
    function _num(bytes calldata p, uint256 i) private pure returns (uint256 v, uint256 j) {
        j = i;
        while (j < p.length && p[j] >= "0" && p[j] <= "9") {
            v = v * 10 + (uint8(p[j]) - 48);
            ++j;
        }
        require(j > i && j - i <= 20 && (p[i] != "0" || j - i == 1), "unknown message");
    }

    function _isLowerAddress(bytes calldata h) private pure returns (bool) {
        if (h[0] != "0" || h[1] != "x") return false;
        for (uint256 k = 2; k < 42; ++k) {
            bytes1 c = h[k];
            if (!((c >= "0" && c <= "9") || (c >= "a" && c <= "f"))) return false;
        }
        return true;
    }

    function _parseAddress(bytes calldata h) private pure returns (address) {
        uint160 v;
        for (uint256 k = 2; k < 42; ++k) {
            uint8 c = uint8(h[k]);
            v = v * 16 + (c <= 57 ? c - 48 : c - 87);
        }
        return address(v);
    }

    function _dec(uint256 v) private pure returns (string memory s) {
        if (v == 0) return "0";
        for (; v != 0; v /= 10) {
            s = string.concat(string(abi.encodePacked(bytes1(uint8(48 + v % 10)))), s);
        }
    }
}
