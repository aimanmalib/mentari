# Mentari v2: the Native lane enforces the vintage

Decision record: [0046](decisions/0046-native-vintage-registry.md). Mentari v1 (`Mentari`, `AtomicityProbe`), its
addresses and evidence cases A to K are unchanged; v2 runs next to it.

## Why

In v1 the Native side of a retirement is the shared workshop receipts book (`qday-receipts-w3`, code 865). It keeps a
note and returns an id. It checks nothing about Mentari: every rule lives on the EVM lane.

v2 adds Mentari's own CosmWasm contract, `mentari-registry`, and an EVM contract, MentariV2, that writes to it in the
same transaction. The registry holds the rule that matters most for an energy certificate: **no vintage is claimed
twice**. A vintage is one system's output on one UTC day. The meter signs how much it produced; the registry refuses
any retirement that would take that vintage past that number. When it refuses, the bridge call fails and the whole
EVM transaction reverts, burn included.

## The two contracts

| | |
| --- | --- |
| `mentari-registry` (Native, CosmWasm) | `qor1gvwqmvy3ceernegpdj0vv55mrdalr0fwp79n5ypd9kwvzhnfgr0q4c89ud` |
| Source | [`native/contracts/mentari-registry`](../native/contracts/mentari-registry/src/lib.rs) |
| Wasm sha256 | `6959d5a36d8f1379734ef7c9d00e1e194f8507c4caf4292207b8d1209cdfbbe7` (235,930 bytes) |
| Admin | none: no migrate entry point, so the code can never change |
| Controller | MentariV2, bound once by the account that instantiated it; nobody can rebind it |
| MentariV2 (EVM) | [`0x055ce4c73a923b9600683610d1d8d73e11ef575e`](../contracts/src/MentariV2.sol), deployed at block 11147704 |

What the registry refuses, whatever the caller:

- a write from anyone but its controller, and any funds;
- a vintage minted twice (`record_mint`);
- a retirement id used twice or out of order: ids run 1, 2, 3 with no gap;
- a retirement larger than what is left of its vintage (`VintageExhausted`);
- an amount of zero, or a holder that is not a lowercase `0x` address.

What MentariV2 adds on the EVM lane:

- `attest` keeps v1's checks (the meter's ML-DSA-87 signature through `pqcVerify`, day range, capacity) and records
  the vintage in the registry in the same transaction;
- `retire` and `transfer` are authorised by the holder's ML-DSA-87 signature over a message with the chain id, the
  contract, the holder's nonce and a deadline. `msg.sender` is never the authority, so a classical key alone moves
  nothing, even inside an open EVM window. Anyone can relay a signed claim;
- the registry's reply to `retire` is `{"id","system","day","wh","remaining"}`; MentariV2 requires `id` to equal its
  own retirement number.

## One retirement, step by step

1. The holder signs `MentariV2.retireMessage(claim, memo)` with their ML-DSA-87 key. The claim names the vintage
   (system, day), the watt-hours and a deadline.
2. A hybrid-signed (secp256k1 + ML-DSA-87) Native transaction carries `MsgCrossVMCall` into `MentariV2.retire`. No
   EVM window is open.
3. MentariV2 checks the deadline, the signature (`pqcVerify` against the key the holder registered on chain) and the
   balance, then burns.
4. MentariV2 calls the bridge at `0x…0901` with `{"retire":{"retirement_id":N,"system":S,"day":D,"wh":W,"holder":"0x…"}}`.
5. The registry checks the vintage and replies, or refuses. A refusal reverts steps 3 and 4.

## Governance

Uploading Wasm and listing a bridge target both take a vote on the testnet.

- **#69** (expedited store proposal, 12:41 UTC) was cancelled by us at 12:44 UTC: proposal #68 of another team stores
  its own code and instantiates it with `code_id` 871 written into the proposal. Had #69 passed first, our code would
  have taken 871 and #68 would have failed. Cancelling burned half of the 50 QOR deposit.
- **#70** (regular store proposal, ends 16:45 UTC) has the three messages of the builder proposals that passed
  (#50, #55, #61): reset the MsgStoreCode circuit breaker, store, trip it again. It ends after #68.
- The allowlist proposal is built from the crossvm parameters in force after #68 with exactly one target added, and
  `scripts/registry.ts` refuses to send it while another allowlist change is pending: `MsgUpdateParams` replaces the
  whole list, so whichever executes last wins.

## Check it yourself

Rebuild the Wasm (x86_64, Docker) and compare the sha256:

```sh
git clone https://github.com/aimanmalib/mentari && cd mentari/native
bash scripts/build.sh   # cosmwasm/optimizer:0.16.1, pinned by digest
cat artifacts/checksums.txt
```

Read the registry from the public REST endpoint:

```sh
R=https://api-testnet.qore.host
REG=qor1gvwqmvy3ceernegpdj0vv55mrdalr0fwp79n5ypd9kwvzhnfgr0q4c89ud
q() { curl -s "$R/cosmwasm/wasm/v1/contract/$REG/smart/$(printf '%s' "$1" | base64 -w0)"; echo; }
q '{"config":{}}'     # creator, controller (MentariV2's qor1 account), bound height
q '{"totals":{}}'     # minted, retired, vintages, retirements
q '{"latest":{}}'     # newest retirements
curl -s "$R/cosmwasm/wasm/v1/contract/$REG" # admin is empty
```

`pnpm verify` adds a "native" group when `evidence/v2.json` exists: no admin, the code hash equals the published build,
the controller is MentariV2, the bridge lists the registry, both lanes hold the same totals and the same retirements,
and each recorded proof transaction ended the way the file says.

Tests: 14 Rust tests (`cd native && cargo test`) including a 4,000-step random walk; 28 Foundry tests for MentariV2
(`contracts/test/v2`), with fuzzing and four invariants over a mock that follows the Rust contract rule for rule. Both
sides pin the same JSON strings for the messages and the replies.
