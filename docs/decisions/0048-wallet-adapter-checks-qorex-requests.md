# 0048. QoreChain's wallet adapter checks every QoreX request; no Keplr or Leap path

Date: 2026-12-02. Status: accepted. Follows decision 0042 (the wallet retires through the Native lane).

## Context

"Retire from your own wallet" hands QoreX one Native message at a time (`qorexSignAndBroadcast` from
`@qorechain/qorex-types`). `@qorechain/wallet-adapter` 0.6.0 is QoreChain's adapter for Cosmos wallets. It offers two
things a page could use: `QoreChainSigner`, which adds the ML-DSA-87 half of the hybrid signature so Keplr, Leap or
Cosmostation can sign an ordinary `SIGN_MODE_DIRECT` document, and QoreX helpers (`validateQorexRequest`,
`isQorexRejection`).

## Decision

1. Before each QoreX call, `web/src/wallet/useWalletActions.ts` runs `validateQorexRequest` on the request: the chain
   id QoreX accepts, the type URLs QoreX refuses (key management, account authority), the memo size and the gas
   bounds. A request QoreX would refuse stops in the page with the adapter's reason. `web/src/wallet/errors.ts` uses
   `isQorexRejection` to call a declined prompt "declined". `web/test/wallet.test.ts` runs the adapter on the exact
   bytes the page sends (`retireCall` at `nativeRoute.retireGas`, the key-setup self send) and on two requests it must
   refuse.
2. The adapter's index declares no `sideEffects: false`, so importing it ships all of its modules (the wallet chunk went
   from 444 KB to 1.75 MB). `web/vite.config.ts` points the browser build at the package's own `src/qorex.js`, where
   both functions live. Tests and type checks use the package as published.
3. **No Keplr or Leap path.** `QoreChainSigner` needs the account's ML-DSA-87 secret key in the page. The adapter's own
   README says a dApp should not hold that key and should send messages through QoreX instead, and it withdrew the
   recipe that derived the key from a wallet signature. A Keplr path would mean asking the visitor to type a PQC
   recovery code into this site, then registering that key, then getting certificates to the account. That is more
   key handling than a demo should ask of anyone, and I could not test it with a real Keplr before the deadline.

## Way back

Remove the two imports and the alias in `web/vite.config.ts`; the page calls `qorexSignAndBroadcast` as before.
