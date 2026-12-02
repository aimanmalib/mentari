// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {QoreTest} from "../mocks/QoreTest.sol";
import {MockCrossVmBridge} from "../mocks/MockCrossVmBridge.sol";
import {MockPqcSeeded} from "../mocks/MockPqcSeeded.sol";
import {MentariV2Core} from "../../src/MentariV2Core.sol";
import {MentariV2Receipts} from "../../src/MentariV2Receipts.sol";
import {CrossVm} from "../../src/lib/CrossVm.sol";
import {Pqc} from "../../src/lib/Pqc.sol";
import {QoreChainHybridHolderGuard} from "asset-kit/guard/QoreChainHybridHolderGuard.sol";

/// MentariV2Receipts: the signed v2 flow on the shared receipts book, which only records. Over-retirement is refused
/// on the EVM lane, each retirement writes one MTR2 note, and a refusal anywhere undoes the burn.
contract MentariV2ReceiptsTest is QoreTest {
    uint256 internal constant REGISTRAR_KEY = 1;
    uint256 internal constant METER_KEY = 2;
    uint256 internal constant PRODUCER_KEY = 3;
    uint256 internal constant ALICE_KEY = 4;
    uint32 internal constant TODAY = 20_000;
    uint32 internal constant SYSTEM = 1;
    string internal constant NATIVE_CHAIN = "qorechain-diana";

    address internal registrar = makeAddr("registrar");
    address internal meter = makeAddr("meter");
    address internal producer = makeAddr("producer");
    address internal alice = makeAddr("alice");
    QoreChainHybridHolderGuard internal guard;
    MentariV2Receipts internal v2;

    function setUp() public {
        _installMocks(); // MockCrossVmBridge with the receipts book allowed
        address pqc = address(new MockPqcSeeded());
        vm.etch(VERIFY_ADDR, pqc.code);
        vm.etch(KEYS_ADDR, pqc.code);
        MockPqcSeeded(KEYS_ADDR).setSeededKey(registrar, REGISTRAR_KEY);
        MockPqcSeeded(KEYS_ADDR).setSeededKey(meter, METER_KEY);
        MockPqcSeeded(KEYS_ADDR).setSeededKey(producer, PRODUCER_KEY);
        MockPqcSeeded(KEYS_ADDR).setSeededKey(alice, ALICE_KEY);
        vm.warp(uint256(TODAY) * 1 days + 3600);
        guard = new QoreChainHybridHolderGuard(address(this));
        guard.renounceOwnership();
        v2 = new MentariV2Receipts(registrar, guard, NATIVE_CHAIN, RECEIPTS, 80);
        bytes memory m = v2.registerMessage(SYSTEM, meter, producer, 5000, TODAY - 10);
        v2.registerSystem(SYSTEM, meter, producer, 5000, TODAY - 10, _sign(REGISTRAR_KEY, m));
        _attest(TODAY - 2, 1000);
        _attest(TODAY - 1, 1000);
        uint64 d = uint64(block.timestamp + 600);
        v2.transfer(producer, alice, 1500, d, _sign(PRODUCER_KEY, v2.transferMessage(producer, alice, 1500, d)));
    }

    function _attest(uint32 day, uint64 wh) internal {
        v2.attest(SYSTEM, day, wh, _sign(METER_KEY, v2.attestMessage(SYSTEM, day, wh)));
    }

    function _claim(uint32 day, uint64 wh) internal view returns (MentariV2Core.Claim memory) {
        return
            MentariV2Core.Claim({
                holder: alice, system: SYSTEM, day: day, wh: wh, deadline: uint64(block.timestamp + 600)
            });
    }

    function test_attestWritesNothingToTheBook() public view {
        assertEq(bridge.count(), 0);
        assertEq(v2.vintage(SYSTEM, TODAY - 1).minted, 1000);
    }

    function test_signedRetireWritesOneNote() public {
        MentariV2Core.Claim memory c = _claim(TODAY - 2, 600);
        bytes memory sig = _sign(ALICE_KEY, v2.retireMessage(c, "Q-Day ready"));
        (uint256 n, uint64 id) = v2.retire(c, "Q-Day ready", sig);
        assertEq(n, 1);
        assertEq(id, 1);
        assertEq(v2.lastReceiptId(), 1);
        MockCrossVmBridge.Receipt memory r = bridge.receipt(1);
        assertEq(r.sender, address(v2));
        assertEq(
            r.note, string.concat("MTR2 n=1 v=1/19998 wh=600 by=", vm.toLowercase(vm.toString(alice)), " m=Q-Day ready")
        );
        assertEq(v2.vintage(SYSTEM, TODAY - 2).retired, 600);
        assertEq(v2.balanceOf(alice), 900);
    }

    /// The book cannot refuse an over-retirement, so this contract does, and nothing reaches the book.
    function test_overRetiringAVintageIsRefusedHere() public {
        MentariV2Core.Claim memory c = _claim(TODAY - 2, 1001);
        bytes memory sig = _sign(ALICE_KEY, v2.retireMessage(c, ""));
        vm.expectRevert(
            abi.encodeWithSelector(
                MentariV2Receipts.VintageExhausted.selector, SYSTEM, TODAY - 2, uint64(1000), uint64(1001)
            )
        );
        v2.retire(c, "", sig);
        assertEq(v2.balanceOf(alice), 1500);
        assertEq(bridge.count(), 0);
        assertEq(v2.nonces(alice), 0);
    }

    function test_aBookRefusalUndoesTheBurn() public {
        bridge.setMode(MockCrossVmBridge.Mode.TargetRefuses);
        MentariV2Core.Claim memory c = _claim(TODAY - 1, 100);
        bytes memory sig = _sign(ALICE_KEY, v2.retireMessage(c, ""));
        vm.expectRevert(
            abi.encodeWithSelector(
                CrossVm.BridgeCallFailed.selector,
                abi.encodeWithSignature("Error(string)", "refused by the Native contract")
            )
        );
        v2.retire(c, "", sig);
        assertEq(v2.balanceOf(alice), 1500);
        assertEq(v2.vintage(SYSTEM, TODAY - 1).retired, 0);
    }

    function test_receiptIdsMustIncrease() public {
        MentariV2Core.Claim memory c = _claim(TODAY - 1, 100);
        v2.retire(c, "", _sign(ALICE_KEY, v2.retireMessage(c, "")));
        bridge.setCustomReply('{"id":1}');
        c = _claim(TODAY - 1, 100);
        bytes memory sig = _sign(ALICE_KEY, v2.retireMessage(c, ""));
        vm.expectRevert(abi.encodeWithSelector(MentariV2Receipts.ReceiptIdNotIncreasing.selector, uint64(1), uint64(1)));
        v2.retire(c, "", sig);
    }

    function test_onlyTheHoldersKeyRetires() public {
        MentariV2Core.Claim memory c = _claim(TODAY - 1, 100);
        bytes memory forged = _sign(PRODUCER_KEY, v2.retireMessage(c, ""));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Pqc.BadSignature.selector, alice));
        v2.retire(c, "", forged);
    }

    /// The exact bytes a holder signs: QoreSign's message format around a plain-text claim that QoreX can show.
    function test_retireMessageIsQoreSignPlainText() public view {
        MentariV2Core.Claim memory c = _claim(TODAY - 2, 600);
        string memory expected = string.concat(
            "qorechain-msg-v1|qorechain-diana|Mentari v2: retire certificates\ncontract: ",
            vm.toLowercase(vm.toString(address(v2))),
            "\nevm chain: 31337\nholder: ",
            vm.toLowercase(vm.toString(alice)),
            "\nnonce: 0\nvintage: system 1, day 19998\nwatt-hours: 600\nmemo: Q-Day ready\nvalid until: ",
            vm.toString(uint256(c.deadline))
        );
        assertEq(string(v2.retireMessage(c, "Q-Day ready")), expected);
        assertEq(v2.retireText(c, "Q-Day ready"), _strip(expected));
    }

    function _strip(string memory full) internal pure returns (string memory) {
        bytes memory b = bytes(full);
        bytes memory head = bytes("qorechain-msg-v1|qorechain-diana|");
        bytes memory out = new bytes(b.length - head.length);
        for (uint256 i; i < out.length; ++i) {
            out[i] = b[head.length + i];
        }
        return string(out);
    }

    function test_holdersAreDecidedByTheGuard() public {
        address stranger = makeAddr("stranger");
        assertFalse(v2.isQuantumReady(stranger));
        assertTrue(v2.isQuantumReady(alice));
        uint64 d = uint64(block.timestamp + 600);
        bytes memory sig = _sign(ALICE_KEY, v2.transferMessage(alice, stranger, 1, d));
        vm.expectRevert(abi.encodeWithSelector(MentariV2Core.NotQuantumReady.selector, stranger));
        v2.transfer(alice, stranger, 1, d, sig);
        // Nobody can exempt the stranger: the guard has no owner.
        vm.expectRevert();
        guard.setExempt(stranger, true, "try");
    }
}
