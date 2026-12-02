# 0052. The home page shows the site's last numbers at once, and the newest meter reading

Date: 2026-12-02. Status: accepted. Follows decisions 0008 (pages), 0013 (daily meter run) and 0037 (readings list).

## Context

The home page reads both ledgers in the browser and checks the latest retirements against their Native receipts.
That takes 2 to 5 seconds, and until it ends both panels said "Checking both ledgers" with dashes. A juror's second
review (2 December) counted that against clarity. The same review asked for a sign that the system keeps running:
another entry shows its keeper's last run; Mentari's meters sign a reading every day, but the page did not say so.

## Decision

- **`GET /api/summary`** (`server/src/summary.ts`): the contract's `totals()`, `retirementsCount()` and the latest
  retirement's receipt id, all read at one block, plus the newest accepted reading from the `/api/readings` list,
  decoded to system, UTC day and watt-hours. It is kept for `summary.cacheSeconds` (`config/limits.json`). After that
  the last value is still answered at once while one fresh read runs in the background, and its `readAt` says when it
  was read. The server reads it once at start. A failed refresh keeps the last good value; with none, 502.
- **First paint** (`web/src/data/summary.ts`, `useRegistry`): in live mode the page asks for the summary once and fills
  the figures while its own check runs. The verdict stays "Checking both ledgers" and a line says "Numbers as this site
  read them at HH:MM UTC. Your browser is checking both ledgers now." Only the browser's check can say the ledgers agree;
  the summary never does. "Receipts matched" stays a dash until the browser has matched them. When the check ends, the
  browser's numbers replace the summary's.
- **Meters still running** (`web/src/components/MeterPulse.tsx`): under the main button, the newest reading (system,
  day, Wh, block, a link to its Native transaction) and the time of the next daily run (`config/meter.json`
  `daily.runAtUtc`). It shows nothing when the summary names no reading.

Measured on a local build against the testnet, WebKit iPhone 13: figures visible after 1.3 s, browser check done at
4.8 s (host load about 45). The cold summary read took 2.4 s, and a warm one 0.07 s.

## Way back

Remove `summary` from `config/limits.json` handling and the `summaryApi` call in `useRegistry`: the page shows dashes
while it checks, as before. The endpoint answers 404 when the server is built without it.
