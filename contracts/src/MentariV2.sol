// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {CrossVm} from "./lib/CrossVm.sol";
import {Pqc} from "./lib/Pqc.sol";
import {ReceiptNote} from "./lib/ReceiptNote.sol";
import {ReceiptReply} from "./lib/ReceiptReply.sol";
import {RegistryMsg} from "./lib/RegistryMsg.sol";

/// @title MentariV2
/// @notice Solar energy certificates, version 2. One unit (MTR2) is one watt-hour. A meter signs each day's reading with
/// its ML-DSA-87 key and the reading is minted to the system's producer; in the same transaction the vintage (system,
/// day) is recorded in Mentari's own Native contract, `mentari-registry`, through the CrossVM bridge. Retiring names
/// the vintage it claims: the certificates are burned here and the registry, on the Native lane, refuses any
/// retirement that would take that vintage past what its meter attested. A refusal there reverts everything here.
/// @dev Next to Mentari v1, which is unchanged. No owner, no pause, no upgrade, no allowances, no value. Every action
/// that moves certificates is authorised by an ML-DSA-87 signature checked with `pqcVerify` against the key the
/// account registered on chain, with a per-account nonce and a deadline. `msg.sender` is never the authority, so a
/// classical key alone cannot move or retire anything, whoever submits the transaction.
contract MentariV2 {
    struct System {
        address meter;
        address producer;
        uint32 capacityW;
        uint32 firstDay;
    }

    /// What a holder signs to retire: `wh` of their certificates against vintage (`system`, `day`), valid until
    /// `deadline` (unix seconds).
    struct Claim {
        address holder;
        uint32 system;
        uint32 day;
        uint64 wh;
        uint64 deadline;
    }

    struct Retirement {
        address holder;
        uint32 system;
        uint32 day;
        uint64 wh;
        uint64 receiptId;
        uint64 timestamp;
    }

    string public constant name = "Mentari Solar Watt-hour v2";
    string public constant symbol = "MTR2";
    uint8 public constant decimals = 0;
    /// Upper bound for `maxSunHoursX10`: 24 hours of full sun.
    uint16 public constant MAX_SUN_HOURS_X10_LIMIT = 240;
    /// A signed retirement or transfer may be valid for at most this long.
    uint64 public constant MAX_VALIDITY = 1 days;

    /// The account whose ML-DSA-87 key signs system registrations.
    address public immutable registrar;
    /// A day's reading may not exceed capacity times this many hours, in tenths of an hour.
    uint16 public immutable maxSunHoursX10;
    /// Mentari's Native registry (bech32 `qor1…`, CosmWasm `mentari-registry`).
    string public registry;

    /// Number of registrations accepted so far; part of the next registration message.
    uint256 public nonce;
    /// Signed retirements and transfers accepted per account; part of that account's next signed message.
    mapping(address => uint256) public nonces;
    uint256 public totalSupply;
    uint256 public minted;
    uint256 public retired;

    mapping(address => uint256) public balanceOf;
    mapping(uint32 => System) internal _systems;
    mapping(uint32 => mapping(uint32 => bool)) internal _attested;
    Retirement[] internal _retirements;
    uint256 private _lock = 1;

    event SystemRegistered(
        uint32 indexed id, address indexed meter, address indexed producer, uint32 capacityW, uint32 firstDay
    );
    event Attested(uint32 indexed id, uint32 indexed day, uint64 wh, address indexed producer);
    event Transfer(address indexed from, address indexed to, uint256 value);
    event Retired(
        uint256 indexed n,
        address indexed holder,
        uint32 system,
        uint32 day,
        uint64 wh,
        uint64 indexed receiptId,
        string memo
    );

    error ZeroAddress();
    error EmptyRegistry();
    error BadMaxSunHours(uint16 value);
    error ZeroCapacity();
    error SystemExists(uint32 id);
    error UnknownSystem(uint32 id);
    error NotQuantumReady(address account);
    error DayOutOfRange(uint32 day, uint32 firstDay, uint32 today);
    error AlreadyAttested(uint32 id, uint32 day);
    error WhOutOfRange(uint64 wh, uint64 max);
    error ZeroAmount();
    error InsufficientBalance(uint256 balance, uint256 needed);
    error Expired(uint64 deadline);
    error DeadlineTooFar(uint64 deadline);
    error BadMemo();
    error ReceiptIdMismatch(uint64 id, uint256 expected);
    error UnknownRetirement(uint256 n);
    error Reentrancy();

    modifier nonReentrant() {
        if (_lock != 1) revert Reentrancy();
        _lock = 2;
        _;
        _lock = 1;
    }

    constructor(address registrar_, string memory registry_, uint16 maxSunHoursX10_) {
        if (registrar_ == address(0)) revert ZeroAddress();
        if (bytes(registry_).length == 0) revert EmptyRegistry();
        if (maxSunHoursX10_ == 0 || maxSunHoursX10_ > MAX_SUN_HOURS_X10_LIMIT) {
            revert BadMaxSunHours(maxSunHoursX10_);
        }
        registrar = registrar_;
        registry = registry_;
        maxSunHoursX10 = maxSunHoursX10_;
    }

    // ---------------------------------------------------------------- systems and readings

    /// Registers solar system `id`, signed by the registrar's ML-DSA-87 key over `registerMessage(...)`.
    /// Anyone may submit it. The meter and the producer must both be quantum ready.
    function registerSystem(
        uint32 id,
        address meter,
        address producer,
        uint32 capacityW,
        uint32 firstDay,
        bytes calldata sig
    ) external {
        if (capacityW == 0) revert ZeroCapacity();
        if (_systems[id].capacityW != 0) revert SystemExists(id);
        _requireQuantumReady(meter);
        _requireQuantumReady(producer);
        Pqc.requireSignature(registrar, registerMessage(id, meter, producer, capacityW, firstDay), sig);
        ++nonce;
        _systems[id] = System(meter, producer, capacityW, firstDay);
        emit SystemRegistered(id, meter, producer, capacityW, firstDay);
    }

    /// Mints `wh` to system `id`'s producer for the finished UTC `day`, signed by the system's meter key over
    /// `attestMessage(id, day, wh)`, and records the vintage in the Native registry in the same transaction.
    /// Anyone may submit it. Each day can be attested once, here and in the registry.
    function attest(uint32 id, uint32 day, uint64 wh, bytes calldata sig) external nonReentrant {
        System memory s = _systems[id];
        if (s.capacityW == 0) revert UnknownSystem(id);
        uint32 today = currentDay();
        if (day < s.firstDay || day >= today) revert DayOutOfRange(day, s.firstDay, today);
        if (_attested[id][day]) revert AlreadyAttested(id, day);
        uint64 max = maxWh(s.capacityW);
        if (wh == 0 || wh > max) revert WhOutOfRange(wh, max);
        _requireQuantumReady(s.producer);
        Pqc.requireSignature(s.meter, attestMessage(id, day, wh), sig);
        _attested[id][day] = true;
        minted += wh;
        totalSupply += wh;
        balanceOf[s.producer] += wh;
        emit Transfer(address(0), s.producer, wh);
        emit Attested(id, day, wh, s.producer);
        // The registry refuses a vintage it already holds; its reply only has to exist (CrossVm checks that).
        CrossVm.callNative(registry, RegistryMsg.recordMint(id, day, wh));
    }

    // ---------------------------------------------------------------- certificates

    /// Moves `wh` of `from`'s certificates to `to`, signed by `from`'s ML-DSA-87 key over
    /// `transferMessage(from, to, wh, deadline)`. Anyone may submit it. `to` must be quantum ready.
    function transfer(address from, address to, uint256 wh, uint64 deadline, bytes calldata sig) external {
        if (wh == 0) revert ZeroAmount();
        _requireQuantumReady(to);
        _checkDeadline(deadline);
        Pqc.requireSignature(from, transferMessage(from, to, wh, deadline), sig);
        ++nonces[from];
        _burnFrom(from, wh);
        balanceOf[to] += wh;
        emit Transfer(from, to, wh);
    }

    /// Burns `c.wh` of `c.holder`'s certificates against vintage (`c.system`, `c.day`) and records the retirement in
    /// the Native registry in the same transaction, signed by the holder's ML-DSA-87 key over `retireMessage(c, memo)`.
    /// Anyone may submit it. The registry refuses a vintage it never minted or one with less than `c.wh` left; then
    /// nothing happens here either. The memo is 0 to 40 characters from `[A-Za-z0-9 .:/#-]` and stays on this lane.
    function retire(Claim calldata c, string calldata memo, bytes calldata sig)
        external
        nonReentrant
        returns (uint256 n, uint64 receiptId)
    {
        if (c.wh == 0) revert ZeroAmount();
        if (!ReceiptNote.isValidMemo(memo)) revert BadMemo();
        _checkDeadline(c.deadline);
        Pqc.requireSignature(c.holder, retireMessage(c, memo), sig);
        ++nonces[c.holder];
        (n, receiptId) = _retire(c);
        // The receipt id is only known after the bridge call, which goes to the bridge precompile under
        // `nonReentrant`, so the event cannot be reordered.
        // forge-lint: disable-next-line(reentrancy-events)
        emit Retired(n, c.holder, c.system, c.day, c.wh, receiptId, memo);
    }

    /// Burn, then the registry: its reply id must be this retirement's number.
    function _retire(Claim calldata c) private returns (uint256 n, uint64 receiptId) {
        _burnFrom(c.holder, c.wh);
        totalSupply -= c.wh;
        retired += c.wh;
        emit Transfer(c.holder, address(0), c.wh);
        n = _retirements.length + 1;
        // forge-lint: disable-next-line(unsafe-typecast) one retirement per call cannot reach 2^64
        bytes memory payload = RegistryMsg.retire(uint64(n), c.system, c.day, c.wh, c.holder);
        receiptId = ReceiptReply.readId(CrossVm.callNative(registry, payload));
        if (receiptId != n) revert ReceiptIdMismatch(receiptId, n);
        // forge-lint: disable-next-line(unsafe-typecast) seconds since 1970 fit in 64 bits for billions of years
        _retirements.push(Retirement(c.holder, c.system, c.day, c.wh, receiptId, uint64(block.timestamp)));
    }

    // ---------------------------------------------------------------- views

    /// The bytes the registrar signs to register a system. Same layout as v1; the contract address differs.
    function registerMessage(uint32 id, address meter, address producer, uint32 capacityW, uint32 firstDay)
        public
        view
        returns (bytes memory)
    {
        return abi.encodePacked(
            "Mentari:register:v1", block.chainid, address(this), nonce, id, meter, producer, capacityW, firstDay
        );
    }

    /// The bytes a meter signs for one day's reading. Same layout as v1; the contract address differs.
    function attestMessage(uint32 id, uint32 day, uint64 wh) public view returns (bytes memory) {
        return abi.encodePacked("Mentari:attest:v1", block.chainid, address(this), id, day, wh);
    }

    /// The bytes a holder signs for `retire(c, memo, sig)`. Includes the chain, this contract and the holder's nonce.
    function retireMessage(Claim calldata c, string calldata memo) public view returns (bytes memory) {
        return abi.encodePacked(
            "Mentari:retire:v2",
            block.chainid,
            address(this),
            c.holder,
            nonces[c.holder],
            c.system,
            c.day,
            c.wh,
            keccak256(bytes(memo)),
            c.deadline
        );
    }

    /// The bytes `from` signs to move `wh` to `to` until `deadline` (unix seconds).
    function transferMessage(address from, address to, uint256 wh, uint64 deadline) public view returns (bytes memory) {
        return
            abi.encodePacked("Mentari:transfer:v2", block.chainid, address(this), from, nonces[from], to, wh, deadline);
    }

    /// The current UTC day number (days since 1970-01-01).
    function currentDay() public view returns (uint32) {
        // forge-lint: disable-next-line(unsafe-typecast) 2^32 days is about 11 million years
        return uint32(block.timestamp / 1 days);
    }

    /// The largest reading a system of `capacityW` watts may report for one day.
    function maxWh(uint32 capacityW) public view returns (uint64) {
        return uint64(capacityW) * maxSunHoursX10 / 10;
    }

    function system(uint32 id) external view returns (System memory) {
        System memory s = _systems[id];
        if (s.capacityW == 0) revert UnknownSystem(id);
        return s;
    }

    function attested(uint32 id, uint32 day) external view returns (bool) {
        return _attested[id][day];
    }

    /// Retirement number `n`, counting from 1. Its `receiptId` is the registry's id for it, always equal to `n`.
    function retirement(uint256 n) external view returns (Retirement memory) {
        if (n == 0 || n > _retirements.length) revert UnknownRetirement(n);
        return _retirements[n - 1];
    }

    function retirementsCount() external view returns (uint256) {
        return _retirements.length;
    }

    /// Certificates minted, retired, and still in supply. Minted minus retired always equals supply.
    function totals() external view returns (uint256 minted_, uint256 retired_, uint256 supply) {
        return (minted, retired, totalSupply);
    }

    /// True when `account` has a registered, possession-proven ML-DSA-87 key.
    function isQuantumReady(address account) external view returns (bool) {
        return Pqc.isQuantumReady(account);
    }

    // ---------------------------------------------------------------- internal

    function _requireQuantumReady(address account) private view {
        if (!Pqc.isQuantumReady(account)) revert NotQuantumReady(account);
    }

    /// A validator can move the block time by seconds, not by the minutes that separate a signature from its deadline.
    function _checkDeadline(uint64 deadline) private view {
        // forge-lint: disable-next-line(block-timestamp)
        if (block.timestamp > deadline) revert Expired(deadline);
        // forge-lint: disable-next-line(block-timestamp)
        if (deadline > block.timestamp + MAX_VALIDITY) revert DeadlineTooFar(deadline);
    }

    function _burnFrom(address from, uint256 wh) private {
        uint256 balance = balanceOf[from];
        if (balance < wh) revert InsufficientBalance(balance, wh);
        unchecked {
            balanceOf[from] = balance - wh;
        }
    }
}
