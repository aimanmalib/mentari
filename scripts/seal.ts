/**
 * seal: publish the registrar's ML-KEM-1024 key and seal each site's details to it (decision 0046).
 *
 *   MENTARI_ACCOUNTS=/abs/accounts.json pnpm seal            (MENTARI_SITES=/abs/sites.json to choose the private file)
 *
 * 1. Registers the registrar's ML-KEM-1024 key with one hybrid-signed `MsgRegisterKEMKey`, unless the chain already
 *    holds that exact key. A different key stops the run.
 * 2. Reads the key back from `/qorechain/pqc/v1/kem/{address}` and seals each site's details to THAT key, plus one
 *    sample envelope that the published sample reader key can also open.
 * 3. Writes the envelopes to evidence/seal/ and anchors the SHA-256 of their list in the memo of one hybrid-signed
 *    Native transaction from the registrar (1 uqor to itself), then records everything in evidence/seal.json.
 * The site details file stays outside the repository (mode 600); nothing about any key is printed.
 */
import { deriveSealKeys, fromHex, recipientOf, sealKeysFromSeed } from "@qorechain/qoreseal";
import { fetchMlkemPublicKey } from "@qorechain/qoreseal/network";
import { EthNativeSigner, msg, resolveSignBytesVersion, KEM_ALGORITHM_ML_KEM_1024 } from "@qorechain/sdk";
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { accountsPath, readAccountsFile } from "./src/accounts.js";
import { loadAppConfig } from "./src/config.js";
import { feeForGas, type NativeSettings } from "./src/native.js";
import { anchorMemo, sampleSites, sealSite, sha256Hex, type SealConfig, type SiteDetails } from "./src/seal.js";
import { nativeSession } from "./src/session.js";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const SEAL_JSON = join(repoRoot, "config/seal.json");
const OUT_JSON = join(repoRoot, "evidence/seal.json");
const OUT_DIR = join(repoRoot, "evidence/seal");

function sitesFile(accounts: string): SiteDetails[] {
  const path = process.env.MENTARI_SITES ?? join(dirname(accounts), "mentari-sites.json");
  if (!existsSync(path)) {
    const meter = JSON.parse(readFileSync(join(repoRoot, "config/meter.json"), "utf8")) as { systems: { id: number; label: string }[] };
    writeFileSync(path, JSON.stringify(sampleSites(meter.systems), null, 2) + "\n", { mode: 0o600 });
    console.log(`wrote invented site details to ${path} (mode 600)`);
  }
  chmodSync(path, 0o600);
  return JSON.parse(readFileSync(path, "utf8")) as SiteDetails[];
}

async function main(): Promise<void> {
  if (existsSync(OUT_JSON) && !process.argv.includes("--again"))
    throw new Error("evidence/seal.json exists; pass --again to seal and anchor a new set");
  const app = loadAppConfig() as ReturnType<typeof loadAppConfig> & NativeSettings;
  const cfg = (JSON.parse(readFileSync(SEAL_JSON, "utf8")) as { seal: SealConfig }).seal;
  const accounts = accountsPath(process.env, repoRoot);
  const { mnemonic } = readAccountsFile(accounts);
  const sites = sitesFile(accounts);
  const session = await nativeSession(app, mnemonic, [cfg.role]);
  const actor = session.byRole(cfg.role);
  const lane = session.ctx.lane;
  const rest = app.network.rest;
  const chainId = app.network.chainId;
  const version = await resolveSignBytesVersion({ chainId, rest });
  const signer = new EthNativeSigner(session.accounts[cfg.role]!, { signMode: "hybrid", signBytesVersion: version });
  const sendTx = async (messages: Parameters<typeof signer.sign>[0]["messages"], gas: number, memo = "") => {
    const acct = await lane.account(actor.cosmos);
    if (!acct) throw new Error(`${cfg.role} has no funds`);
    const fee = feeForGas(app.nativeLane, BigInt(gas));
    const { txRawBytes } = signer.sign({ chainId, messages, fee, memo, ...acct });
    return lane.broadcast(txRawBytes);
  };

  const keys = deriveSealKeys({ mnemonic, index: cfg.sealIndex });
  let registerTx: string | null = null;
  let onChain: Uint8Array | null = await fetchMlkemPublicKey({ rest, address: actor.cosmos }).catch(() => null);
  if (onChain && Buffer.compare(Buffer.from(onChain), Buffer.from(keys.mlkemPublicKey)) !== 0)
    throw new Error(`${cfg.role} ${actor.cosmos} has another KEM key registered`);
  if (!onChain) {
    const m = msg.pqc.registerKemKey({ sender: actor.cosmos, algorithmId: KEM_ALGORITHM_ML_KEM_1024, publicKey: keys.mlkemPublicKey });
    const inc = await sendTx([m], cfg.gas.registerKem);
    registerTx = inc.hash;
    console.log(`${cfg.role}: registered ML-KEM-1024 key: ${inc.hash} (block ${inc.height})`);
    onChain = await fetchMlkemPublicKey({ rest, address: actor.cosmos });
  } else console.log(`${cfg.role}: ML-KEM-1024 key already registered`);
  if (Buffer.compare(Buffer.from(onChain), Buffer.from(keys.mlkemPublicKey)) !== 0) throw new Error("registered key differs");

  const registrar = { name: cfg.role, key: { mlkemPublicKey: onChain } };
  const sample = sealKeysFromSeed(fromHex(cfg.sampleReader.seedHex));
  mkdirSync(OUT_DIR, { recursive: true });
  const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
  const sealed = sites.map((s) =>
    sealSite({ chainId, contract: app.contracts.mentari, purpose: cfg.purpose, site: s, plaintext: enc(s), recipients: [registrar], check: keys, file: `evidence/seal/system-${s.label}.qseal` }),
  );
  const sampleSite = { system: 0, label: "sample", owner: "Sample owner", address: "Jalan Contoh 1, Shah Alam", postcode: "40000", note: "A sample anyone can open with the published sample reader key." };
  sealed.push(
    sealSite({ chainId, contract: app.contracts.mentari, purpose: cfg.purpose, site: sampleSite, plaintext: enc(sampleSite), recipients: [registrar, { name: cfg.sampleReader.label, key: recipientOf(sample) }], check: sample, file: "evidence/seal/sample.qseal" }),
  );
  for (const s of sealed) writeFileSync(join(repoRoot, s.record.file), s.text + "\n");

  const envelopes = sealed.map((s) => s.record);
  const memo = anchorMemo(cfg.memoPrefix, envelopes);
  const self = { typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: actor.cosmos, toAddress: actor.cosmos, amount: [{ denom: app.nativeLane.denom, amount: "1" }] } };
  const anchor = await sendTx([self], cfg.gas.anchor, memo);
  console.log(`anchored ${envelopes.length} envelopes: ${anchor.hash} (block ${anchor.height})`);

  const out = {
    chainId,
    rest,
    contract: app.contracts.mentari,
    purpose: cfg.purpose,
    mode: "mlkem",
    registrar: { role: cfg.role, cosmos: actor.cosmos, kemSha256: sha256Hex(onChain), registerTx },
    sampleReader: { label: cfg.sampleReader.label, mlkemSha256: sha256Hex(sample.mlkemPublicKey) },
    envelopes,
    manifestSha256: memo.slice(cfg.memoPrefix.length),
    anchor: { tx: anchor.hash, height: anchor.height, memo },
    sealedAt: new Date().toISOString(),
  };
  writeFileSync(OUT_JSON, JSON.stringify(out, null, 2) + "\n");
  console.log(`wrote evidence/seal.json and ${envelopes.length} envelopes`);
}

main().catch((err: unknown) => {
  console.error(`seal: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
