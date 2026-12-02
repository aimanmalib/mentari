# Cryptographic inventory (CBOM)

[`cbom.json`](cbom.json) is a CycloneDX 1.6 CBOM written by [QoreScan](https://github.com/qorechain/qorescan) 0.1.0 on 2 December 2026 with `pnpm cbom` ([`scripts/cbom.sh`](../../scripts/cbom.sh)). It reads only public data and needs no key. It covers `contracts/src`, the TLS endpoint `mentari.sasateguh.com:443`, and the testnet PQC key state of the 9 accounts Mentari signs with (the 8 in [`evidence/accounts.json`](../../evidence/accounts.json) and the case K holder).

| Where | What QoreScan found |
| --- | --- |
| Contracts (`contracts/src/lib/Pqc.sol`, lines 26–27) | ML-DSA-87 through the `pqcVerify` (`0x0A01`) and `pqcKeyStatus` (`0x0A02`) precompiles. No classical signature algorithm in the contracts' own code. |
| Accounts on the testnet | All 9 have a registered hybrid key: ML-DSA-87 (`dilithium5`) beside the secp256k1 key. secp256k1 signs only together with ML-DSA-87 on the Native lane, or inside an open EVM window. |
| Chain (`qorechain-diana`) | secp256k1 and Keccak-256 on the EVM lane, the `pqcVerify` precompile active, Ed25519 for the 4 validators' consensus keys. These belong to the chain, not to Mentari. |
| Site TLS | TLS 1.3 with the hybrid key exchange X25519MLKEM768 and AES-128-GCM. The certificate chain is ECDSA (P-256, P-384), which QoreScan marks quantum-vulnerable: it comes from the certificate authority, and nothing on chain depends on it. |

QoreScan says its output is an inventory aid, not a certification or an audit. CI runs the scan again on every push as a step that cannot fail the build.
