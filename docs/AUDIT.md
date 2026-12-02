# Audit: QCAI stages 1 and 2, and the post-quantum checks

The deployed `Mentari` contract (`0xF5cb2c6048a7CE8c5A7ACcc66eB8efc33942a448`) has not changed since commit `f6c1c20`
(21 November 2026): `git log f6c1c20..HEAD -- contracts/src/Mentari.sol contracts/src/lib/Pqc.sol
contracts/src/lib/CrossVm.sol contracts/src/lib/ReceiptNote.sol contracts/src/lib/ReceiptReply.sol` is empty (the v2
contracts added later live in other files; decision 0047). Every finding below is answered with the code,
the tests that cover it, and a conclusion. QCAI ran twice on the same flattened source. No finding needed a contract
change; six new regression tests pin the behaviour this page relies on where no earlier test named it directly
([`QcaiStage1.t.sol`](../contracts/test/audit/QcaiStage1.t.sol), [`QcaiStage2.t.sol`](../contracts/test/audit/QcaiStage2.t.sol)).

## The report

| What | Value |
| --- | --- |
| Tool | QoreChain QCAI, `dashboard.qorechain.io/audit`, Testnet, setting "Ethereum (EVM/Solidity)" |
| Runs | Stage 1 and stage 2, 2 December 2026 (UTC) |
| Source | Both runs: `forge flatten contracts/src/Mentari.sol` from `git archive` of `f6c1c20`: 628 lines, sha256 `7b843f32e56d0bf4…` |
| Stage 1 | Security score **82**, risk MEDIUM, quantum safe "Not scored" (the EVM setting does not score it), 6 findings: [PDF](audit/qcai-stage1-2026-12-02.pdf) |
| Stage 2 | Security score **78**, risk MEDIUM, quantum safe "Not scored", 6 findings: [PDF](audit/qcai-stage2-2026-12-02.pdf) |

The score moved from 82 to 78 with no change to the source: the two runs worded the same five findings differently and
stage 2 replaced "unbounded storage growth" with "unbounded loop in ReceiptReply". Both are answered below.

## Stage 1 findings

| # | QCAI finding | Severity | Conclusion |
| --- | --- | --- | --- |
| 1 | Reentrancy in `retire` through `CrossVm.callNative` | HIGH | Not exploitable: guarded and tested |
| 2 | Unchecked return values from the CrossVM call | HIGH | False positive: every byte of the reply is checked |
| 3 | Missing access control on `registerSystem` and `attest` | MEDIUM | By design: the roles are ML-DSA-87 keys, not `msg.sender` |
| 4 | Overflow in `maxWh` | LOW | False positive: the largest product is below 2^40 |
| 5 | Front-running in the retirement process | MEDIUM | Nothing to gain: no value is priced by order |
| 6 | Unbounded growth of `_retirements` | LOW | No loop reads the list; every read is one slot |

### 1. Reentrancy in `retire` (HIGH)

- Code: `retire` carries `nonReentrant` ([`Mentari.sol:157`](../contracts/src/Mentari.sol), modifier at
  [`Mentari.sol:82-87`](../contracts/src/Mentari.sol)). The burn, `totalSupply` and `retired` are written before the bridge
  call; the receipt id, the retirement record and the event after it. The bridge is the precompile at `0x…0901`
  ([`CrossVm.sol:11`](../contracts/src/lib/CrossVm.sol)) and the only Native target is the fixed `receiptsBook` set in the
  constructor; the chain's `bridge_allowed_targets` allowlist refuses any other (case D in the proof table).
- Tests: `test_retireCannotBeReenteredFromTheBridge` (a bridge that calls `retire` again gets `Reentrancy`, and alice's
  balance stays 1000); invariants `invariant_retirementsMatchReceipts` and `invariant_receiptIdsUniqueAndIncreasing`.
- Conclusion: the reentrant path QCAI describes reverts. No contract change.

### 2. Unchecked return values from the CrossVM call (HIGH)

- Code: [`CrossVm.callNative`](../contracts/src/lib/CrossVm.sol) reverts on `!ok` (`BridgeCallFailed`), on an empty reply
  (`BridgeNotActive`), and on an ABI wrapper whose length does not fit (`BridgeReplyMalformed`).
  [`ReceiptReply.readId`](../contracts/src/lib/ReceiptReply.sol) then checks the whole reply as JSON before it trusts the
  id: one object, `id` exactly once at the top level, a plain integer from 1 to 2^64−1, nesting capped at 8. `retire` also
  refuses an id that does not increase (`ReceiptIdNotIncreasing`, [`Mentari.sol:172`](../contracts/src/Mentari.sol)).
- Tests: `test_unwrapRejectsLengthPastTheData`, `test_unwrapRejectsMissingPadding`, `testFuzz_unwrapRoundTrips`,
  `test_noCodeAtTheBridgeMeansNotActive`, `test_emptyReplyModeMeansNotActive`, `test_refusesMalformedReplies`,
  `testFuzz_truncatedReplyIsRefused`, `testFuzz_trailingByteIsRefused`, `testFuzz_arbitraryBytesOnlyFailWithBadReply`,
  `test_unreadableReplyUndoesTheBurn`, `testFuzz_badReplyRollsBackTheBurn`, `test_retireRejectsAReceiptIdThatDoesNotIncrease`.
- Conclusion: false positive. A malformed reply reverts the whole transaction, including the burn.

### 3. Missing access control on `registerSystem` and `attest` (MEDIUM)

- Code: anyone may submit, but nothing is accepted without the right ML-DSA-87 signature, checked on chain:
  `registerSystem` needs the registrar's key over `registerMessage` (chain id, contract, nonce)
  ([`Mentari.sol:116`](../contracts/src/Mentari.sol)); `attest` needs the system's meter key over `attestMessage`
  ([`Mentari.sol:133`](../contracts/src/Mentari.sol)). This is the point of the design: authority comes from a post-quantum
  key, not from `msg.sender`, which a classical key controls.
- Tests: `test_registerRejectsASignatureByAnotherKey`, `test_registerRejectsAReplayedOldNonce`,
  `test_registerRejectsASignatureForAnotherChain`, `test_registerRejectsASignatureForAnotherContract`,
  `test_attestRejectsASignatureByAnotherKey`, `test_attestRejectsAChangedReading`, `testFuzz_attestSignatureBoundToChainAndContract`,
  `testFuzz_onlyTheMatchingKeySigns`; on testnet, case E (`BadSignature`) and the live
  [Forge a meter reading](https://mentari.sasateguh.com/try#forge) button.
- Conclusion: by design. Adding an owner role would add a classical key that can mint. No contract change.

### 4. Overflow in `maxWh` (LOW)

- Code: `uint64(capacityW) * maxSunHoursX10 / 10` ([`Mentari.sol:208`](../contracts/src/Mentari.sol)). `capacityW` is a
  `uint32` and `maxSunHoursX10` is capped at 240 by the constructor, so the product is below 2^32 × 240 < 2^40, far inside
  `uint64`. Solidity 0.8 checks the arithmetic anyway.
- Tests: `testFuzz_maxWhNeverOverflows` (new; every capacity and every accepted sun-hour value),
  `testFuzz_attestRefusesWhOutOfRange` (every capacity), `test_constructorRejectsSunHoursOutOfRange`.
- Conclusion: false positive.

### 5. Front-running in the retirement process (MEDIUM)

- Code: `retire` burns only `msg.sender`'s own balance; the retirement number is assigned inside the transaction and prices
  nothing. A signed reading submitted by someone else still mints only to the system's producer, and a day can be attested
  once.
- Tests: `test_retireOnlyBurnsTheCallersBalance` and `test_frontRunAttestStillMintsToTheProducer` (new),
  `test_attestRejectsTheSameDayTwice`, `test_retirementsAreNumberedAndLinkedToIncreasingReceipts`.
- Conclusion: a transaction placed first can only change which number a retirement gets. No contract change.

### 6. Unbounded growth of `_retirements` (LOW)

- Code: `_retirements` is pushed once per retirement and read by index (`retirement(n)`, `retirementsCount()`). No
  function loops over it.
- Tests: `test_retirementLookupDoesNotGrowWithTheList` (new: retirement 1 and retirement 50 cost the same gas).
- Conclusion: storage grows with use, as any ledger does; no call's gas grows with it.

## Stage 2 findings

| # | QCAI finding (stage 2) | Severity | Same as stage 1 | Conclusion |
| --- | --- | --- | --- | --- |
| 1 | Reentrancy in `retire`: "the CrossVm.callNative call happens before the state update" | HIGH | 1 | Not exploitable: guarded and tested |
| 2 | Unchecked return values from the CrossVM call: "doesn't validate the structure of the returned data" | HIGH | 2 | False positive: the structure is checked byte by byte |
| 3 | Missing access control on `registerSystem` and `attest` | MEDIUM | 3 | By design |
| 4 | Overflow in `maxWh` "if capacityW is very large" | LOW | 4 | False positive |
| 5 | Front-running: "if multiple transactions are submitted simultaneously, there's a risk of race conditions" on the increasing receipt id | MEDIUM | 5 | No race: transactions run one after another |
| 6 | Unbounded loop in `ReceiptReply` | LOW | new | Bounded by the reply's length; nesting capped at 8 |

### 1. Order of the bridge call and the state update (HIGH)

- Code: the burn, `totalSupply` and `retired` are written before the bridge call
  ([`Mentari.sol:160-163`](../contracts/src/Mentari.sol)); only what depends on the reply (receipt id, the retirement
  record, the event) is written after it ([`Mentari.sol:170-179`](../contracts/src/Mentari.sol)), and the whole function
  holds `nonReentrant`. A reentrant `retire` or `transfer` would see the burn already done; a reentrant `retire` reverts.
- Tests: as stage 1 finding 1, `test_retireCannotBeReenteredFromTheBridge`; `test_inactiveBridgeUndoesTheBurn` and
  `testFuzz_bridgeFailureRollsBackTheBurn` for "if the CrossVM call fails, the state changes are reverted".
- Conclusion: no contract change.

### 2. Structure of the returned data (HIGH)

- Same code and tests as stage 1 finding 2: `CrossVm.unwrapReply` checks the ABI wrapper's offset, length and padding
  ([`CrossVm.sol:35-52`](../contracts/src/lib/CrossVm.sol)); `ReceiptReply.readId` checks the whole JSON before it trusts
  the id. A reply of the wrong structure reverts with `BridgeReplyMalformed` or `BadReply`.
- Conclusion: false positive.

### 3 and 4. Access control, and `maxWh` (MEDIUM, LOW)

- Same as stage 1 findings 3 and 4, same tests, including `testFuzz_maxWhNeverOverflows` over every `uint32` capacity.

### 5. Race on the increasing receipt id (MEDIUM)

- Code: each `retire` gets its receipt id from the Native book inside its own transaction, and the chain runs
  transactions one after another, so ids come back in order. `ReceiptIdNotIncreasing`
  ([`Mentari.sol:172`](../contracts/src/Mentari.sol)) only fires if the book went backwards.
- Tests: `test_twoRetirementsInOneBlockGetConsecutiveReceipts` (new: two holders in one block get receipts n and n+1,
  and neither fails); `test_retirementsAreNumberedAndLinkedToIncreasingReceipts` (another writer to the book in between);
  `invariant_receiptIdsUniqueAndIncreasing`.
- Conclusion: no race to win. No contract change.

### 6. Unbounded loop in `ReceiptReply` (LOW)

- Code: every loop in [`ReceiptReply.sol`](../contracts/src/lib/ReceiptReply.sol) advances its index and stops at the
  end of the reply or reverts there; recursion is capped at `MAX_DEPTH` = 8 (`ReceiptReply.sol:11,71`). The reply comes
  from the fixed receipts book behind the chain's allowlist, so its length is set by that contract (one stored receipt).
- Tests: `test_replyParsingIsLinearInLengthAndDepthIsCapped` (new: four times the bytes costs less than five times the
  gas, and nine levels of nesting revert); `test_refusesMalformedReplies`, `testFuzz_truncatedReplyIsRefused`,
  `testFuzz_arbitraryBytesOnlyFailWithBadReply`.
- Conclusion: the loops are bounded by the input; a hostile reply can only make the caller's own transaction cost more
  and then revert. No contract change.

## Every post-quantum check, and what covers it

| Where | What it protects | Tests |
| --- | --- | --- |
| [`Pqc.requireSignature`](../contracts/src/lib/Pqc.sol) (`Pqc.sol:61-68`): length 4,627, key from `pqcKeyStatus`, then `pqcVerify` at `0x…0a01` | Registration and readings accept only the right ML-DSA-87 key | `Pqc.t.sol`, `testFuzz_onlyTheMatchingKeySigns`, cases E and Forge |
| [`Pqc.isQuantumReady`](../contracts/src/lib/Pqc.sol) / `keyOf` (`Pqc.sol:45-59`): `pqcKeyStatus` at `0x…0a02`, registered, proven, ML-DSA-87, 2,592 bytes | No certificate reaches an account without a post-quantum key | `invariant_noBalanceWithoutQuantumKey`, `test_transferRejectsARecipientWithoutAKey`, case G |
| `registerSystem` ([`Mentari.sol:114-116`](../contracts/src/Mentari.sol)) | Meter and producer must be quantum ready; registrar signature | `MentariRegister.t.sol` |
| `attest` ([`Mentari.sol:132-133`](../contracts/src/Mentari.sol)) | Producer must still be quantum ready; meter signature | `MentariAttest.t.sol`, `MentariFuzz.t.sol` |
| `transfer` ([`Mentari.sol:147`](../contracts/src/Mentari.sol)) | Recipient must be quantum ready | `test_transferRejectsARecipientWithAnUnprovenKey` |
| `retire` and `transfer` by `msg.sender` (threat T12) | The chain refuses EVM transactions from an account with no open EVM window | cases I and K, the live [Steal it](https://mentari.sasateguh.com/try#steal) button, [`docs/threat-model.md`](threat-model.md) |

## Static checks

- `forge lint src`: no findings (the three `unsafe-typecast` and one `reentrancy-events` sites carry a reasoned
  `forge-lint: disable-next-line` in the code).
- `forge test`: 121 tests, including 4 invariants and the fuzz suites (CI runs the same).
- Slither was not run for this page.
