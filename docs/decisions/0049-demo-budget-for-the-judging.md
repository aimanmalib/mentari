# 0049. A demo budget for the judging days

Date: 2026-12-02. Status: accepted. Builds on decisions 0009 and 0040.

## Context

Judges may press the live buttons from 3 to 16 December. `demo.perDay` was 40 and is shared by every visitor: at 11:44 UTC
on 2 December the site said "33 left today" after one afternoon of building and checking. The demo sender held 143 QOR;
the brief for this entry keeps it above 120 QOR. Measured from the sender's own transactions on 2 December: a grant costs
0.12 QOR, a retire 0.195 QOR and each failure case 0.225 QOR, so one press costs 0.12 to 0.45 QOR. The self-test watched
the status route, the balances and `verify`, but not the daily meter job.

## Decision

- `demo.perDay` 40 → 150. `perIpPerHour` stays 5 and `maxConcurrent` stays 1.
- `demo.minSenderBalanceQor` 8 → 120: every button reports `low-funds` before the sender would fall below 120 QOR, and
  the page falls back to the recorded runs.
- `pnpm fund` (`scripts/fund.ts`) tops the roles in `funding.demoRoles` (demo sender, buyer) up to `funding.targetsQor`
  in one hybrid-signed `MsgSend` from the funder, which keeps `funding.keepOnFunderQor`. Run on 2 December: demo sender
  143.19 → 210 QOR, buyer 2.09 → 3 QOR, tx `25CE7FE6E66BCA1BD3A5A28122636232952533DC714B7CE141ACD5C3EBD236C7`. That leaves
  90 QOR above the floor: 200 presses at the dearest, about 460 at a retire each.
- `funds.warnQor` 20 → 130: the 6-hourly self-test warns once while there are still about 20 presses before the floor.
- The self-test also fails when the newest accepted meter reading is more than `selftest.meterMaxAgeBlocks` (90,000
  blocks, about 36 hours) old, so a stopped meter job alerts after two runs.

## Consequences

A busy day can use more than a day's share of the budget; the floor then closes the buttons rather than spending the
account below 120 QOR, and the warning at 130 QOR comes first. Steal it and Forge it spend nothing: the chain refuses the
five attempts before a block, and the forgery is an `eth_call`.

## How to undo it

Set the four values back in `config/limits.json` (`perDay` 40, `minSenderBalanceQor` 8, `warnQor` 20, and remove
`meterMaxAgeBlocks`) and redeploy. The top-up stays on chain; `funding.targetsQor` "demo sender" can go back to "50".
