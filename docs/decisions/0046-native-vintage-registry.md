# 0046. Mentari v2: an own Native contract that enforces vintages, next to v1

Date: 2026-12-02. Status: accepted. Builds on decisions 0026 and 0030 (Native lane), changes nothing in v1.

## Context

In v1 the Native side of a retirement is the shared workshop receipts book `qday-receipts-w3` (code 865). It records a
note and returns an id; it does not check anything about Mentari. All the rules live on the EVM lane. An independent
review of the entry (2 December) named this the main gap for the Cross-VM criterion: the Native lane records but does
not enforce.

## Decision

Add a CosmWasm contract of our own, `mentari-registry` (`native/contracts/mentari-registry`), and a second EVM
contract, MentariV2, that writes to it. v1 (`Mentari`, `AtomicityProbe`), its addresses and evidence cases A to K stay
exactly as they are.

**What the registry enforces, whatever the caller.** A *vintage* is one system's output on one UTC day.

- only its controller (MentariV2, through the 0x0901 bridge) writes, and nobody can send it funds;
- `record_mint {system, day, wh}`: a vintage is minted once;
- `retire {retirement_id, system, day, wh, holder}`: an id is used once and ids run 1, 2, 3 with no gap; a vintage
  never has more watt-hours retired than its meter attested (`VintageExhausted`); the holder is a lowercase 0x address;
- the reply to `retire` is `{"id","system","day","wh","remaining"}`; MentariV2 requires `id` to equal its own
  retirement number.

When the registry refuses, the bridge call fails and the whole EVM transaction reverts: the burn on the EVM lane is
undone with it. That is the Native lane enforcing a rule, not a probe.

**Vintages and fungible certificates.** MTR stays one fungible watt-hour on the EVM lane (ownership is checked there,
by the burn). A retirement names the vintage it claims, as a pooled certificate is redeemed against one vintage. The
registry then guarantees that no vintage is claimed beyond what its meter signed. The two lanes check different things
in the same transaction.

**No admin; the controller is bound once.** The registry is instantiated with instantiate2 (salt
`mentari-registry-v1`), no admin and no migrate entry point. Its creator may call `bind {controller}` once, to a
20-byte account; after that nobody can change it. Binding after instantiation lets the registry exist, and be put on
the bridge allowlist by governance, before MentariV2 is deployed. The address is known in advance (checksum, creator,
salt; `scripts/src/registry.ts`, checked against CargoDeed's live instance created the same way).

**`evm_tx_ref` was dropped** from the first sketch of `record_mint`: a contract cannot know its own transaction hash.
The Native write happens in the same transaction, so the transaction hash links both lanes anyway.

**Governance.** Uploading Wasm and listing a bridge target both need a vote. The store proposal has the three messages
of the builder proposals that passed (#50, #55, #61): reset the MsgStoreCode circuit breaker, store, trip it again. The
allowlist proposal is built from the live crossvm parameters with exactly one target added; the script refuses to send
it when the difference is anything else. Both are expedited (50 QOR deposit, one hour); an expedited proposal that does
not pass in time becomes a regular one. The allowlist entry is unpinned, which the FAQ allows for a contract without an
admin, so it can be proposed before the code id is known.

**Reproducible build.** `native/scripts/build.sh` runs `cosmwasm/optimizer:0.16.1` pinned by digest (the image the
QoreLease store proposal #61 named). `native/artifacts/checksums.txt` holds the sha256 the proposal states.

## Consequences

- v2 is only presented as working once both proposals passed and the proof transactions are on chain. Until then it
  stays on the `native-registry` branch.
- If MentariV2 had to be redeployed after `bind`, the registry could not follow it: a new instance (another salt) and a
  new allowlist vote would be needed. MentariV2 is tested on the EVM lane before binding.

## Way back

Nothing in v1 depends on v2. Dropping v2 means leaving the registry unused; the site and README point at v1 again.
