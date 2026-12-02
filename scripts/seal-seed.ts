/**
 * seal-seed: write the registrar's QoreSeal seed to a file the registrar keeps (decision 0046).
 *
 *   MENTARI_ACCOUNTS=/abs/accounts.json pnpm seal-seed /abs/path/outside/the/repo/registrar-seal-seed.txt
 *
 * The seed (64 hex characters) opens the sealed site details on the Verify page, in the browser. It is derived from
 * the shared phrase (config/seal.json `seal.sealIndex`), written with mode 600, refused inside the repository and
 * never printed. Only the file path is.
 */
import { deriveSealKeys, toHex } from "@qorechain/qoreseal";
import { constants, closeSync, openSync, readFileSync, writeSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { accountsPath, readAccountsFile } from "./src/accounts.js";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

function main(): void {
  const out = process.argv[2];
  if (!out || !isAbsolute(out)) throw new Error("give an absolute output path outside the repository");
  const rel = relative(resolve(repoRoot), resolve(out));
  if (!rel.startsWith("..") && !isAbsolute(rel)) throw new Error("the output path is inside the repository");
  const { sealIndex } = (JSON.parse(readFileSync(resolve(repoRoot, "config/seal.json"), "utf8")) as { seal: { sealIndex: number } }).seal;
  const { mnemonic } = readAccountsFile(accountsPath(process.env, repoRoot));
  const fd = openSync(out, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
  try {
    writeSync(fd, toHex(deriveSealKeys({ mnemonic, index: sealIndex }).seed) + "\n");
  } finally {
    closeSync(fd);
  }
  console.log(`wrote ${out} (mode 600)`);
}

try {
  main();
} catch (err) {
  console.error(`seal-seed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
