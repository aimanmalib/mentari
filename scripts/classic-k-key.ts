/**
 * classic-k-key: write the live classical-key drill's key file (decision 0044).
 *
 *   MENTARI_SECRETS_DIR=/abs/key/folder pnpm classic-k-key
 *
 * Writes `classic-k.json` (mode 600) into the server's key folder with the secp256k1 key of the case K holder
 * (config/app.json `classicK.role`), derived from the shared accounts file. Only that key: the holder's ML-DSA-87
 * key stays out of the server, so the site's drill has exactly what a quantum attacker could recover.
 * Nothing about the key is printed; the output is the holder's public addresses and the file path.
 */
import { deriveUnifiedAccount } from "@qorechain/sdk";
import { fileURLToPath } from "node:url";
import type { Hex } from "viem";
import { accountsPath, readAccountsFile } from "./src/accounts.js";
import { loadAppConfig } from "./src/config.js";
import { indexOf } from "./src/session.js";
import { writeClassicKey } from "./src/setup.js";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

async function main(): Promise<void> {
  const dir = process.env.MENTARI_SECRETS_DIR;
  if (!dir) throw new Error("MENTARI_SECRETS_DIR is not set (the server's key folder)");
  const app = loadAppConfig() as ReturnType<typeof loadAppConfig> & { classicK: { role: string } };
  const { mnemonic } = readAccountsFile(accountsPath(process.env, repoRoot));
  const holder = await deriveUnifiedAccount(mnemonic, indexOf(app, app.classicK.role));
  const path = writeClassicKey(dir, repoRoot, holder.privateKey as Hex);
  console.log(`${app.classicK.role}: ${holder.cosmos} ${holder.evm}`);
  console.log(`wrote ${path} (secp256k1 key only)`);
}

main().catch((err: unknown) => {
  console.error(`classic-k-key: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
