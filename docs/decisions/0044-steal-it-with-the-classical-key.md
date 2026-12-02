# 0044. "Steal it with the classical key": case K, live, on a visitor's press

Date: 2026-12-02. Status: accepted. Follows decision 0043 (case K).

## Context

Case K (decision 0043) recorded once what the chain answers when an ML-DSA-87 account is driven with its secp256k1
key alone. A visitor could read that record, but not make the chain answer again. The claim is about what the chain
does on any day, so the page should let anyone ask it.

## Decision

`POST /api/demo/steal` (`server/src/demo/steal.ts`) runs the case K drill live, and the Try it page has a section
"Steal it with the classical key" (`web/src/components/StealDemo.tsx`, anchor `/try#steal`, linked from the home
page's first screen).

- **The server holds only the classical key.** `classic-k.json` in the read-only key folder carries one field,
  `privateKey`: the case K holder's secp256k1 key, written by `pnpm classic-k-key` from the shared accounts file.
  A file with any other field is refused at start-up. The holder's ML-DSA-87 key never reaches the server, so the
  drill has exactly what a quantum attacker who recovered the secp256k1 key would have.
- **Same five attempts, same order, same messages** as case K (`scripts/src/classic-k.ts`; the EVM attempt is now
  one shared function, `tryEvm`, used by both `pnpm classic-k` and the server). The key-replacement attempt uses a
  new ML-DSA-87 key made for each press, never stored. The bank send and the transfer name the demo sender as
  recipient (the server does not have the funder's address).
- **The answer is the chain's words,** each attempt's stage (`check`, `rpc`, `block`, `receipt`), code, codespace
  and hash, and the holder's state before and after. `unchanged` is judged on the holder's own fields only (uqor,
  certificates, registered key, window, sequence, EVM nonce); the two global counts are shown but not judged, since
  another visitor may move them during a press. The page works out `accepted` and `unchanged` again from the
  attempts and the state; it does not take the server's word.
- **An accepted attempt is shown as accepted,** in alarm colours, with its block. Nothing retries or hides it. The
  server cannot undo one either: it has no ML-DSA-87 key to close a window or put the old key back.
- **Limits:** the same in-memory limits as the other demo buttons (per visitor per hour, per day, one at a time),
  the same kill switch (`demo.enabled`), and its own deadline `demo.stealTimeoutMs` (under Cloudflare's 100 s).
  Before any quota is used, the server checks that the holder still has a registered ML-DSA-87 key; without one a
  refusal would prove nothing, and it answers `not-keyed`. When the drill cannot run, the page shows recorded case K.
- **Cost:** a refused attempt never reaches a block, so it costs nothing. Measured on 2026-12-02 against the testnet
  from a local server: all five refused, holder unchanged, about 5 s.

## Way back

Remove `classic-k.json` from the key folder (the route then answers `unavailable` and the page shows recorded case
K), or set `demo.enabled` to `false` to close every demo send.

## Also

`deploy.freezeAfter` moves from 2026-12-02T17:59:00Z to 2026-12-02T21:30:00Z, the last deploy time for this round
(decision 0040 otherwise unchanged).
