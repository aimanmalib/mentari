// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {QoreTest} from "../mocks/QoreTest.sol";
import {MockRegistryBridge} from "../mocks/MockRegistryBridge.sol";
import {MockPqcSeeded} from "../mocks/MockPqcSeeded.sol";
import {MentariV2} from "../../src/MentariV2.sol";
import {MentariV2Core} from "../../src/MentariV2Core.sol";
import {QoreChainHybridHolderGuard} from "asset-kit/guard/QoreChainHybridHolderGuard.sol";

/// Shared set-up for the MentariV2 tests: post-quantum mocks, the registry mock behind the bridge address, keys for the
/// registrar, one meter, the producer and two holders, and the clock on a fixed UTC day.
abstract contract MentariV2Base is QoreTest {
    /// The predicted instantiate2 address of mentari-registry (decision 0047).
    string internal constant REGISTRY = "qor1gvwqmvy3ceernegpdj0vv55mrdalr0fwp79n5ypd9kwvzhnfgr0q4c89ud";
    uint256 internal constant REGISTRAR_KEY = 1;
    uint256 internal constant METER_KEY = 2;
    uint256 internal constant PRODUCER_KEY = 3;
    uint256 internal constant ALICE_KEY = 4;
    uint256 internal constant BOB_KEY = 5;
    uint32 internal constant TODAY = 20_000;
    uint32 internal constant FIRST_DAY = TODAY - 10;
    uint32 internal constant SYSTEM = 1;
    uint32 internal constant CAPACITY_W = 5000;
    uint16 internal constant SUN_X10 = 80;
    /// 5000 W for 8.0 hours.
    uint64 internal constant MAX_WH = 40_000;

    address internal registrar = makeAddr("registrar");
    address internal meter = makeAddr("meter");
    address internal producer = makeAddr("producer");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal nobody = makeAddr("nobody");
    /// The Native chain id holders sign messages for.
    string internal constant NATIVE_CHAIN = "qorechain-diana";
    MentariV2 internal v2;
    QoreChainHybridHolderGuard internal guard;
    MockRegistryBridge internal reg = MockRegistryBridge(BRIDGE_ADDR);

    function setUp() public virtual {
        _installMocks();
        vm.etch(BRIDGE_ADDR, address(new MockRegistryBridge()).code);
        address pqc = address(new MockPqcSeeded());
        vm.etch(VERIFY_ADDR, pqc.code);
        vm.etch(KEYS_ADDR, pqc.code);
        _seedKey(registrar, REGISTRAR_KEY);
        _seedKey(meter, METER_KEY);
        _seedKey(producer, PRODUCER_KEY);
        _seedKey(alice, ALICE_KEY);
        _seedKey(bob, BOB_KEY);
        vm.warp(uint256(TODAY) * 1 days + 3600);
        // The asset-kit guard as Mentari deploys it: ownership renounced, so no account can be exempted.
        guard = new QoreChainHybridHolderGuard(address(this));
        guard.renounceOwnership();
        v2 = new MentariV2(registrar, guard, NATIVE_CHAIN, REGISTRY, SUN_X10);
        reg.setup(REGISTRY, address(v2));
    }

    /// A registered, possession-proven ML-DSA-87 key for `account`, the same bytes as `_pubkey(seed)`.
    function _seedKey(address account, uint256 seed) internal {
        MockPqcSeeded(KEYS_ADDR).setSeededKey(account, seed);
    }

    function _register() internal {
        bytes memory m = v2.registerMessage(SYSTEM, meter, producer, CAPACITY_W, FIRST_DAY);
        v2.registerSystem(SYSTEM, meter, producer, CAPACITY_W, FIRST_DAY, _sign(REGISTRAR_KEY, m));
    }

    function _attest(uint32 day, uint64 wh) internal {
        v2.attest(SYSTEM, day, wh, _sign(METER_KEY, v2.attestMessage(SYSTEM, day, wh)));
    }

    function _deadline() internal view returns (uint64) {
        return uint64(block.timestamp + 600);
    }

    function _transfer(uint256 fromKey, address from, address to, uint256 wh) internal {
        uint64 d = _deadline();
        v2.transfer(from, to, wh, d, _sign(fromKey, v2.transferMessage(from, to, wh, d)));
    }

    function _claim(address holder, uint32 day, uint64 wh) internal view returns (MentariV2Core.Claim memory) {
        return MentariV2Core.Claim({holder: holder, system: SYSTEM, day: day, wh: wh, deadline: _deadline()});
    }

    function _retireSig(uint256 seed, MentariV2Core.Claim memory c, string memory memo)
        internal
        view
        returns (bytes memory)
    {
        return _sign(seed, v2.retireMessage(c, memo));
    }

    /// Registers the system, mints `whPerDay` for each of `days` finished days ending yesterday, and moves `toAlice` to
    /// alice. Returns the first day minted.
    function _fund(uint32 days_, uint64 whPerDay, uint256 toAlice) internal returns (uint32 first) {
        _register();
        first = TODAY - days_;
        for (uint32 d = first; d < TODAY; ++d) {
            _attest(d, whPerDay);
        }
        if (toAlice > 0) _transfer(PRODUCER_KEY, producer, alice, toAlice);
    }
}
