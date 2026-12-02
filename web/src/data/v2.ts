import { createPublicClient, http, type Address } from "viem";
import v2Config from "../../../config/v2.json";

/**
 * Mentari v2 (decision 0046): MentariV2 on the EVM lane and its own Native contract, mentari-registry, which refuses
 * to retire a vintage past what its meter attested. The site shows the recorded proof transactions from
 * `evidence/v2.json` and reads both lanes live. Without that file (v2 not live yet) the section is not shown.
 */

export interface V2Step {
  name: string;
  expect: "accepted" | "refused on the Native lane" | "refused on the EVM lane";
  question: string;
  /** Watt-hours asked and the vintage, from the recorded call arguments. */
  wh: number;
  system: number;
  day: number;
  accepted: boolean;
  nativeRefusal: string | null;
  asExpected: boolean;
  cosmosTx: string;
  height: number | null;
  code: number;
  codespace: string;
}

export interface V2Record {
  mentariV2: string;
  registry: string;
  registryCodeSha256: string;
  proposals: { store: string; allowlist: string };
  vintage: { system: number; day: number };
  steps: V2Step[];
}

// A glob, unlike an import, builds without the file.
const recorded = import.meta.glob("../../../evidence/v2.json", { eager: true, import: "default" });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const EXPECTS = ["accepted", "refused on the Native lane", "refused on the EVM lane"] as const;

/** The recorded v2 proofs, or null when there are none or the file does not have the expected shape. */
export function parseV2(raw: unknown): V2Record | null {
  if (!isObj(raw) || !Array.isArray(raw.steps) || !isObj(raw.vintage) || !isObj(raw.proposals)) return null;
  const steps = raw.steps.flatMap((s: unknown): V2Step[] => {
    if (!isObj(s) || typeof s.name !== "string" || typeof s.cosmos_tx !== "string") return [];
    const expect = EXPECTS.find((e) => e === s.expect);
    if (!expect) return [];
    return [
      {
        name: s.name,
        expect,
        question: str(s.question),
        wh: isObj(s.args) ? Number(s.args.wh ?? 0) : 0,
        system: isObj(s.args) ? Number(s.args.system ?? 0) : 0,
        day: isObj(s.args) ? Number(s.args.day ?? 0) : 0,
        accepted: s.accepted === true,
        nativeRefusal: typeof s.native_refusal === "string" ? s.native_refusal : null,
        asExpected: s.as_expected === true,
        cosmosTx: s.cosmos_tx,
        height: typeof s.height === "number" ? s.height : null,
        code: typeof s.code === "number" ? s.code : -1,
        codespace: str(s.codespace),
      },
    ];
  });
  if (steps.length === 0 || !str(raw.mentariV2) || !str(raw.registry)) return null;
  return {
    mentariV2: str(raw.mentariV2),
    registry: str(raw.registry),
    registryCodeSha256: str(raw.registryCodeSha256),
    proposals: { store: str(raw.proposals.store), allowlist: str(raw.proposals.allowlist) },
    vintage: { system: Number(raw.vintage.system), day: Number(raw.vintage.day) },
    steps,
  };
}

export function recordedV2(): V2Record | null {
  return parseV2(Object.values(recorded)[0] ?? null);
}

export const v2Addresses = { mentariV2: v2Config.mentariV2, registry: v2Config.registry };

export interface LaneTotals {
  minted: bigint;
  retired: bigint;
  retirements: bigint;
}

export interface V2Live {
  evm: LaneTotals;
  native: LaneTotals;
  controller: string | null;
  agree: boolean;
}

const v2Abi = [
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
] as const;

/** A smart query to the registry through this site's read-only REST proxy. */
export async function registryQuery<T>(lcdBase: string, registry: string, query: unknown, f: typeof fetch = fetch): Promise<T> {
  const q = btoa(JSON.stringify(query));
  const res = await f(`${lcdBase}/cosmwasm/wasm/v1/contract/${registry}/smart/${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error(`registry query: HTTP ${res.status}`);
  const body = (await res.json()) as { data?: T };
  if (body.data === undefined) throw new Error("registry query: no data");
  return body.data;
}

/** Both lanes now: MentariV2's totals over EVM JSON-RPC, the registry's over REST. They agree when all three match. */
export async function readV2Live(opts: { evmRpc: string; lcdBase: string; mentariV2: string; registry: string }): Promise<V2Live> {
  const c = createPublicClient({ transport: http(opts.evmRpc, { batch: true, retryCount: 1, timeout: 10_000 }) });
  const address = opts.mentariV2 as Address;
  const [totals, count, native, config] = await Promise.all([
    c.readContract({ address, abi: v2Abi, functionName: "totals" }),
    c.readContract({ address, abi: v2Abi, functionName: "retirementsCount" }),
    registryQuery<{ minted: number; retired: number; retirements: number }>(opts.lcdBase, opts.registry, { totals: {} }),
    registryQuery<{ controller: string | null }>(opts.lcdBase, opts.registry, { config: {} }),
  ]);
  const evm = { minted: totals[0], retired: totals[1], retirements: count };
  const nat = { minted: BigInt(native.minted), retired: BigInt(native.retired), retirements: BigInt(native.retirements) };
  const agree = evm.minted === nat.minted && evm.retired === nat.retired && evm.retirements === nat.retirements;
  return { evm, native: nat, controller: config.controller, agree };
}
