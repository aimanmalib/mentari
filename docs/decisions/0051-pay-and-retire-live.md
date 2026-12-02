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

## Measured on the public site, 2 December 2026

- Pay and retire: `9D63BEF4900C46DB507FCE4947AED160BDEDE3AEFFAB895571B8B9DB15E78F04`, block 11,152,121, code 0, messages
  `MsgSend` + `MsgCrossVMCall`, hybrid-signed. Producer 2.00 → 2.01 QOR, receipts 127 → 128, retirements 41 → 42.
- The twin: `13D538197DCE1F93C614DA2AB6A3EE3BAB03235F6E987E1616EB035548AD805C`, block 11,152,125, code 14 (crossvm, message
  index 1). Producer 2.01 → 2.01 QOR, receipts 128 → 128, retirements 42 → 42. The same retire as an `eth_call` at block
  11,152,124 reverts with `InsufficientBalance(76500, 76501)`.

## Consequences

Each Pay and retire press costs the demo sender 0.01 QOR plus gas, and 500 Wh of certificates. The twin costs gas only.
Retire now and Pay and retire both spend the demo sender's certificates, and it held 76,500 Wh (about 150 presses).
`pnpm fund` now also tops it up to `funding.certificates.targetWh` from the producer with one hybrid-signed
`MsgCrossVMCall` into `Mentari.transfer`: on 2 December 76,500 → 400,000 Wh, tx
`19640E8EF188CF5A2A8E10E5C512D8D0B346F8FDE09367527A735E378D9B750C` (and 0.745 QOR back to 210 QOR, tx
`5A38EF378074F4BF6D16F76FBCE426266CD756A6F824A02EF51604B980E29A8B`).

## How to undo it

Remove the two `/pay` routes from `server/src/demo/api.ts` and the `demo-pay` block from `web/src/pages/TryIt.tsx`;
`demo.pay` in `config/limits.json` can stay.
