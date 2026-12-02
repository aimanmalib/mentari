# 0050. Show that no Mentari account holds an open EVM window

Date: 2026-12-02. Status: accepted. Builds on decisions 0026 and 0043.

## Context

`retire` and `transfer` act for `msg.sender`, which a secp256k1 key controls (threat T12). The chain closes that gap: an
account with a registered ML-DSA-87 key cannot send an EVM transaction unless it holds a live EVM window, and only a
post-quantum-signed `MsgOpenEVMWindow` opens one (cases I and K). The gap reopens for as long as an account holds a live
window. The demo sender had one until block 10,655,194 and the producer until block 10,609,654; both ended. A judge
could not see that from the site or from `pnpm verify`.

## Decision

- `config/app.json` `evmWindows.accounts` lists all nine Mentari accounts: funder and deployer, registrar, meters A to C,
  producer, buyer, demo sender and the case K holder.
- Verify shows "No EVM window is open": each account's window read live from `/qorechain/pqc/v1/evm_window/{address}`
  through the site's read-only proxy (the prefix was already allowed), with how it is closed (ended at block N, or never
  opened). An open window is shown in the warning colour, not hidden. English and Malay.
- `pnpm verify` adds one check per account: no live window. An account the node cannot answer for fails.
- Measured 2 December 2026, 14:30 UTC: 9 of 9 closed.

## Consequences

If a setup script opens a window again, Verify shows it at once and `pnpm verify` fails until the window ends. The
panel reads nine REST routes per visit; the proxy caches them for 5 seconds.

## How to undo it

Remove `evmWindows` from `config/app.json`, `<EvmWindows />` from `web/src/pages/Verify.tsx` and the `windowChecks` line
from `scripts/verify.ts`.
