# 0051. Pay and retire, live, with its failing twin

Date: 2026-12-02. Status: accepted. Builds on decisions 0026 and 0041.

## Context

Cases J and J2 (decision 0041) showed once, from a script, that a bank transfer and a contract call in one hybrid-signed
Native transaction move together: the fee and the retirement both land, or a refused retire undoes the fee that ran
before it. A judge could only read those two hashes. The site's live buttons showed the EVM and Native ledgers, not the
bank side.

## Decision

- Two buttons on Try it, under "Pay and retire, all or nothing" (`/try#pay`):
  - **Pay and retire** (`POST /api/demo/pay`): one Native transaction from the demo sender with two messages, a
    `MsgSend` of `demo.pay.uqor` (10,000 uqor = 0.01 QOR) to the producer, then `MsgCrossVMCall` into
    `Mentari.retire(retireWh, demo.pay.memo)`.
  - **Pay and retire too much** (`POST /api/demo/pay/fail`): the same two messages, with a retire of one Wh more than the
    demo sender holds. The contract refuses with `InsufficientBalance`, a rule of the contract itself rather than a
    test probe, and the chain undoes the payment.
- The server reads the producer's bank balance just before and just after, and the answer carries it next to both
  ledger counts. `asExpected` also requires the payee to have gained exactly the payment on success and nothing on the
  twin. No recurring job sends QOR to the producer, and the demo sends one transaction at a time, so nothing else moves
  that balance in between.
- The payment is 0.01 QOR rather than the 0.1 QOR of case J: every press moves it out of the demo budget
  (decision 0049), and 0.01 is still visible in the producer's balance.
- Both buttons share the demo limits and switch. They need the Native route; on the EVM route they fail rather than
  send something else. When a press cannot run, the page shows recorded case J or J2.

## Consequences

Each Pay and retire press costs the demo sender 0.01 QOR plus gas, and 500 Wh of certificates. The twin costs gas only.

## How to undo it

Remove the two `/pay` routes from `server/src/demo/api.ts` and the `demo-pay` block from `web/src/pages/TryIt.tsx`;
`demo.pay` in `config/limits.json` can stay.
