# 0043. Case K: five actions on an ML-DSA-87 account, signed with the secp256k1 key alone

Date: 2026-11-28. Status: accepted. Follows decision 0038 (case I).

## Context

Case I showed that one EVM `retire`, signed with an account's secp256k1 key alone, is refused when the account has
no EVM window. That is one action. Someone who recovers an account's secp256k1 key (a quantum attacker on Q-Day, or a
thief today) would try everything that key might sign: move the uqor, spend the certificates, open a window so the
EVM calls pass, or put their own ML-DSA-87 key on the account so the hybrid checks pass from then on.

## Decision

`pnpm classic-k` (`scripts/classic-k.ts`, `scripts/src/classic-k.ts`) records case K in `evidence/testnet.json`, once.

The holder is a new account, index 8 (`classic K holder`), that no recurring job uses, so nothing the demo does can
be touched by an action that might be accepted. Its owner prepares it the normal way: the funder tops it up to its
`funding.targetsQor` target, the holder registers its ML-DSA-87 key with a proof of possession, and the demo sender
gives it 1,000 Wh of certificates from the Native lane.

Then five attempts, each signed with the secp256k1 key alone, in this order:

1. `bank-send`: a `MsgSend` of 1,000 uqor to the funder.
2. `evm-retire`: `Mentari.retire(500, "Case K")` as an EVM transaction.
3. `evm-transfer`: `Mentari.transfer` of 100 Wh to the demo sender, as an EVM transaction.
4. `evm-window-open`: a `MsgOpenEVMWindow` with no targets.
5. `pq-key-replace`: a `MsgRegisterPQCKeyV2` for a new ML-DSA-87 key made for this attempt, with a valid proof of
   possession for that key. This is the one PQC message the chain takes with a classical signature alone (a first
   registration has no PQC key to sign with). A rotation needs a signature from the old ML-DSA-87 key.

The EVM calls go before the window attempt, so each is answered for an account with no window whatever that attempt
does; the key attempt goes last. The run records the chain's words for each, and the holder's sequence, EVM nonce,
uqor, registered key (SHA-256 of the public key), certificates, retirement count, receipts count and window before
and after. Had an attempt been accepted, the record would say so. Settings: `config/app.json` `classicK`.

## Result (2026-11-28)

Holder `qor196zjpnyv5t8d4rf2t0ngg7ydqckp380fa9vrs3`. All five refused before any block, at no fee:

| Action | Answer | Code |
|---|---|---|
| bank-send | "has a registered PQC key and must include the hybrid signature extension" | `pqc` 20 |
| evm-retire | "has no open EVM authorisation window; open one with MsgOpenEVMWindow, signed on the Cosmos lane with the account's post-quantum key" | node refusal |
| evm-transfer | the same | node refusal |
| evm-window-open | "must include the hybrid signature extension" | `pqc` 20 |
| pq-key-replace | "PQC key maintenance from a keyed account needs the hybrid signature" | `pqc` 234 |

Before and after are equal: sequence 1, EVM nonce 1, 1,200,000 uqor, the same key, 1,000 Wh, 28 retirements, 74
receipts, no window.

A first run stopped at attempt 4 because the SDK refuses a window with `maxValue` 0 before sending; the window now
asks for 0.5 QOR. Its attempts 1 to 3 had been refused at broadcast, so nothing reached a block, and the second run
sent the same three transactions again (the same hashes). The first run's preparation stands and is listed in the
record's `setup`.

## Checked by `pnpm verify`

`scripts/src/classic-k-verify.ts` re-reads case K from public endpoints, with no keys. Each attempt's hash must be in
a block when the record says accepted and in no block when it says refused (REST `/cosmos/tx/v1beta1/txs` 404 for
the Native ones, `eth_getTransactionByHash` null for the EVM ones). When all five were refused, the record's before
and after must be equal. The holder today must show the registered key the record names, the same sequence and EVM
nonce, no live window, and no less uqor or certificates than after the run. Equality is not asked of the balances:
anyone can send the holder uqor or certificates, but only the holder's own signature can take any out or move its
sequence and nonce. On 28 November `pnpm verify` passed 123 of 123 checks, 12 of them for case K.

## Limits

- One account, one run, on the Diana testnet. Not mainnet.
- It tests what the chain admits. It does not change that `Mentari.retire` and `transfer` act for `msg.sender`: an
  account with a live window can still send those with its secp256k1 key until the window ends, within its scope.
- A secp256k1 key alone can still register a key on an account that has none. Every Mentari account has one.

## How to undo

Delete case K from `evidence/testnet.json`, the `classicK` block, account 8 and its funding target from
`config/app.json`, and remove `scripts/classic-k.ts`, `scripts/src/classic-k.ts` and their test. The transactions stay
on chain.
