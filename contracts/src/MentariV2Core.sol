// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {IHolderEligibility} from "asset-kit/interfaces/IHolderEligibility.sol";
import {Pqc} from "./lib/Pqc.sol";
import {ReceiptNote} from "./lib/ReceiptNote.sol";
import {Text} from "./lib/Text.sol";

/// @title MentariV2Core
/// @notice Solar energy certificates, version 2: what both v2 deployments share. One unit (MTR2) is one watt-hour of
/// one vintage (one system's output on one UTC day). A meter signs each day's reading with its ML-DSA-87 key and the
/// reading is minted to the system's producer. Retiring and transferring are authorised by the holder's ML-DSA-87
/// signature over a plain-text message in QoreSign's message format (`"qorechain-msg-v1|" + chain id + "|" + text`,
/// the bytes QoreX shows and signs), checked with `pqcVerify` against the key the holder registered on chain, with a
/// nonce and a deadline. `msg.sender` is never the authority: anyone may relay a signed claim, and a classical key
/// alone cannot move or retire anything. Who may hold certificates is decided by an asset-kit
/// `QoreChainHybridHolderGuard` (a registered ML-DSA-87 key with proof of possession).
/// @dev The two deployments differ only in where the Native side lives (decision 0047):
/// `MentariV2` writes to Mentari's own `mentari-registry`, which refuses to over-retire a vintage;
/// `MentariV2Receipts` writes to the shared `qday-receipts` book and refuses over-retirement itself.
/// No owner, no pause, no upgrade, no allowances, no value.
abstract contract MentariV2Core {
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

    struct Vintage {
        uint64 minted;
        uint64 retired;
    }

    string public constant name = "Mentari Solar Watt-hour v2";
    string public constant symbol = "MTR2";
    uint8 public constant decimals = 0;
    /// QoreSign's domain for off-chain messages; the chain id and a `|` follow it.
    string public constant MESSAGE_DOMAIN = "qorechain-msg-v1|";
    /// Upper bound for `maxSunHoursX10`: 24 hours of full sun.
    uint16 public constant MAX_SUN_HOURS_X10_LIMIT = 240;
    /// A signed retirement or transfer may be valid for at most this long.
    uint64 public constant MAX_VALIDITY = 1 days;

    /// The account whose ML-DSA-87 key signs system registrations.
    address public immutable registrar;
    /// Decides who may hold certificates: an asset-kit QoreChainHybridHolderGuard whose owner renounced ownership.
    IHolderEligibility public immutable guard;
    /// A day's reading may not exceed capacity times this many hours, in tenths of an hour.
    uint16 public immutable maxSunHoursX10;
    /// The Native chain id holders sign messages for (`qorechain-diana` on the testnet).
    string public nativeChainId;
    /// The Native contract (bech32 `qor1…`) retirements are written to.
    string public nativeTarget;

    /// Number of registrations accepted so far; part of the next registration message.
    uint256 public nonce;
    /// Signed retirements and transfers accepted per account; part of that account's next signed message.
    mapping(address => uint256) public nonces;
    uint256 public totalSupply;
    uint256 public minted;
    uint256 public retired;

    mapping(address => uint256) public balanceOf;
    mapping(uint32 => System) internal _systems;
    mapping(uint32 => mapping(uint32 => Vintage)) internal _vintages;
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
    error EmptyText();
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
    error UnknownVintage(uint32 system, uint32 day);
    error Expired(uint64 deadline);
    error DeadlineTooFar(uint64 deadline);
    error BadMemo();
    error UnknownRetirement(uint256 n);
    error Reentrancy();

    modifier nonReentrant() {
        if (_lock != 1) revert Reentrancy();
        _lock = 2;
        _;
        _lock = 1;
    }

    constructor(
        address registrar_,
        IHolderEligibility guard_,
        string memory nativeChainId_,
        string memory nativeTarget_,
        uint16 maxSunHoursX10_
    ) {
        if (registrar_ == address(0) || address(guard_) == address(0)) {
            revert ZeroAddress();
        }
        if (bytes(nativeChainId_).length == 0 || bytes(nativeTarget_).length == 0) revert EmptyText();
        if (maxSunHoursX10_ == 0 || maxSunHoursX10_ > MAX_SUN_HOURS_X10_LIMIT) {
            revert BadMaxSunHours(maxSunHoursX10_);
        }
        registrar = registrar_;
        guard = guard_;
        nativeChainId = nativeChainId_;
        nativeTarget = nativeTarget_;
        maxSunHoursX10 = maxSunHoursX10_;
    }

    /// The Native side of a mint (a registry record, or nothing).
    function _onMint(uint32 id, uint32 day, uint64 wh) internal virtual;

    /// The Native side of retirement `n`, after the burn; returns the Native receipt id.
    function _onRetire(uint256 n, Claim calldata c, string calldata memo) internal virtual returns (uint64);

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
    /// `attestMessage(id, day, wh)`. Anyone may submit it. Each vintage is minted once.
    function attest(uint32 id, uint32 day, uint64 wh, bytes calldata sig) external nonReentrant {
        System memory s = _systems[id];
        if (s.capacityW == 0) revert UnknownSystem(id);
        uint32 today = currentDay();
        if (day < s.firstDay || day >= today) revert DayOutOfRange(day, s.firstDay, today);
        if (_vintages[id][day].minted != 0) revert AlreadyAttested(id, day);
        uint64 max = maxWh(s.capacityW);
        if (wh == 0 || wh > max) revert WhOutOfRange(wh, max);
        _requireQuantumReady(s.producer);
        Pqc.requireSignature(s.meter, attestMessage(id, day, wh), sig);
        _vintages[id][day].minted = wh;
        minted += wh;
        totalSupply += wh;
        balanceOf[s.producer] += wh;
        emit Transfer(address(0), s.producer, wh);
        emit Attested(id, day, wh, s.producer);
        _onMint(id, day, wh);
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

    /// Burns `c.wh` of `c.holder`'s certificates against vintage (`c.system`, `c.day`) and records the retirement on
    /// the Native lane in the same transaction, signed by the holder's ML-DSA-87 key over `retireMessage(c, memo)`.
    /// Anyone may submit it. The memo is 0 to 40 characters from `[A-Za-z0-9 .:/#-]`.
    function retire(Claim calldata c, string calldata memo, bytes calldata sig)
        external
        nonReentrant
        returns (uint256 n, uint64 receiptId)
    {
        if (c.wh == 0) revert ZeroAmount();
        if (!ReceiptNote.isValidMemo(memo)) revert BadMemo();
        if (_vintages[c.system][c.day].minted == 0) revert UnknownVintage(c.system, c.day);
        _checkDeadline(c.deadline);
        Pqc.requireSignature(c.holder, retireMessage(c, memo), sig);
        ++nonces[c.holder];
        _burnFrom(c.holder, c.wh);
        totalSupply -= c.wh;
        retired += c.wh;
        _vintages[c.system][c.day].retired += c.wh;
        emit Transfer(c.holder, address(0), c.wh);
        n = _retirements.length + 1;
        receiptId = _onRetire(n, c, memo);
        // forge-lint: disable-next-line(unsafe-typecast) seconds since 1970 fit in 64 bits for billions of years
        _retirements.push(Retirement(c.holder, c.system, c.day, c.wh, receiptId, uint64(block.timestamp)));
        // The receipt id is only known after the bridge call, which goes to the bridge precompile under
        // `nonReentrant`, so the event cannot be reordered.
        // forge-lint: disable-next-line(reentrancy-events)
        emit Retired(n, c.holder, c.system, c.day, c.wh, receiptId, memo);
    }

    // ---------------------------------------------------------------- messages

    /// The bytes the registrar signs to register a system (machine key; same layout as v1).
    function registerMessage(uint32 id, address meter, address producer, uint32 capacityW, uint32 firstDay)
        public
        view
        returns (bytes memory)
    {
        return abi.encodePacked(
            "Mentari:register:v1", block.chainid, address(this), nonce, id, meter, producer, capacityW, firstDay
        );
    }

    /// The bytes a meter signs for one day's reading (machine key; same layout as v1).
    function attestMessage(uint32 id, uint32 day, uint64 wh) public view returns (bytes memory) {
        return abi.encodePacked("Mentari:attest:v1", block.chainid, address(this), id, day, wh);
    }

    /// What a holder reads and signs to retire, as plain text.
    function retireText(Claim calldata c, string calldata memo) public view returns (string memory) {
        string memory head = string.concat(_header("retire certificates"), "holder: ", Text.hexAddress(c.holder), "\n");
        string memory body = string.concat(
            "nonce: ", Text.dec(nonces[c.holder]), "\nvintage: system ", Text.dec(c.system), ", day ", Text.dec(c.day)
        );
        return string.concat(
            head, body, "\nwatt-hours: ", Text.dec(c.wh), "\nmemo: ", memo, "\nvalid until: ", Text.dec(c.deadline)
        );
    }

    /// What `from` reads and signs to move certificates, as plain text.
    function transferText(address from, address to, uint256 wh, uint64 deadline) public view returns (string memory) {
        string memory head = string.concat(_header("transfer certificates"), "from: ", Text.hexAddress(from), "\n");
        return string.concat(
            head,
            "nonce: ",
            Text.dec(nonces[from]),
            "\nto: ",
            Text.hexAddress(to),
            "\nwatt-hours: ",
            Text.dec(wh),
            "\nvalid until: ",
            Text.dec(deadline)
        );
    }

    /// The bytes the holder's ML-DSA-87 key signs for `retire(c, memo, sig)`: QoreSign's message bytes of `retireText`.
    function retireMessage(Claim calldata c, string calldata memo) public view returns (bytes memory) {
        return _qoreSignBytes(retireText(c, memo));
    }

    /// The bytes `from`'s ML-DSA-87 key signs for `transfer`: QoreSign's message bytes of `transferText`.
    function transferMessage(address from, address to, uint256 wh, uint64 deadline) public view returns (bytes memory) {
        return _qoreSignBytes(transferText(from, to, wh, deadline));
    }

    // ---------------------------------------------------------------- views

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
        return _vintages[id][day].minted != 0;
    }

    /// Watt-hours minted for vintage (`id`, `day`), and retired against it through this contract.
    function vintage(uint32 id, uint32 day) external view returns (Vintage memory) {
        return _vintages[id][day];
    }

    /// Retirement number `n`, counting from 1.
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

    /// True when the guard says `account` may hold certificates.
    function isQuantumReady(address account) external view returns (bool) {
        return guard.isEligible(account);
    }

    // ---------------------------------------------------------------- internal

    function _header(string memory action) private view returns (string memory) {
        return string.concat(
            "Mentari v2: ",
            action,
            "\ncontract: ",
            Text.hexAddress(address(this)),
            "\nevm chain: ",
            Text.dec(block.chainid),
            "\n"
        );
    }

    function _qoreSignBytes(string memory text) private view returns (bytes memory) {
        return bytes(string.concat(MESSAGE_DOMAIN, nativeChainId, "|", text));
    }

    function _requireQuantumReady(address account) private view {
        if (!guard.isEligible(account)) revert NotQuantumReady(account);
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
