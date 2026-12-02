/**
 * verify: check the testnet record from public endpoints only. No keys, no accounts file, no contract build.
 *
 *   pnpm verify            read both ledgers and print every check; exit 0 only when none fails
 *   pnpm verify --record   also write the summary to evidence/verify.json
 *
 * For every retirement on the EVM side it reads the Native receipt and compares sender, note and amount. It checks
 * minted - retired = supply, that the retirements add up to the retired total, and that each case recorded in
 * evidence/testnet.json ended the way it says: case A succeeded and added a receipt, the others reverted and left
 * the receipts book unchanged. For cases J and J2 it also reads the fee recipient's bank balance around the block.
 * For case K it reads the holder as it is today (its ML-DSA-87 key, sequence, EVM nonce, uqor, certificates, window)
 * and looks up each of the five attempts, which must be in no block.
 * When evidence/live.json exists it also reads back every transaction the public Try it
 * page sent in that record. When evidence/seal.json exists it checks the sealed site details (decision 0046).
 * Last, every Mentari account in config/app.json `evmWindows` must have no live EVM window today (decision 0050).
 * When evidence/v2.json exists it checks Mentari v2 and its Native registry (decision 0047).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { evmToQor } from "@qorechain/sdk";
import { bankChecks, bankReader } from "./src/bank-fee.js";
import { bookReader } from "./src/book.js";
import { classicKChecks, classicKReader } from "./src/classic-k-verify.js";
import { restLane } from "./src/lane.js";
import { liveChecks, type LiveRecord } from "./src/live.js";
import { loadAppConfig } from "./src/config.js";
import { writeEvidence } from "./src/evidence.js";
import { mentariReader } from "./src/mentari-reader.js";
import { publicClient } from "./src/rpc.js";
import { sealChecks, sealReader, type SealRecord } from "./src/seal-verify.js";
import { windowChecks, windowReader } from "./src/windows-verify.js";
import { receiptsReader, v2Reader } from "./src/v2-reader.js";
import { receiptsChecks, v2Checks, type ReceiptsEvidence, type V2Evidence } from "./src/v2-verify.js";
import { formatReport, runVerify, summarise, type RecordedCase, type RecordedEntry } from "./src/verify.js";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const CONCURRENCY = 4;

async function main(): Promise<void> {
  const app = loadAppConfig() as ReturnType<typeof loadAppConfig> & {
    native: { receiptsBook: string };
    nativeRoute: { revertCodespace: string };
    nativeLane: { denom: string };
    evmWindows: { accounts: { key: string; address: string }[] };
  };
  const testnet = JSON.parse(readFileSync(join(repoRoot, "evidence", "testnet.json"), "utf8")) as { cases: (RecordedCase | RecordedEntry)[] };
  const pub = publicClient(app.network.evmRpc, app.network.evmChainId);
  const book = bookReader({ rest: app.network.rest, book: app.native.receiptsBook });
  const mentariNative = evmToQor(app.contracts.mentari);

  console.log(`Mentari ${app.contracts.mentari} (${mentariNative})`);
  console.log(`EVM ${app.network.evmRpc} · REST ${app.network.rest}\n`);
  const checks = await runVerify(mentariReader(pub, app.contracts.mentari), book, {
    mentari: app.contracts.mentari,
    atomicityProbe: app.contracts.atomicityProbe,
    mentariNative,
    receiptsBook: app.native.receiptsBook,
    cases: testnet.cases,
    concurrency: CONCURRENCY,
  });
  checks.push(...(await bankChecks(bankReader({ rest: app.network.rest }), testnet.cases)));
  const lane = restLane({ rest: app.network.rest, denom: app.nativeLane.denom, waitMs: 0, pollMs: 0 });
  checks.push(...(await classicKChecks(classicKReader({ lane, rest: app.network.rest, pub, mentari: app.contracts.mentari }), testnet.cases)));
  const livePath = join(repoRoot, "evidence", "live.json");
  if (existsSync(livePath)) {
    const live = JSON.parse(readFileSync(livePath, "utf8")) as LiveRecord;
    const evm = mentariReader(pub, app.contracts.mentari);
    checks.push(...(await liveChecks(evm, book, live, [app.contracts.mentari, app.contracts.atomicityProbe], app.nativeRoute.revertCodespace)));
  }
  const sealPath = join(repoRoot, "evidence", "seal.json");
  if (existsSync(sealPath)) {
    const rec = JSON.parse(readFileSync(sealPath, "utf8")) as SealRecord;
    const { memoPrefix } = (JSON.parse(readFileSync(join(repoRoot, "config", "seal.json"), "utf8")) as { seal: { memoPrefix: string } }).seal;
    checks.push(...(await sealChecks(sealReader(app.network.rest, repoRoot), rec, memoPrefix)));
  }
  checks.push(...(await windowChecks(windowReader(app.network.rest), app.evmWindows.accounts)));
  // Mentari v2 on the receipts book (decision 0047): checked once its proofs are in evidence/v2-receipts.json.
  const v2rPath = join(repoRoot, "evidence", "v2-receipts.json");
  if (existsSync(v2rPath)) {
    const ev = JSON.parse(readFileSync(v2rPath, "utf8")) as ReceiptsEvidence;
    const reader = receiptsReader({ rest: app.network.rest, pub, contract: ev.mentariV2, guard: ev.guard, book: ev.nativeTarget });
    checks.push(...(await receiptsChecks(reader, ev)));
  }
  // Mentari v2 (decision 0047): checked once its proofs are recorded in evidence/v2.json.
  const v2Path = join(repoRoot, "evidence", "v2.json");
  if (existsSync(v2Path)) {
    const ev = JSON.parse(readFileSync(v2Path, "utf8")) as V2Evidence;
    checks.push(...(await v2Checks(v2Reader({ rest: app.network.rest, pub, mentariV2: ev.mentariV2, registry: ev.registry }), ev)));
  }
  console.log(formatReport(checks));

  const summary = summarise(checks);
  if (process.argv.includes("--record")) {
    const block = await pub.getBlockNumber();
    writeEvidence(join(repoRoot, "evidence", "verify.json"), {
      readAt: new Date().toISOString(),
      evmRpc: app.network.evmRpc,
      rest: app.network.rest,
      evmBlock: Number(block),
      ...summary,
      checkList: checks,
    });
    console.log("wrote evidence/verify.json");
  }
  process.exitCode = summary.failed === 0 && summary.passed > 0 ? 0 : 1;
}

main().catch((err: unknown) => {
  console.error(`verify: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
