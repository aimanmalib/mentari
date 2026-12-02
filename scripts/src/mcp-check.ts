/**
 * mcp-check: Mentari read through QoreChain's MCP server (`@qorechain/mcp`), the way an AI assistant would read it.
 * The check starts the server, speaks MCP to it as a client, and compares what the server answers with a direct read:
 * the contract's three counters through the `read_contract` tool against the same `eth_call` at the same block, and
 * the newest Native press in evidence/live.json through `get_pq_status`. Read only: the server signs and sends nothing.
 */

/** One MCP tool call: the tool's structured result, or a thrown error carrying the tool's error text. */
export type CallTool = (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
/** The same counter read straight from the EVM JSON-RPC at a given block. */
export type DirectRead = (fn: Counter, block: bigint) => Promise<bigint>;

export const COUNTERS = ["minted", "retired", "retirementsCount"] as const;
export type Counter = (typeof COUNTERS)[number];
/** The tools Mentari's docs/mcp.md tells an assistant to use. */
export const TOOLS_USED = ["read_contract", "get_pq_status", "get_transaction"] as const;

export interface McpCheck {
  ok: boolean;
  label: string;
  detail: string;
}

export async function runMcpCheck(opts: {
  tools: string[];
  call: CallTool;
  direct: DirectRead;
  /** The block both reads are pinned to, so a retirement in between cannot make them differ. */
  block: bigint;
  contract: string;
  pressHash: string;
}): Promise<McpCheck[]> {
  const out: McpCheck[] = [];
  const missing = TOOLS_USED.filter((t) => !opts.tools.includes(t));
  out.push({
    ok: missing.length === 0,
    label: "the server lists the tools Mentari's docs use",
    detail: missing.length ? `missing ${missing.join(", ")}` : `${opts.tools.length} tools, including ${TOOLS_USED.join(", ")}`,
  });
  for (const fn of COUNTERS) {
    try {
      const block = opts.block;
      const r = await opts.call("read_contract", {
        network: "testnet",
        to: opts.contract,
        function: `${fn}()`,
        returns: ["uint256"],
        block: Number(block),
      });
      const decoded = r.decoded as unknown[] | null;
      const viaMcp = BigInt(String(decoded?.[0]));
      const direct = await opts.direct(fn, block);
      out.push({
        ok: r.reverted === false && viaMcp === direct,
        label: `read_contract ${fn}() agrees with a direct eth_call`,
        detail: `${viaMcp} via MCP, ${direct} direct, block ${block}`,
      });
    } catch (e) {
      out.push({ ok: false, label: `read_contract ${fn}()`, detail: errorText(e) });
    }
  }
  try {
    const r = await opts.call("get_pq_status", { network: "testnet", target: opts.pressHash });
    const t = r.transaction_status as { tier?: string; pqc_layer_count?: number; verification?: { verified?: boolean } } | null;
    out.push({
      ok: t?.tier === "pqc" && t.pqc_layer_count === 1 && t.verification?.verified === true,
      label: `get_pq_status on the newest Native press ${opts.pressHash.slice(0, 8)}…`,
      detail: `tier ${t?.tier}, ${t?.pqc_layer_count} PQC layer, verified ${t?.verification?.verified}`,
    });
  } catch (e) {
    out.push({ ok: false, label: "get_pq_status", detail: errorText(e) });
  }
  return out;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message.split("\n")[0]! : String(e));

export function formatMcpCheck(checks: McpCheck[]): string[] {
  const lines = checks.map((c) => `${c.ok ? "ok  " : "FAIL"} ${c.label}: ${c.detail}`);
  lines.push(`qorechain-mcp: ${checks.filter((c) => c.ok).length} of ${checks.length} checks passed`);
  return lines;
}
