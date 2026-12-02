import { createPublicClient, http, type Address } from "viem";
import app from "../../../config/app.json";
import v2Config from "../../../config/v2.json";
import type { V2PressResult } from "../../../scripts/src/v2-press.js";
import { mentariReadAbi } from "./abi.js";

/**
 * Mentari v2 (decision 0047): two deployments of MentariV2. `registry` writes to Mentari's own Native contract,
 * mentari-registry, which refuses to retire a vintage past what its meter attested; `receipts` writes to the shared
 * qday-receipts book and refuses that on the EVM lane. The site shows each deployment's recorded proofs
 * (`evidence/v2.json`, `evidence/v2-receipts.json`) only once they exist.
 */
export type V2Target = "registry" | "receipts";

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
  /** The EVM contract's error name when it refused (pnpm v2 prove simulates the call to read it). */
  evmRefusal: string | null;
  /** The plain text the holder's key signed, when the step carried a signed message. */
  signedText: string | null;
  asExpected: boolean;
  cosmosTx: string;
  height: number | null;
  code: number;
  codespace: string;
}

export interface V2Record {
  target: V2Target;
  mentariV2: string;
  /** The Native contract the deployment writes to. */
  nativeTarget: string;
  registry: string;
  registryCodeSha256: string;
  proposals: { store: string; allowlist: string };
  vintage: { system: number; day: number };
  steps: V2Step[];
}

// A glob, unlike an import, builds without the file.
const recorded: Record<V2Target, unknown> = {
  registry: Object.values(import.meta.glob("../../../evidence/v2.json", { eager: true, import: "default" }))[0] ?? null,
  receipts: Object.values(import.meta.glob("../../../evidence/v2-receipts.json", { eager: true, import: "default" }))[0] ?? null,
};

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
        evmRefusal: typeof s.evm_refusal === "string" ? s.evm_refusal : null,
        signedText: typeof s.signed_text === "string" ? s.signed_text : null,
        asExpected: s.as_expected === true,
        cosmosTx: s.cosmos_tx,
        height: typeof s.height === "number" ? s.height : null,
        code: typeof s.code === "number" ? s.code : -1,
        codespace: str(s.codespace),
      },
    ];
  });
  const target: V2Target = raw.target === "receipts" ? "receipts" : "registry";
  const nativeTarget = str(raw.nativeTarget) || str(raw.registry);
  if (steps.length === 0 || !str(raw.mentariV2) || !nativeTarget) return null;
  return {
    target,
    mentariV2: str(raw.mentariV2),
    nativeTarget,
    registry: str(raw.registry),
    registryCodeSha256: str(raw.registryCodeSha256),
    proposals: { store: str(raw.proposals.store), allowlist: str(raw.proposals.allowlist) },
    vintage: { system: Number(raw.vintage.system), day: Number(raw.vintage.day) },
    steps,
  };
}

export function recordedV2(target: V2Target = "registry"): V2Record | null {
  return parseV2(recorded[target]);
}

/**
 * Mentari's own Native contract while it has no recorded proofs: the governance proposal that would have stored it, and
 * its source. Verify says so next to the receipts deployment (decision 0047, update of 2 December 16:45 UTC).
 */
export const v2RegistryProposal = {
  id: v2Config.proposals.store,
  url: v2Config.proposals.store ? `${app.network.rest.replace(/\/$/, "")}/cosmos/gov/v1/proposals/${v2Config.proposals.store}` : "",
  source: `${app.web.links.source}/tree/main/native/contracts/mentari-registry`,
};

export const v2Addresses = {
  registry: v2Config.deployments.registry.address,
  receipts: v2Config.deployments.receipts.address,
  guard: v2Config.guard,
};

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

/** One press of a v2 button, as `/api/demo/v2/<kind>` answers it (shape shared with the server). */
export type V2Press = V2PressResult;

export const V2_REASONS = ["disabled", "unavailable", "low-funds", "busy", "daily-limit", "ip-limit", "timeout", "send-failed", "unreachable", "no-certificates"] as const;
export type V2Reason = (typeof V2_REASONS)[number];
export type V2Outcome = { kind: "live"; press: V2Press } | { kind: "fallback"; reason: V2Reason; retryAfterSeconds?: number };

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function parsePress(raw: unknown): V2Press | null {
  if (!isObj(raw) || (raw.kind !== "retire" && raw.kind !== "over") || typeof raw.cosmosTx !== "string") return null;
  if (raw.target !== "registry" && raw.target !== "receipts") return null;
  const v = raw.vintage;
  const h = raw.holder;
  if (!isObj(v) || !isObj(h) || !num(v.system) || !num(v.day) || !num(v.retiredBefore) || !num(v.retiredAfter) || !num(raw.wh)) return null;
  return {
    target: raw.target,
    kind: raw.kind,
    accepted: raw.accepted === true,
    asExpected: raw.asExpected === true,
    cosmosTx: raw.cosmosTx,
    height: num(raw.height) ? raw.height : 0,
    code: num(raw.code) ? raw.code : -1,
    codespace: str(raw.codespace),
    refusedBy: raw.refusedBy === "native" || raw.refusedBy === "evm" ? raw.refusedBy : null,
    refusal: typeof raw.refusal === "string" ? raw.refusal : null,
    signedText: str(raw.signedText),
    receiptId: num(raw.receiptId) ? raw.receiptId : null,
    wh: raw.wh,
    vintage: { system: v.system, day: v.day, minted: num(v.minted) ? v.minted : 0, retiredBefore: v.retiredBefore, retiredAfter: v.retiredAfter },
    holder: { address: str(h.address), before: str(h.before), after: str(h.after) },
  };
}

/** Press a v2 button. Anything but a well-formed success answer becomes a fallback with its reason. */
export async function runV2(
  f: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ json(): Promise<unknown> }>,
  base: string,
  target: V2Target,
  kind: "retire" | "over",
): Promise<V2Outcome> {
  let body: unknown;
  try {
    const res = await f(`${base}/v2/${target}/${kind}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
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
