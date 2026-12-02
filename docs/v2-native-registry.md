# Mentari v2: the holder's ML-DSA-87 signature is the authority

Decision record: [0047](decisions/0047-native-vintage-registry.md). Mentari v1 (`Mentari`, `AtomicityProbe`), its
addresses and evidence cases A to K are unchanged; v2 runs next to it.

## Why

Two gaps in v1, both named by an independent review on 2 December:

- `Mentari.retire` and `Mentari.transfer` act for `msg.sender`. The chain keeps a classical key alone from sending EVM
  transactions (no window, cases I and K), but the contract itself takes no post-quantum signature for them.
- The Native side of a retirement is the shared workshop receipts book (`qday-receipts-w3`, code 865). It keeps a note
  and returns an id; it checks nothing about Mentari.

v2 closes the first in the contract and the second with Mentari's own Native contract.

## What a holder signs

Every retirement and transfer in v2 carries the holder's ML-DSA-87 signature over plain text, in QoreSign's message
format: `qorechain-msg-v1|` + the Native chain id + `|` + the text. These are the bytes QoreX shows and signs. The
contract builds the same bytes (`retireMessage`, `transferMessage`) and checks the signature with `pqcVerify` against
the key the holder registered on chain. `scripts/src/v2-sign.ts` signs with `@qorechain/qoresign` `signMessage` and
refuses to send when QoreSign's bytes differ from the contract's. The retirement recorded in
[`evidence/v2-receipts.json`](../evidence/v2-receipts.json) signed this text:

```text
Mentari v2: retire certificates
contract: 0xa38b5261c463f581d1d721fe2fd4e73f406fe2dc
evm chain: 9800
holder: 0xa931a4936cae0b3490dbe1e86484ee09f7567d01
nonce: 0
vintage: system 1, day 20786
watt-hours: 500
memo: Mentari v2 proof
valid until: 1796224571
```

The nonce makes a signature usable once; the deadline may be at most one day ahead. `msg.sender` plays no part: the
deployer relays every claim from the Native lane, as one hybrid-signed `MsgCrossVMCall` with no EVM window, and a
classical key alone cannot move or retire anything. Who may hold certificates is answered by asset-kit's
`QoreChainHybridHolderGuard` (a registered ML-DSA-87 key with proof of possession), deployed by Mentari and then
renounced, so no account can ever be exempted ([`contracts/vendor/`](../contracts/vendor/README.md)).

Every claim names its vintage: one system's output on one UTC day. No vintage can be retired past what its meter signed
for. Where that rule is enforced is the difference between the two deployments.

## The contracts

| | Address | Native side | Who refuses an over-retirement |
| --- | --- | --- | --- |
| Holder guard | `0x1b2c6188fab4fb6f9cb7b115b4e917eeb07f1745` | | owner `0x000…000` since `0xc46c17ef…` |
| [`MentariV2Receipts`](../contracts/src/MentariV2Receipts.sol) | `0xa38b5261c463f581d1d721fe2fd4e73f406fe2dc` | the shared `qday-receipts` book, already on the bridge allowlist; each retirement writes `MTR2 n=… v=system/day wh=… by=0x… m=…` | the EVM contract (`VintageExhausted`) |
| [`MentariV2`](../contracts/src/MentariV2.sol) | `0x1a26e74203f7a06abb4d67bc1ac68e9ce0c4efd3` | Mentari's own [`mentari-registry`](../native/contracts/mentari-registry/src/lib.rs), at `qor1gvwqmvy3ceernegpdj0vv55mrdalr0fwp79n5ypd9kwvzhnfgr0q4c89ud`, live since 21:15 UTC (stored by #71, allowlisted by #72) | the Native registry, and the whole EVM transaction reverts with it |

Both share [`MentariV2Core`](../contracts/src/MentariV2Core.sol). A first MentariV2 at `0x055ce4c7…575e` (block
11147704) was deployed before the guard and the QoreSign format; it was never bound to the registry and holds nothing.

`mentari-registry` (Rust, CosmWasm 2, no admin, no migrate entry point) refuses, whatever the caller:

- a write from anyone but its controller, and any funds; the controller is bound once and never changes;
- a vintage minted twice (`record_mint`);
- a retirement id used twice or out of order: ids run 1, 2, 3 with no gap;
- a retirement larger than what is left of its vintage (`VintageExhausted`);
- an amount of zero, or a holder that is not a lowercase `0x` address.

Its reply to `retire` is `{"id","system","day","wh","remaining"}`; MentariV2 requires `id` to equal its own
retirement number. Wasm sha256 `6959d5a36d8f1379734ef7c9d00e1e194f8507c4caf4292207b8d1209cdfbbe7` (235,930 bytes),
built with `cosmwasm/optimizer:0.16.1` pinned by digest; the commit the store proposal names is tagged
`mentari-registry-0.1.0`.

## Governance

Uploading Wasm and listing a bridge target both take a vote on the testnet.

- **#69** (expedited store proposal, 12:41 UTC) was cancelled by us at 12:44 UTC: proposal #68 of another team stores
  its own code and instantiates it with `code_id` 871 written into the proposal. Had #69 passed first, our code would
  have taken 871 and #68 would have failed. Cancelling burned half of the 50 QOR deposit.
- **#70** (regular store proposal) has the three messages of the builder proposals that passed (#50, #55, #61): reset
  the MsgStoreCode circuit breaker, store, trip it again. It closed at 16:45 UTC with no votes cast and was rejected;
  the deposit came back. #68 had closed the same way at 16:33 UTC.
- **#71** is the QoreChain team's resubmission of #70, sent at 16:50 UTC from a validator's account after we asked in
  #builders: the same three messages and the same Wasm (sha256 `6959d5a3…bbe7`). It passed at 20:50 UTC and stored code 871; we
  instantiated the registry with no admin ([`E8BC0380…`](https://explore.qore.network/tx/E8BC0380BE90F1E9CAE638B21B7CDD7994072D01238B48610EE6D292A73FF755?network=testnet), height 11167041, contract history of one
  entry, as #72's pin requires) and bound MentariV2 ([`8B6372FC…`](https://explore.qore.network/tx/8B6372FC535D42DE6D33861FFA8DF63028C2F867E7C8D16A9873EAEFCC88DCFE?network=testnet)) right after.
- **#72**, also from the QoreChain team, added `cosmwasm:qor1gvwq…c89ud` to the bridge allowlist, pinned to code
  871, and kept every other target and pin. It passed at 21:15 UTC.
- The allowlist proposal was built from the live crossvm parameters, with exactly one target added, and checked by
  simulation, but not sent: the code it would list was not stored. `scripts/registry.ts` refuses to send it while
  another allowlist change is pending: `MsgUpdateParams` replaces the whole list, so whichever executes last wins.

Both lanes have worked together since 21:15 UTC; the recorded proofs are in
[`evidence/v2.json`](../evidence/v2.json), and `pnpm verify` re-reads them.

## Check it yourself

Rebuild the Wasm (x86_64, Docker) and compare the sha256:

```sh
git clone https://github.com/aimanmalib/mentari && cd mentari/native
bash scripts/build.sh   # cosmwasm/optimizer:0.16.1, pinned by digest
cat artifacts/checksums.txt
```

Read the receipts book entry of a v2 retirement, and the guard's owner:

```sh
R=https://api-testnet.qore.host
BOOK=qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8
curl -s "$R/cosmwasm/wasm/v1/contract/$BOOK/smart/$(printf '%s' '{"receipt":{"id":130}}' | base64 -w0)"; echo
cast call 0x1b2c6188fab4fb6f9cb7b115b4e917eeb07f1745 'owner()(address)' --rpc-url https://evm-testnet.qore.host
```

`pnpm verify` adds a "native" group: for the receipts deployment, the guard has no owner, the contract asks that guard
and writes to the book, minted minus retired is the supply, each retirement's receipt carries its `MTR2` note, and each
recorded proof ended as `evidence/v2-receipts.json` says. For the registry deployment (once its proofs exist): no admin,
the published code hash, the controller, the allowlist, and equal totals and retirements on both lanes.

Tests: 14 Rust tests (`cd native && cargo test`) including a 4,000-step random walk; 39 Foundry tests for v2
(`contracts/test/v2`), with fuzzing, four invariants over a mock that follows the Rust contract rule for rule, and a
test that pins the exact signed text.
