# 0047. Mentari v2: the holder's signature is the authority, and an own Native contract enforces vintages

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

## Update, 2 December 16:45 UTC: no votes

Proposals #68 (another team's) and #70 (ours) closed with no votes cast. As the coordinator ruled at 16:28 UTC, the
allowlist proposal was not sent and no other store proposal was made: v2 runs as `MentariV2Receipts`, and `MentariV2`
stays unbound. The first consequence above holds: v2 with the registry is not presented as working. The instantiate2
address depends only on the checksum, the creator and the salt, so a later store of the same Wasm keeps the predicted
address, the prepared allowlist proposal and the bind valid.

At 16:50 UTC the QoreChain team resubmitted the same store as #71 from a validator's account (regular; it passed at
20:50 UTC), after we asked in #builders; we asked for the allowlist entry in parallel and sent no proposal of our own. At 17:16 UTC the team proposed it as #72
(pinned to code 871).

#71 passed at 20:50 UTC (code 871); the registry was instantiated with no admin and bound to MentariV2, and
proposal #72 put it on the bridge allowlist at 21:15 UTC. Since 21:15 UTC both lanes work together, as the first
consequence above requires before v2 with the registry is presented as working; the proofs are in `evidence/v2.json`.

## Update, 2 December 15:00 UTC: two deployments, QoreSign, asset-kit

Ordered by the coordinator (12:25 and 12:30 UTC): the signed flow must not wait for the governance vote, and the kits must
be the real ones.

- **One core, two deployments.** `MentariV2Core` holds everything both share. `MentariV2` writes to `mentari-registry`
  (as above). `MentariV2Receipts` writes `MTR2` notes to the shared `qday-receipts` book, which is already allowlisted,
  and enforces the vintage rule on the EVM lane, since the book only records. Same claims, same tests; the difference
  is which lane refuses an over-retirement.
- **QoreSign's message format.** Holders sign plain text, `qorechain-msg-v1|<chain id>|<text>`, the bytes QoreX shows
  and signs, instead of packed binary. The contract builds the bytes; `@qorechain/qoresign` signs, and the scripts refuse
  to send when the two differ. A wallet user can read every field before signing.
- **asset-kit's holder guard.** `QoreChainHybridHolderGuard` (unmodified, with the OpenZeppelin files it imports) decides
  who may hold certificates. Mentari deployed its own and renounced ownership in the next transaction, so the exemption
  list stays empty forever. The guard calls `pqcKeyStatus` with 50,000 gas; the tests use a seeded key mock because a
  storage-backed mock needs more than that, which the real precompile (a flat 2,500) does not.
- The first MentariV2 (`0x055ce4c7…575e`) predates both and was never bound; the registry will be bound to
  `0x1a26e74203f7a06abb4d67bc1ac68e9ce0c4efd3`.

Way back for this update: `config/v2.json` `demo.enabled` turns each Try it button off; the site hides a deployment's
sections when its evidence file is absent.
