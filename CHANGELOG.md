# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). The testnet contracts cannot be upgraded: a fix to a deployed
contract is a new deployment, listed here with its new address.

## [Unreleased]

## [1.3.0] - 2026-12-02

Mentari v2 next to v1, Pay and retire, the "No EVM window is open" panel, the QCAI audit answered, and the numbers
of 2 December. Mentari v1 and AtomicityProbe are unchanged at their addresses; `evidence/` only gained files. Public CI run
[46920461866](https://github.com/aimanmalib/mentari/actions/runs/46920461866): 160 Foundry, 14 Rust, 829 vitest (263
server, 327 site, 239 scripts) and 30 browser tests, line coverage of `contracts/src` 99 %. `pnpm verify`: 167 of 167
checks at EVM block 11,154,992 (`evidence/verify-2026-12-02.json`).

### Added

- Mentari v2 next to v1 (decision 0047; v1, its addresses and evidence cases A to K are unchanged).
  `MentariV2Core` takes the holder's ML-DSA-87 signature for every retirement and transfer, over plain text in
  QoreSign's message format (`qorechain-msg-v1|qorechain-diana|…`), checked with `pqcVerify`, with a nonce and a
  deadline; `msg.sender` is never the authority. Every claim names its vintage (one system, one UTC day). Holders are
  checked by asset-kit's `QoreChainHybridHolderGuard` at `0x1b2c6188fab4fb6f9cb7b115b4e917eeb07f1745`, whose ownership
  was renounced (vendored unmodified in `contracts/vendor/`).
- `MentariV2Receipts` at `0xa38b5261c463f581d1d721fe2fd4e73f406fe2dc`: writes an `MTR2` note to the shared
  `qday-receipts` book in the same transaction and refuses over-retirement on the EVM lane. Proofs in
  `evidence/v2-receipts.json`: a signed transfer, a signed retirement (receipt 130), an over-retirement refused
  (`VintageExhausted`) and a claim signed with the wrong key refused (`BadSignature`).
- `MentariV2` at `0x1a26e74203f7a06abb4d67bc1ac68e9ce0c4efd3` and Mentari's own CosmWasm contract
  `native/contracts/mentari-registry` (sha256 `6959d5a3…bbe7`, reproducible with `native/scripts/build.sh`), which
  refuses to retire a vintage past what its meter attested. Live since 2 December, 21:15 UTC: stored by the
  QoreChain team's proposal #71 (a resubmission of #70, which got no votes) and put on the bridge allowlist by
  #72. Proofs in `evidence/v2.json`: a retirement recorded by the registry, an over-retirement refused by the
  registry (the whole transaction reverted) and a direct write to the registry refused.
- Try it: "Retire with your post-quantum signature" (`/try#pq-retire`) shows the exact text the demo account's
  ML-DSA-87 key signed, and the receipt it wrote. `POST /api/demo/v2/<registry|receipts>/<retire|over>`, each target off
  until its proofs are recorded (`config/v2.json` `demo.enabled`).
- Verify lists each v2 deployment's recorded proofs; `pnpm verify` checks the receipts deployment from public endpoints
  (guard without owner, book target, totals, each retirement's `MTR2` receipt, each proof's result).
- `pnpm v2` (deploy, register, attest, prove, stock-demo) and `pnpm registry` (governance proposals, instantiate2, bind).
  The test gate runs the registry's Rust tests (`cargo test --locked`).
- `@qorechain/qoresign` 0.2.0 in `scripts/`.
- "Pay and retire, all or nothing" on Try it (`/try#pay`): one Native transaction from the demo account with a
  `MsgSend` of 0.01 QOR to the producer and a `MsgCrossVMCall` into `Mentari.retire`; its twin asks for 1 Wh more than
  the account holds, the contract refuses with `InsufficientBalance`, and the payment is undone. The answer carries the
  producer's balance before and after (decision 0051).
- "No EVM window is open" on Verify (`/verify#windows`): all nine Mentari accounts' EVM windows read live from
  `/qorechain/pqc/v1/evm_window/{address}`; `pnpm verify` checks the same nine (decision 0050).
- `docs/AUDIT.md`: two QCAI runs on the deployed source (scores 82 and 78), every finding answered with its code and
  tests, and six regression tests in `contracts/test/audit/`. The deployed contracts did not change.
- `evidence/qorex-real.json` and ADR 0042: retirement 38 signed by the real QoreX 0.4.6 extension.
- `pnpm fund` tops the demo account up to its QOR and certificate targets (`funding.demoRoles`, `funding.certificates`).
- The self-test also fails when the newest meter reading is more than about 36 hours old (`selftest.meterMaxAgeBlocks`).
- A "Built on QoreChain" badge in both READMEs, a timed video link and a "Judges in 3 minutes" heading at the top.
- `evidence/verify-2026-12-02.json`: the `pnpm verify` run of 2 December (167 of 167).

### Changed

- Demo budget for the judging days (decision 0049): `demo.perDay` 40 → 150, `demo.minSenderBalanceQor` 8 → 120,
  `funds.warnQor` 20 → 130. Per-IP and concurrency limits unchanged.
- Every explorer link, on the site and in both READMEs, opens on Testnet (`?network=testnet`).
- Verify and Retirements ask eight `Retired` log windows at once and stop after 8 s: 92 s and 81 s before any data on a
  phone became 12 s and 16 s (decision 0053).
- README, README.ms, AI_USAGE.md and the slides carry the chain and test numbers of 2 December; the README screenshots
  were captured again.


## [1.2.0] - 2026-12-02

Two buttons that let a visitor play the attacker on the live testnet. The contracts and their addresses are the same
as in 1.0.0; nothing in `evidence/` changed.

### Added

- "Steal it with the classical key" on Try it (`/try#steal`, linked from the home page): `POST /api/demo/steal` runs
  the five case K attempts again, signed with the case K account's secp256k1 key alone, and answers with the chain's
  words and the account before and after. The server holds only that key (`classic-k.json`, written by
  `pnpm classic-k-key`). Recorded case K is shown when the drill cannot run (decision 0044).
- "Forge a meter reading" on Try it (`/try#forge`): the browser makes an ML-DSA-87 key, signs
  `Mentari.attestMessage` for the newest accepted reading's system and day, gets "valid" from the chain's `pqcVerify`,
  and runs `Mentari.attest` as an `eth_call` one block before the real reading: `BadSignature(meter)`. No wallet, no
  transaction (decision 0045). `config/app.json` `network.pqcVerify` names the precompile.
- A "Try to steal it yourself" section in both READMEs, and a line for it in the judging criteria table.

### Changed

- `pnpm classic-k` and the server share one function for the EVM attempt (`tryEvm` in `scripts/src/classic-k.ts`).
- `deploy.freezeAfter` is 2026-12-02T21:30:00Z (was 17:59:00Z).
- The real-signature tests in `web/test/readings.test.ts` allow 30 s, as they timed out at 5 s on a loaded machine.

## [1.1.1] - 2026-12-01

The version on `main` when submissions close. Documentation and counts only: the contracts, server and site are the
same as in 1.1.0.

### Changed

- The README, `docs/TESTING.md`, `AI_USAGE.md` and the slides carry the test counts of public CI run 46578519682:
  115 Foundry, 694 vitest (230 server, 268 site, 196 scripts) and 16 browser tests.
- `AI_USAGE.md` and the AI usage slide count the builder sessions up to 1 December 2026 (52: 37 accepted, 11 not
  accepted, 4 waited), and the table lists the three newer sessions that were not accepted. The slide PDF is printed
  again.

## [1.1.0] - 2026-12-01

The contracts and their addresses are the same as in 1.0.0. This release
adds case K, a table of cross-VM evidence for a manual check, the full-size video and a home page that shows both
ledgers in the first screen.

### Added

- A full-size copy of the demo video on the demo site, linked under the home page poster and from both READMEs
  (decision 0032).
- Case K (`pnpm classic-k`, decision 0043): five actions on an account with a registered ML-DSA-87 key, each signed
  with its secp256k1 key alone (a bank send, an EVM retire, an EVM transfer, opening an EVM window, registering a new
  ML-DSA-87 key). The testnet refused all five; the record is in `evidence/testnet.json`.
- A "Cross-VM evidence for the manual check" table in both READMEs, right after the 3-step check: the contracts,
  the allowlist entry, cases A to D and H, and the Native bank balance moving in the same transaction (cases J and J2).
  A README test checks that every hash and `qor1` address in it is one the evidence files record.
- `pnpm verify` checks case K again with no keys: none of the five attempts is in a block, and the holder still has
  its registered ML-DSA-87 key, the same sequence and nonce, no window, and no less uqor or certificates (123 checks).
  A "Case K" section in both READMEs and threat T13 in `docs/threat-model.md`.

### Changed

- The home page names who the site is for and reads both ledgers from the chain in the first screen; on a phone
  one line under the action gives the retirement count and the verdict. The video poster follows, then a short "The
  problem" band. The nav stays on one line on a phone, and the site has a `/favicon.ico`. The README screenshots were
  taken again from the deployed page.
- The AI disclosure says only what the records show. `AI_USAGE.md` now says the requirements document reached the
  builder under a standing rule, not after a hand approval; that an agent session in my logged-in browser claimed the
  test funds and uploaded the video; and that the final cut was checked by transcription, not watched end to end.
  Decision 0032 and both READMEs follow it, and `config/stale-phrases.json` keeps the old sentences out.
- The README, the slides and the test table carry the counts of 28 November: 123 of 123 checks, 28 retirements,
  14,000 Wh retired, 927,016 Wh minted, 682 vitest tests.

## [1.0.0] - 2026-11-25

The version submitted to Build Before Q-Day.

### Fixed

- Retirements and Verify show transaction links again. The public node refuses log searches over 10,000 blocks, so
  the site now searches back in 10,000-block windows (`config/limits.json` `evm`). Retirements sent from the Native
  lane have no EVM transaction; their receipt now links the Native transaction that wrote it, through
  `/go/receipt/<id>` on the server (decision 0034).
- Transaction links open the explorer on the right record. The explorer's transaction page takes the Cosmos hash, so
  an EVM hash now goes through `/go/tx/<hash>` on the server, which looks up the Cosmos transaction and redirects. A
  short note next to the links says the explorer opens on mainnet and to click Testnet once (decision 0033).

### Changed

- The home page poster and both READMEs open the demo video on YouTube (`config/app.json` `web.links.video`). The MP4
  copy stays in `docs/video/` and is still linked from the README header.
- The README credits and `NOTICE` name the three fonts and their licence (SIL Open Font License 1.1).
- The slides follow the five official judging criteria. Slides 2 to 7 each name one criterion and its weight; a new
  slide shows the Native lane (cases H, J and J2), the post-quantum slide shows case I and the explorer label, and the
  screenshots were taken again from the public site. `web/test/deck.test.ts` fails when a criterion has no slide.

- The daily meter job sends `attest` from the Native lane (`config/app.json` `nativeRoute.meter` on), so the 00:20
  UTC run no longer needs an EVM window. It was left off until cases E and F were recorded (decision 0026).
- `nativeRoute.attestGas` is 900,000, down from 2,000,000: three `attest` calls from the Native lane used 640,824
  to 641,121 gas, and the whole limit is paid (decision 0031).

### Added

- `pnpm bank-fee` records cases J and J2: a 0.1 QOR fee `MsgSend` and a `retire` call in one hybrid-signed
  Native transaction. In J both run; in J2 the retire reverts and the fee transfer is undone with it. `pnpm verify`
  reads the recipient's balance around each block (decision 0041).
- `deploy/selftest.sh` checks the live demo every 6 hours while it is judged: honest status, the demo sender above
  20 QOR, and the full public `verify`. `deploy/deploy.sh` refuses a new deploy after `deploy.freezeAfter` unless the
  judges ask for a change (decision 0040).

- A demo video, built from full-page captures of the live site with real clicks (one "Retire
  now" and the three failure buttons), excerpts of `evidence/testnet.json` and one real `pnpm verify` run. The narration
  is an AI clone of my own voice; the music is by Sascha Ende (CC BY 4.0). The workspace `video/` is not in git
  (decision 0032). The first cut was about 103 seconds; the film linked from both READMEs and on YouTube is 158.5
  seconds, timed from the narration (decision 0039).
- Cases E (a reading signed with another account's key, `BadSignature`) and F (one watt-hour over the capacity,
  `WhOutOfRange`) are recorded in `evidence/testnet.json`; both reverted with the receipt count unchanged, so all of A
  to H are on the testnet. Case H step 1 was sent again for a day without a reading and was accepted: `attest` from
  the Native lane with no EVM window minted 49,082 Wh. `pnpm verify` passed 73 of 73 checks.
- The failure buttons (cases B, C, D) and the wallet grant are sent from the Native lane too, each as one
  hybrid-signed `MsgCrossVMCall`, so no demo button needs the EVM window. `/api/demo/status` reports each job's lane,
  whether it can send now and why not, the sender balance and the EVM window; it no longer says ready when the window
  has expired. Switches and gas limits in `config/app.json` `nativeRoute` (decision 0030).
- Cover image `brand/mentari-cover.png` (1920 × 1080) for the project page: the name, the tagline and a shot of the
  live registry page, drawn by `pnpm --filter @mentari/web cover` from the site's own colours and fonts. Size, page and
  texts come from `config/app.json` `web.cover` and the locale files (decision 0028).
- `evidence/live.json`: the Try it buttons pressed on the public site in Chromium and WebKit (iPhone 13), in English
  and Malay. "Retire now" succeeded 5 times in a row, each moving both ledgers by one; each failure button moved
  neither. `pnpm verify` checks the record and reads all 8 transactions back from the testnet (decision 0027).
- "Retire now" is sent from the Native lane: one hybrid-signed `MsgCrossVMCall` from the demo account, with no EVM
  window. The Try it panel shows the Native transaction. `config/app.json` `nativeRoute` switches the route per job
  ("Retire now" on, the daily meter off for now); the failure buttons stay EVM transactions. The key files now carry the
  ML-DSA-87 key pair, and `pnpm testnet --keys` rewrites them (decision 0026).
- `pnpm native-entry` records case H in `evidence/testnet.json`: calls into Mentari sent as hybrid-signed
  `MsgCrossVMCall` from an account with no EVM window. `retire`, with its bridge call, was accepted (retirement 5,
  receipt 14); `attest` reached the contract and reverted there. `pnpm verify` checks each step's Cosmos transaction
  and the receipt count. Write-up in `docs/findings.md` (decision 0025).
- `pnpm verify` checks the testnet record from public endpoints, with no key: every retirement against its Native
  receipt, minted - retired = supply, and each recorded case. `pnpm demo` installs the scripts in a fresh clone and
  runs it. The first run passed 28 of 28 checks (`evidence/verify.json`, decision 0024).
- `pnpm cases` records the testnet cases in `evidence/testnet.json`: a retirement that writes one receipt (A), and
  refusals that leave both ledgers unchanged (B, C, D, E2, G so far; E and F need a finished day without a reading).
  Each record has the EVM and Cosmos transaction hashes, the block, and the receipt count before and after
  (decision 0023).
- EVM windows in `config/app.json` can be scoped to named contracts; the demo sender's window reaches only `Mentari`
  and `AtomicityProbe` (decision 0023).
- Testnet deployment: `Mentari` at `0xf5cb2c6048a7ce8c5a7accc66eb8efc33942a448` and `AtomicityProbe` at
  `0x7438df055f0d96e6ba1b9ac8e7334a1be56130e4` on the Diana testnet, three simulated meters registered and three
  backfilled days attested for each. `evidence/deploy.json` lists every transaction (decision 0021).
- `pnpm native record` writes the public state of every account to `evidence/accounts.json`; the first record shows
  the eight accounts funded, each with a registered ML-DSA-87 key and a proof of possession (decision 0020).
- `deploy/funds.sh`: a low-funds watch for cron that reads public balances only and warns once when an account that
  pays for the demo drops below the line in `config/app.json` (decision 0020).
- Link preview tags: the page title, description, Open Graph and X card tags, a canonical link and an Apple touch icon
  link are written into the page head at build time from `config/app.json` `web.share` and the default locale's
  `meta` texts (decision 0018).
- Link preview image (`web/public/og.png`, 1200 × 630) and Apple touch icon (180 × 180), drawn from the site's own
  fonts, colours and brand mark by `pnpm --filter @mentari/web og` and committed (decision 0018).
- `Mentari` contract: systems registered with an ML-DSA-87 signature, daily meter readings checked with `pqcVerify`,
  transfers only to accounts with a registered post-quantum key, and `retire`, which burns and writes a receipt into
  the Native `qday-receipts` contract through the Cross-VM bridge in one transaction.
- `AtomicityProbe` demo contract for the three failure cases.
- Contract libraries for the bridge call, the receipt note, the reply reader and the post-quantum precompiles, with
  mocks of the bridge and the precompiles for tests.
- 115 Foundry tests: unit, 16 fuzz tests and 4 invariants; line coverage of `contracts/src` 99 %.
- Node server: the site, a read-only `/lcd` proxy with an allowlist, the demo sender with rate limits and an off switch,
  client IP from Cloudflare only, `/healthz`.
- Site in English and Bahasa Melayu: Registry, Retirements, Verify, Try it and How it works, on labelled sample data
  until the contracts are deployed.
- Container image, deploy script with rollback, health watch, and CI on GitHub Actions.
- `pnpm testnet`: one command deploys the contracts when the config names none, registers the simulated meters,
  backfills their readings, and writes the addresses and the meter keys file (outside the repository).
- `pnpm native`: gets the accounts ready on the Native lane before any EVM transaction. It tops each account up to
  its target from the funder in one transaction, registers each account's ML-DSA-87 key with a proof of possession,
  opens or closes the EVM window named in `config/app.json`, and reports balances, keys and windows (ADR 0016).
- "Retire from your own wallet" on the Try it page: connect QoreX with `@qorechain/qorex-rainbowkit`, ask the demo
  account for 500 Wh (`POST /api/demo/grant/<address>`), and retire from the wallet. QoreX does not sign EVM
  transactions yet, and the page says so. Browser tests with `@qorechain/qorex-wallet-mock` in Chromium and WebKit.
- README in English and Bahasa Melayu, `AI_USAGE.md`, architecture, threat model and community files.
- Simulated meter readings from a seeded model in `config/meter.json`, and the exact bytes a meter or the registrar
  signs, checked against the contract with fixed hashes on both sides (ADR 0011).
- A chain driver that deploys the contracts, registers the systems and attests the finished days, reading the chain
  first so a second run sends nothing, and simulating each call before sending it (ADR 0012).
- A daily meter run in the server: once at start, then each day at the UTC time in `config/meter.json`, with a retry
  after a failure and an off switch. It stays off until the contracts and meter keys are configured (ADR 0013).
- The live job behind that run: it reads each system's meter from the chain, signs yesterday's reading with that
  meter's ML-DSA-87 key from a key file in the read-only key folder, and sends what is missing. The server is now
  bundled with esbuild into one file, so the image still has no `node_modules` (ADR 0014).
- The live demo sender: once both contracts and the demo account's key file are in place, "Retire now" and the three
  failure buttons send real testnet transactions from the demo account and wait for them to be mined. `pnpm testnet`
  writes that key file beside the meter keys (ADR 0017).
- Eight slides in `deck/` (HTML source and PDF), linked from the README and the site footer.

### Changed

- Live demo sends are switched off in `config/limits.json` until the demo account holds certificates (decision 0022).
- Live demo sends are on again, and each failure button uses a 1,500,000 gas limit instead of 3,000,000, because the
  chain charges a failed transaction at least half its limit (decision 0023).
- The site reads the testnet contracts instead of sample data (decision 0021).
- The judge slides are generated from `deck/kandungan.json` by the judge-pack deck engine, with the site's own
  colours and fonts, and printed to `docs/deck.pdf`. A test checks that the PDF and the slide source match the hashes
  the engine recorded, and that the test-count tiles match the README (decision 0019).

### Removed

- The hand-written slides (`deck/deck.css`, `deck/deck.js`, `deck/img/sun.svg`) and the PDF printed from them.

### Fixed

- A failed or timed-out demo send answers 503 so Cloudflare keeps the reason and hash in the body (decision 0022).

[Unreleased]: https://github.com/aimanmalib/mentari/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/aimanmalib/mentari/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/aimanmalib/mentari/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/aimanmalib/mentari/releases/tag/v1.0.0
