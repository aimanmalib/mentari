/**
 * pq-status: `qore pq status` (@qorechain/qore-cli) on every Native press recorded in evidence/live.json.
 *
 *   pnpm pq-status     print one line per press; exit 0 only when every press is hybrid-signed and verified
 *
 * Read only, no key. Part of `pnpm demo`, after `pnpm verify`.
 */
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { formatPqStatus, nativePresses, readPqStatus, type LivePress } from "./src/pq-status.js";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const qore = createRequire(import.meta.url).resolve("@qorechain/qore-cli/dist/bin.js");
const run = promisify(execFile);

async function main(): Promise<void> {
  const live = JSON.parse(readFileSync(join(repoRoot, "evidence", "live.json"), "utf8")) as { runs: LivePress[] };
  const presses = nativePresses(live.runs);
  const rows = await readPqStatus(presses, async (hash) => {
    const { stdout } = await run(process.execPath, [qore, "pq", "status", hash, "--network", "testnet", "--json"], {
      timeout: 60_000,
    });
    return JSON.parse(stdout);
  });
  const { lines, ok } = formatPqStatus(rows);
  for (const l of lines) console.log(l);
  process.exitCode = ok ? 0 : 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
