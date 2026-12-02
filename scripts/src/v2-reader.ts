import { getAddress, type PublicClient } from "viem";
import { smartQuery } from "./v2.js";
import type { V2Reader } from "./v2-verify.js";

const abi = [
  {
    type: "function",
    name: "totals",
    stateMutability: "view",
    inputs: [],
    outputs: [
      { name: "minted_", type: "uint256" },
      { name: "retired_", type: "uint256" },
      { name: "supply", type: "uint256" },
    ],
  },
  { type: "function", name: "retirementsCount", stateMutability: "view", inputs: [], outputs: [{ name: "", type: "uint256" }] },
  {
    type: "function",
    name: "retirement",
    stateMutability: "view",
    inputs: [{ name: "n", type: "uint256" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "holder", type: "address" },
          { name: "system", type: "uint32" },
          { name: "day", type: "uint32" },
          { name: "wh", type: "uint64" },
          { name: "receiptId", type: "uint64" },
          { name: "timestamp", type: "uint64" },
        ],
      },
    ],
  },
] as const;

/** Public-endpoint reader for `v2Checks`: REST for the Native lane, JSON-RPC for MentariV2. */
export function v2Reader(o: { rest: string; pub: PublicClient; mentariV2: string; registry: string }): V2Reader {
  const address = getAddress(o.mentariV2);
  const get = async <T>(path: string): Promise<T | null> => {
    const res = await fetch(`${o.rest}${path}`);
    if (!res.ok) return null;
    return (await res.json()) as T;
  };
  return {
    async contract(addr) {
      return (await get<{ contract_info: { code_id: string; admin: string; creator: string } }>(`/cosmwasm/wasm/v1/contract/${addr}`))?.contract_info ?? null;
    },
    async codeHash(codeId) {
      return (await get<{ code_info: { data_hash: string } }>(`/cosmwasm/wasm/v1/code/${codeId}`))?.code_info.data_hash ?? "";
    },
    async allowlist() {
      const p = await get<{ bridge_allowed_targets?: string[]; params?: { bridge_allowed_targets: string[] } }>("/qorechain/crossvm/v1/params");
      return p?.bridge_allowed_targets ?? p?.params?.bridge_allowed_targets ?? [];
    },
    registry: (query) => smartQuery(o.rest, o.registry, query),
    async evmTotals() {
      const [t, count] = await Promise.all([
        o.pub.readContract({ address, abi, functionName: "totals" }),
        o.pub.readContract({ address, abi, functionName: "retirementsCount" }),
      ]);
      return { minted: t[0], retired: t[1], count };
    },
    async evmRetirement(n) {
      const r = await o.pub.readContract({ address, abi, functionName: "retirement", args: [BigInt(n)] });
      return { holder: r.holder, system: r.system, day: r.day, wh: r.wh, receiptId: r.receiptId };
    },
    async tx(hash) {
      const t = await get<{ tx_response: { code: number; raw_log: string } }>(`/cosmos/tx/v1beta1/txs/${hash}`);
      return t ? { code: t.tx_response.code, log: t.tx_response.raw_log } : null;
    },
  };
}
