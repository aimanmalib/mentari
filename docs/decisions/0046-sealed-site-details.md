# 0046. Site details sealed with QoreSeal to the registrar's ML-KEM-1024 key, with only a hash on chain

Date: 2026-12-02. Status: accepted. Follows decisions 0002 (accounts and keys) and 0024 (verify from public endpoints).

## Context

A real renewable-energy certificate registry knows where every generating site is and who owns it: under the I-REC
Standard, issuers register production devices and their owners, and a certificate conveys where the electricity was
produced (https://www.trackingstandard.org/product-code/electricity/, read 2026-12-02). For a home rooftop that is personal data. A public chain
must not hold it in the clear, but a registry that keeps it in a private database loses the property Mentari is
about: anyone can check that the record was not changed afterwards.

QoreChain has a KEM key registry (`x/pqc`, `MsgRegisterKEMKey`, read at `/qorechain/pqc/v1/kem/{address}`): an
account publishes one ML-KEM-1024 key, and anyone can encrypt to it. `@qorechain/qoreseal` builds envelopes for it.

## Decision

`pnpm seal` (`scripts/seal.ts`, `scripts/src/seal.ts`, settings in `config/seal.json`):

1. derives the registrar's QoreSeal keys from the shared phrase (`deriveSealKeys`, index 1, the registrar's account
   index) and registers the ML-KEM-1024 public key with one hybrid-signed `MsgRegisterKEMKey` from the registrar,
   unless the chain already holds that exact key; a different key stops the run;
2. reads the key back from the chain and seals each system's details to THAT key (ML-KEM-1024 only mode: the
   registrar publishes no X25519 recipient card). The additional authenticated data is
   `mentari|<chain id>|<contract>|site:<label>`, so an envelope cannot be passed off as another site's;
3. seals one sample envelope to the registrar and to a "public sample reader" whose seed is in `config/seal.json` on
   purpose, so anyone can watch an envelope open in the browser;
4. writes the envelopes to `evidence/seal/` and anchors them: one hybrid-signed Native transaction from the registrar
   (1 uqor to itself) whose memo is `mentari-seal/v1 sha256:` + the SHA-256 of the `label:sha256` lines of every
   envelope. `evidence/seal.json` records the key hash, both transactions and the envelope list.

The site details themselves are invented (the meters are simulated, `config/meter.json`) and live in a file next to
the accounts file, mode 600, outside the repository. They never enter git.

`pnpm verify` checks, with no key: the registrar's registered key is the recorded one, each envelope file is the
recorded bytes and its QoreSeal recipient hint names that key, and the anchor is in a block, hybrid-signed by the
registrar, with the memo recomputed from the files. On Verify, the browser runs the same checks from the public REST
endpoint (through the site's read-only proxy), opens the sample envelope with the published sample key, and lets the
registrar open the real envelopes with the registrar's QoreSeal seed, which never leaves the browser.

Recorded on 2026-12-02 on the testnet: key registration `D9D48440…5DBB4` (block 11146882), anchor `578D3B2B…71D9`
(block 11146885), 4 envelopes.

## What it does not do

- Only the details are confidential. That a site exists, its capacity, its readings and its meter key stay public,
  as they must for anyone to check a certificate.
- The anchor proves the envelopes existed unchanged since that block. It does not prove the details inside are true:
  a registry still has to inspect the site.
- The Mentari contract does not read the envelopes or the anchor (it is deployed and stays unchanged, decision 0004).
- Losing the shared phrase loses the registrar's QoreSeal key with every other key. QoreSeal 0.1.0 is pending
  external review.

## Way back

Delete `evidence/seal.json`: `pnpm verify` and the Verify panel skip the checks. `MsgRemoveKEMKey` from the registrar
withdraws the key; the anchor transaction stays on chain and points at nothing.
