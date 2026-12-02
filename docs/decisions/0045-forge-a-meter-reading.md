# 0045. "Forge a meter reading": a valid ML-DSA-87 signature from the wrong key, refused by the contract

Date: 2026-12-02. Status: accepted. Follows decisions 0037 (in-browser check of readings) and 0044.

## Context

`Mentari.attest` mints only when `Pqc.requireSignature(s.meter, attestMessage(id, day, wh), sig)` passes: the signature
must verify against the ML-DSA-87 key the system's meter registered on chain. A reader can see that in the source,
but cannot watch the contract refuse a well-formed, valid ML-DSA-87 signature made with any other key.

## Decision

The Try it page has "Forge a meter reading" (`web/src/components/ForgeDemo.tsx`, `web/src/data/forge.ts`, anchor
`/try#forge`). On a press, the browser:

1. takes the newest reading the chain accepted from `/api/readings` (system, day, block);
2. reads, at the block just before that reading, the system's meter, `maxWh(capacityW)`, whether the day was still
   open, the meter's registered key, and `Mentari.attestMessage(id, day, maxWh)`, the contract's own message;
3. makes a new ML-DSA-87 key with `@noble/post-quantum` and signs that message, claiming the most the system may
   report;
4. asks the chain's `pqcVerify` precompile (`config/app.json` `network.pqcVerify`) whether the signature is valid
   for the forger's key; it is;
5. runs `Mentari.attest(id, day, maxWh, sig)` as an `eth_call` at that block and shows the revert, decoded.

**Why the block before the real reading.** Every past day is attested by the daily meter run (decision 0031), and
`attest` checks `AlreadyAttested` before the signature. On the latest block the forgery would stop there and prove
nothing about signatures. One block before the real reading the day was still open, the producer was quantum ready
and the reading was in range, so the signature is the only check left. The page states this, shows the real reading
it copies, and the test checks that every contract read ran at that block. The archive node answers historical
`eth_call`s (measured 2026-12-02). A state override on the latest block was also possible and was not used: the call
should run on real chain state, not an edited one.

**Nothing is sent.** No wallet, no transaction, no server key. The page judges "refused at the signature" only when
the revert is `BadSignature` naming the system's meter; any other answer is shown as what it is, and a call that
does not revert is shown as "the contract would have accepted".

Measured on 2026-12-02 against the testnet: system 3, day 20788, block 11116549: `pqcVerify` true for the forger's
key, `attest` reverted `BadSignature(0xFcdaD2B7A5782e4ee9e890a4bF24bE51801bAC44)`, 1.7 s from Node.

## Way back

Remove `<ForgeDemo />` from `web/src/pages/TryIt.tsx`. Nothing else depends on it.

Update, 2 December 2026: step 3 now uses `@qorechain/pqc` 0.2.3, which wraps the same `@noble/post-quantum` code
(see the update in [0037](0037-verify-signatures-in-the-browser.md)).
