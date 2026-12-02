import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "@qorechain/mcp";
import { describe, expect, it } from "vitest";
import { formatMcpCheck, runMcpCheck, TOOLS_USED, type CallTool } from "../src/mcp-check.js";

const CONTRACT = "0xF5cb2c6048a7CE8c5A7ACcc66eB8efc33942a448";
const PRESS = "3449E5913A0FE37E00FC47A3133ED45769D907BBE5AC2C118A9EBA15DD727B07";
const COUNTS = { minted: 1_417_797n, retired: 19_000n, retirementsCount: 38n };

// Answers shaped like @qorechain/mcp 0.1.1's read_contract and get_pq_status on 2 December 2026.
const fakeCall =
  (over: { counts?: Partial<typeof COUNTS>; tier?: string; error?: string } = {}): CallTool =>
  async (name, args) => {
    if (over.error) throw new Error(over.error);
    if (name === "read_contract") {
      const fn = String(args.function).replace("()", "") as keyof typeof COUNTS;
      const v = { ...COUNTS, ...over.counts }[fn];
      return { network: "testnet", to: CONTRACT.toLowerCase(), block: "11148464", reverted: false, decoded: [v.toString()] };
    }
    return {
      kind: "transaction",
      transaction_status: { hash: PRESS, tier: over.tier ?? "pqc", pqc_layer_count: 1, verification: { checked: true, verified: true } },
    };
  };
const base = { tools: [...TOOLS_USED, "get_block"], block: 11_148_464n, contract: CONTRACT, pressHash: PRESS };

describe("mcp-check", () => {
  it("passes when the MCP answers match the direct reads and the press is hybrid-signed", async () => {
    const seen: bigint[] = [];
    const checks = await runMcpCheck({ ...base, call: fakeCall(), direct: async (fn, b) => (seen.push(b), COUNTS[fn]) });
    expect(checks.map((c) => c.ok)).toEqual([true, true, true, true, true]);
    expect(seen).toEqual([11_148_464n, 11_148_464n, 11_148_464n]);
    expect(formatMcpCheck(checks).at(-1)).toBe("qorechain-mcp: 5 of 5 checks passed");
  });

  it("fails a counter that differs, a classical press, a missing tool and a tool error", async () => {
    const differ = await runMcpCheck({
      ...base,
      tools: ["read_contract"],
      call: fakeCall({ counts: { retired: 18_500n }, tier: "classical" }),
      direct: async (fn) => COUNTS[fn],
    });
    expect(differ.filter((c) => !c.ok).map((c) => c.label)).toEqual([
      "the server lists the tools Mentari's docs use",
      "read_contract retired() agrees with a direct eth_call",
      `get_pq_status on the newest Native press ${PRESS.slice(0, 8)}…`,
    ]);
    const down = await runMcpCheck({ ...base, call: fakeCall({ error: "UPSTREAM_UNAVAILABLE: no answer" }), direct: async (fn) => COUNTS[fn] });
    expect(down.filter((c) => !c.ok)).toHaveLength(4);
    expect(formatMcpCheck(down)[1]).toBe("FAIL read_contract minted(): UPSTREAM_UNAVAILABLE: no answer");
  });

  it("speaks MCP to the real @qorechain/mcp server, which offers the tools docs/mcp.md names as read-only", async () => {
    const server = createServer({ defaultNetwork: "testnet" });
    const client = new Client({ name: "mentari-test", version: "1.0.0" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(b), client.connect(a)]);
    const { tools } = await client.listTools();
    await client.close();
    for (const name of TOOLS_USED) {
      const t = tools.find((x) => x.name === name);
      expect(t, name).toBeDefined();
      expect(t?.annotations?.readOnlyHint, name).toBe(true);
    }
  });
});
