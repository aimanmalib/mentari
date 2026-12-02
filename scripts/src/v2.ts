import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Mentari v2 (decision 0047): where it lives and how to read its Native registry. Pure helpers plus small REST
 * readers; the CLI in `v2.ts` signs and sends.
 */

export type V2Target = "registry" | "receipts";

export interface V2Deployment {
  /** The MentariV2 (registry) or MentariV2Receipts (receipts) contract on the EVM lane; empty until deployed. */
  address: string;
  deployBlock: number;
  /** Its Native contract: mentari-registry, or the shared qday-receipts book. */
  target: string;
}

export interface V2Config {
  _comment?: string;
  /** The Native chain id holders sign QoreSign messages for. */
  nativeChainId: string;
  /** The asset-kit QoreChainHybridHolderGuard both deployments ask; its owner renounced ownership. */
  guard: string;
  deployments: Record<V2Target, V2Deployment>;
  superseded: { address: string; deployBlock: number; why: string }[];
  /** mentari-registry (CosmWasm), the instantiate2 address of decision 0047. */
  registry: string;
  registryCodeSha256: string;
  /** First day of every system registered on v2. */
  firstDay: number;
  /** Store and allowlist proposals (ids as strings), filled in as they are made. */
  proposals: { store: string; allowlist: string };
  /** Gas limit of each Native-lane MsgCrossVMCall into MentariV2. */
  gas: { register: number; attest: number; transfer: number; retire: number };
  /** Certificates the producer gives the buyer before the proofs, and what the proofs retire. */
  proofs: { stockWh: number; retireWh: number; memo: string };
  /** The v2 buttons on Try it, per deployment. */
  demo: {
    enabled: Record<V2Target, boolean>;
    systems: number[];
    gas: number;
    retireWh: number;
    memo: string;
    validitySeconds: number;
    stockWh: number;
  };
}

/** `--target receipts` or `--target registry` (the default) from a CLI argument list. */
export function targetFrom(args: readonly string[]): V2Target {
  const i = args.indexOf("--target");
  const t = i === -1 ? "registry" : args[i + 1];
  if (t !== "registry" && t !== "receipts") throw new Error(`--target must be registry or receipts, not ${t}`);
  return t;
}

/** Where `pnpm v2 prove` records a deployment's proofs. */
export const evidenceFile = (t: V2Target): string => (t === "registry" ? "v2.json" : "v2-receipts.json");

export const V2_JSON = fileURLToPath(new URL("../../config/v2.json", import.meta.url));

export function loadV2Config(path: string = V2_JSON): V2Config {
  return JSON.parse(readFileSync(path, "utf8")) as V2Config;
}

export function saveV2Config(cfg: V2Config, path: string = V2_JSON): void {
  writeFileSync(path, `${JSON.stringify(cfg, null, 2)}\n`);
}

export interface VintageState {
  system: number;
  day: number;
  minted: number;
  retired: number;
  remaining: number;
}

export interface RegistryTotals {
  minted: number;
  retired: number;
  vintages: number;
  retirements: number;
}

/** A smart query to a CosmWasm contract over public REST. Throws with the chain's message on refusal. */
export async function smartQuery<T>(rest: string, contract: string, query: unknown, f: typeof fetch = fetch): Promise<T> {
  const q = Buffer.from(JSON.stringify(query)).toString("base64");
  const res = await f(`${rest}/cosmwasm/wasm/v1/contract/${contract}/smart/${encodeURIComponent(q)}`);
  const body = (await res.json()) as { data?: T; message?: string };
  if (!res.ok || body.data === undefined) throw new Error(`query ${JSON.stringify(query)}: ${body.message ?? res.status}`);
  return body.data;
}

/** The vintage, or zeros when the registry has never minted it. */
export async function vintage(rest: string, registry: string, system: number, day: number): Promise<VintageState> {
  try {
    return await smartQuery<VintageState>(rest, registry, { vintage: { system, day } });
  } catch (e) {
    if (/not found/i.test(String(e))) return { system, day, minted: 0, retired: 0, remaining: 0 };
    throw e;
  }
}

export function registryTotals(rest: string, registry: string): Promise<RegistryTotals> {
  return smartQuery<RegistryTotals>(rest, registry, { totals: {} });
}

/**
 * The vintage a proof retires from: the oldest one of `system` with at least `wh` left. Null when none has.
 */
export function pickVintage(vintages: readonly VintageState[], wh: number): VintageState | null {
  const ok = vintages.filter((v) => v.remaining >= wh).sort((a, b) => a.day - b.day);
  return ok[0] ?? null;
}

/** The Native refusal text inside a failed MsgCrossVMCall log, if the registry refused. */
export function registryRefusal(log: string): string | null {
  const m =
    /(vintage \d+\/\d+ has \d+ Wh left to retire, \d+ Wh asked|vintage \d+\/\d+ was never minted|vintage \d+\/\d+ was already minted|retirement \d+ (?:was already recorded|is out of order[^"\\]*)|only the controller \(the MentariV2 contract\) can write to the registry|no controller is bound yet)/.exec(
      log,
    );
  return m ? m[1]! : null;
}
