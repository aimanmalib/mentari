/**
 * mcp-check: read Mentari through QoreChain's MCP server, as an AI assistant would (docs/mcp.md).
 *
 *   pnpm mcp-check     start @qorechain/mcp in this process, connect an MCP client to it, and compare its answers
 *                      with direct reads; exit 0 only when all agree
 *
 * Read only, no key.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "@qorechain/mcp";
import { parseAbi, type Address } from "viem";
import { loadAppConfig } from "./src/config.js";
import { formatMcpCheck, runMcpCheck, type CallTool } from "./src/mcp-check.js";
import { nativePresses, type LivePress } from "./src/pq-status.js";
import { publicClient } from "./src/rpc.js";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const abi = parseAbi([
  "function minted() view returns (uint256)",
  "function retired() view returns (uint256)",
  "function retirementsCount() view returns (uint256)",
]);

async function main(): Promise<void> {
  const app = loadAppConfig();
  const testnet = JSON.parse(readFileSync(join(repoRoot, "evidence", "testnet.json"), "utf8")) as { contracts: { mentari: Address } };
  const live = JSON.parse(readFileSync(join(repoRoot, "evidence", "live.json"), "utf8")) as { runs: LivePress[] };
  const press = nativePresses(live.runs).at(-1);
  if (!press) throw new Error("evidence/live.json has no Native press");

  const server = createServer({ defaultNetwork: "testnet" });
  const client = new Client({ name: "mentari-mcp-check", version: "1.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  try {
    const tools = (await client.listTools()).tools.map((t) => t.name);
    const call: CallTool = async (name, args) => {
      const r = await client.callTool({ name, arguments: args });
      if (r.isError) throw new Error((r.content as { text?: string }[])[0]?.text ?? `${name} failed`);
      return r.structuredContent as Record<string, unknown>;
    };
    const pub = publicClient(app.network.evmRpc, app.network.evmChainId);
    const checks = await runMcpCheck({
      tools,
      call,
      block: await pub.getBlockNumber(),
      direct: (fn, block) => pub.readContract({ address: testnet.contracts.mentari, abi, functionName: fn, blockNumber: block }),
      contract: testnet.contracts.mentari,
      pressHash: press.hash,
    });
    for (const l of formatMcpCheck(checks)) console.log(l);
    process.exitCode = checks.every((c) => c.ok) ? 0 : 1;
  } finally {
    await client.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
