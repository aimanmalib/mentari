# 0053. Bound the `Retired` log search, so Verify and Retirements answer in seconds

Date: 2026-12-02. Status: accepted. Builds on decision 0034.

## Context

The public EVM node refuses `eth_getLogs` over more than 10,000 blocks, so the site walks back from the newest block in
10,000-block windows to find each retirement's `Retired` log. A retirement sent from the Native lane has no log the node
indexes (decision 0034), so a lookup for one of them walked every window back to the deploy block, one request at a
time: about 55 requests. A red team measured `/verify?n=38` at 92 s and `/retirements` at 81 s before any data showed on
WebKit iPhone 13. Measured against the testnet node on 2 December 2026, a full walk for retirement 38 took 58 s one
window at a time, 26 s eight at a time and 20 s twenty at a time; sixty at a time timed out. The node answers about
three windows a second however they are asked.

## Decision

- `config/limits.json` `evm.logConcurrency` (8): windows asked at once, newest first.
- `evm.logBudgetMs` (8,000): no new batch starts after this; the page shows what it found. Both ledgers are still read
  and compared for every row; only the EVM transaction link of a retirement not found in time is missing.
- The text for a missing link says what is known: no EVM log was found in the blocks the page searched, and a
  retirement sent from the Native ledger has none; its transaction stays linked under the receipt (decision 0034).

## Consequences

An old retirement sent on the EVM lane (cases A to D, 23 November) may show without its EVM link on a slow node. Its
receipt, the comparison and `pnpm verify` are unchanged.

## How to undo it

Remove `logConcurrency` and `logBudgetMs` from `config/limits.json` (the search then runs one window at a time to the
deploy block, as before).
