import { createPublicClient, http, type Address } from "viem";
import v2Config from "../../../config/v2.json";
import { mentariReadAbi } from "./abi.js";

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
  // MentariV2 keeps v1's signatures for totals() and retirementsCount(), so v1's read ABI serves both.
  const [totals, count, native, config] = await Promise.all([
    c.readContract({ address, abi: mentariReadAbi, functionName: "totals" }),
    c.readContract({ address, abi: mentariReadAbi, functionName: "retirementsCount" }),
    registryQuery<{ minted: number; retired: number; retirements: number }>(opts.lcdBase, opts.registry, { totals: {} }),
    registryQuery<{ controller: string | null }>(opts.lcdBase, opts.registry, { config: {} }),
  ]);
  const evm = { minted: totals[0], retired: totals[1], retirements: count };
  const nat = { minted: BigInt(native.minted), retired: BigInt(native.retired), retirements: BigInt(native.retirements) };
  const agree = evm.minted === nat.minted && evm.retired === nat.retired && evm.retirements === nat.retirements;
  return { evm, native: nat, controller: config.controller, agree };
}

/** One press of a v2 button, as `/api/demo/v2/<kind>` answers it. */
export interface V2Press {
  kind: "retire" | "over";
  accepted: boolean;
  asExpected: boolean;
  cosmosTx: string;
  height: number;
  code: number;
  codespace: string;
  refusal: string | null;
  wh: number;
  vintage: { system: number; day: number; minted: number; retiredBefore: number; retiredAfter: number };
  holder: { address: string; before: string; after: string };
}

export const V2_REASONS = ["disabled", "unavailable", "low-funds", "busy", "daily-limit", "ip-limit", "timeout", "send-failed", "unreachable", "no-certificates"] as const;
export type V2Reason = (typeof V2_REASONS)[number];
export type V2Outcome = { kind: "live"; press: V2Press } | { kind: "fallback"; reason: V2Reason; retryAfterSeconds?: number };

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function parsePress(raw: unknown): V2Press | null {
  if (!isObj(raw) || (raw.kind !== "retire" && raw.kind !== "over") || typeof raw.cosmosTx !== "string") return null;
  const v = raw.vintage;
  const h = raw.holder;
  if (!isObj(v) || !isObj(h) || !num(v.system) || !num(v.day) || !num(v.retiredBefore) || !num(v.retiredAfter) || !num(raw.wh)) return null;
  return {
    kind: raw.kind,
    accepted: raw.accepted === true,
    asExpected: raw.asExpected === true,
    cosmosTx: raw.cosmosTx,
    height: num(raw.height) ? raw.height : 0,
    code: num(raw.code) ? raw.code : -1,
    codespace: str(raw.codespace),
    refusal: typeof raw.refusal === "string" ? raw.refusal : null,
    wh: raw.wh,
    vintage: { system: v.system, day: v.day, minted: num(v.minted) ? v.minted : 0, retiredBefore: v.retiredBefore, retiredAfter: v.retiredAfter },
    holder: { address: str(h.address), before: str(h.before), after: str(h.after) },
  };
}

/** Press a v2 button. Anything but a well-formed success answer becomes a fallback with its reason. */
export async function runV2(
  f: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ json(): Promise<unknown> }>,
  base: string,
  kind: "retire" | "over",
): Promise<V2Outcome> {
  let body: unknown;
  try {
    const res = await f(`${base}/v2/${kind}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    body = await res.json();
  } catch {
    return { kind: "fallback", reason: "unreachable" };
  }
  if (isObj(body) && body.ok === true) {
    const press = parsePress(body);
    return press ? { kind: "live", press } : { kind: "fallback", reason: "unavailable" };
  }
  const reason = V2_REASONS.find((r) => isObj(body) && r === body.reason) ?? "unavailable";
  return { kind: "fallback", reason, ...(isObj(body) && num(body.retryAfterSeconds) ? { retryAfterSeconds: body.retryAfterSeconds } : {}) };
}
