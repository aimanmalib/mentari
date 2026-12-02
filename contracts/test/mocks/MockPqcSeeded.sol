// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

/// @title MockPqcSeeded
/// @notice Like MockPqc, but a key set with `setSeededKey` is rebuilt from its seed on every read (81 hashes) instead of
/// being read from 81 storage slots. The asset-kit guard calls `pqcKeyStatus` with 50,000 gas, which the real
/// precompile (a flat 2,500) never needs but a storage-backed mock would exceed. Keys are the same bytes as
/// `QoreTest._pubkey(seed)`, and signatures follow MockPqc: valid when they start with keccak256(pubkey, message).
contract MockPqcSeeded {
    struct Entry {
        bool registered;
        uint8 algorithmId;
        bool possessionProven;
        bool seeded;
        uint256 seed;
    }

    mapping(address => Entry) internal _entries;
    mapping(address => bytes) internal _explicit;

    function setSeededKey(address account, uint256 seed) external {
        _entries[account] = Entry(true, 1, true, true, seed);
    }

    function setKey(address account, bool registered, uint8 algorithmId, bytes calldata key, bool proven) external {
        _entries[account] = Entry(registered, algorithmId, proven, false, 0);
        _explicit[account] = key;
    }

    function pqcKeyStatus(address account) external view returns (bool, uint8, bytes memory, bool) {
        Entry memory e = _entries[account];
        return (e.registered, e.algorithmId, e.seeded ? seededKey(e.seed) : _explicit[account], e.possessionProven);
    }

    function pqcVerify(bytes calldata key, bytes calldata signature, bytes calldata message)
        external
        pure
        returns (bool)
    {
        if (key.length != 2592 || signature.length != 4627) return false;
        return bytes32(signature[:32]) == keccak256(abi.encode(key, message));
    }

    function sign(bytes memory key, bytes memory message) external pure returns (bytes memory sig) {
        sig = new bytes(4627);
        bytes32 h = keccak256(abi.encode(key, message));
        assembly {
            mstore(add(sig, 32), h)
        }
    }

    /// The 2,592-byte key for `seed`: word i is keccak256(abi.encode(seed, 32 * i)).
    function seededKey(uint256 seed) public pure returns (bytes memory k) {
        k = new bytes(2592);
        for (uint256 i; i < 2592; i += 32) {
            bytes32 w = keccak256(abi.encode(seed, i));
            assembly {
                mstore(add(add(k, 32), i), w)
            }
        }
    }
}
