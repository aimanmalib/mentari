import { getAddress, parseAbi, type Abi, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { signMessage } from "../../../scripts/src/meter.js";
import { publicClient } from "../../../scripts/src/rpc.js";
import { registryRefusal, smartQuery, type VintageState } from "../../../scripts/src/v2.js";
import { nativeCaller, type NativeCaller, type NativeLaneConfig } from "../native.js";
import { readDemoKey } from "./keys.js";

/**
 * The Mentari v2 buttons on Try it (decision 0046). The demo sender signs a retirement claim with its ML-DSA-87 key
 * and sends it from the Native lane as one hybrid-signed `MsgCrossVMCall` into `MentariV2.retire`:
 * - `retire`: `retireWh` against the oldest vintage with that much left; the Native registry records it;
 * - `over`: one watt-hour more than the smallest vintage has left, while the sender holds enough certificates, so only
 *   the Native registry can refuse; it does, and the burn is undone with it.
 * The answer carries the chain's verdict, the registry's own words and the state before and after.
 */

export type V2Kind = "retire" | "over";

export interface V2DemoConfig {
  mentariV2: string;
  registry: string;
  rest: string;
  evmRpc: string;
  evmChainId: number;
  systems: number[];
  gas: number;
  retireWh: number;
  memo: string;
  /** Seconds a signed claim stays valid. */
  validitySeconds: number;
}

export interface V2PressResult {
  kind: V2Kind;
  accepted: boolean;
  /** The answer is the one this button exists to show: accepted for `retire`, refused by the registry for `over`. */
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

export interface V2DemoChain {
  ready(): boolean;
  /** Null when no vintage and balance allow this press right now. `beforeSend` runs just before the transaction. */
  press(kind: V2Kind, beforeSend?: () => void): Promise<V2PressResult | null>;
}

export const noV2Chain: V2DemoChain = { ready: () => false, press: async () => null };

/** The vintage and amount for a press, or null when the sender's balance or the vintages do not allow it. */
export function planPress(kind: V2Kind, vintages: readonly VintageState[], balance: bigint, retireWh: number): { v: VintageState; wh: number } | null {
  if (kind === "retire") {
    const v = [...vintages].filter((x) => x.remaining >= retireWh).sort((a, b) => a.day - b.day || a.system - b.system)[0];
    return v && balance >= BigInt(retireWh) ? { v, wh: retireWh } : null;
  }
  const v = [...vintages].filter((x) => x.remaining > 0 && BigInt(x.remaining + 1) <= balance).sort((a, b) => a.remaining - b.remaining)[0];
  return v ? { v, wh: v.remaining + 1 } : null;
}

const retireAbi = parseAbi([
  "struct Claim { address holder; uint32 system; uint32 day; uint64 wh; uint64 deadline; }",
  "function retire(Claim c, string memo, bytes sig) returns (uint256 n, uint64 receiptId)",
  "function retireMessage(Claim c, string memo) view returns (bytes)",
  "function balanceOf(address a) view returns (uint256)",
]);

export interface V2Deps {
  caller: Pick<NativeCaller, "call">;
  holder: Address;
  sign: (message: Uint8Array) => Hex;
  pub: Pick<PublicClient, "readContract">;
  query: <T>(q: unknown) => Promise<T>;
  /** Raw log of a Native transaction, for the registry's words. */
  txLog: (hash: string) => Promise<string>;
  now?: () => number;
}

async function allVintages(cfg: V2DemoConfig, d: V2Deps): Promise<VintageState[]> {
  const pages = await Promise.all(cfg.systems.map((system) => d.query<{ vintages: VintageState[] }>({ vintages: { system, limit: 30 } })));
  return pages.flatMap((p) => p.vintages);
}

/** One press, against the chain behind `d`. */
export async function pressV2(cfg: V2DemoConfig, d: V2Deps, kind: V2Kind, beforeSend: () => void = () => undefined): Promise<V2PressResult | null> {
  const address = getAddress(cfg.mentariV2);
  const balance = async () => (await d.pub.readContract({ address, abi: retireAbi, functionName: "balanceOf", args: [d.holder] })) as bigint;
  const before = await balance();
  const plan = planPress(kind, await allVintages(cfg, d), before, cfg.retireWh);
  if (!plan) return null;
  const deadline = BigInt(Math.floor((d.now ?? Date.now)() / 1000) + cfg.validitySeconds);
  const claim = { holder: d.holder, system: plan.v.system, day: plan.v.day, wh: BigInt(plan.wh), deadline };
  const message = (await d.pub.readContract({ address, abi: retireAbi, functionName: "retireMessage", args: [claim, cfg.memo] })) as Hex;
  const sig = d.sign(Buffer.from(message.slice(2), "hex"));
  beforeSend();
  const r = await d.caller.call({ contract: address, abi: retireAbi as unknown as Abi, functionName: "retire", args: [claim, cfg.memo, sig], gas: cfg.gas });
  const accepted = r.status === "success" && r.code === 0;
  const refusal = accepted ? null : registryRefusal(await d.txLog(r.cosmosTx).catch(() => ""));
  const after = await d.query<VintageState>({ vintage: { system: plan.v.system, day: plan.v.day } });
  return {
    kind,
    accepted,
    asExpected: kind === "retire" ? accepted : !accepted && refusal !== null,
    cosmosTx: r.cosmosTx,
    height: r.height,
    code: r.code,
    codespace: r.codespace,
    refusal,
    wh: plan.wh,
    vintage: { system: plan.v.system, day: plan.v.day, minted: plan.v.minted, retiredBefore: plan.v.retired, retiredAfter: after.retired },
    holder: { address: d.holder, before: String(before), after: String(await balance()) },
  };
}

/** The live buttons, or `noV2Chain` until MentariV2 is set and the demo sender's key file has its ML-DSA-87 key. */
export function liveV2Chain(o: { cfg: V2DemoConfig; keysDir: string | undefined; lane: NativeLaneConfig }): V2DemoChain {
  if (!o.cfg.mentariV2 || !o.cfg.registry) return noV2Chain;
  let key;
  try {
    key = readDemoKey(o.keysDir);
  } catch {
    return noV2Chain;
  }
  if (!key?.pqc) return noV2Chain;
  const pqc = key.pqc;
  const caller = nativeCaller(o.lane, { privateKey: key.privateKey, pqc });
  const pub = publicClient(o.cfg.evmRpc, o.cfg.evmChainId);
  const holder = privateKeyToAccount(key.privateKey).address as Address;
  const deps: V2Deps = {
    caller,
    holder,
    sign: (m) => signMessage(pqc.secretKey, m),
    pub,
    query: (q) => smartQuery(o.cfg.rest, o.cfg.registry, q),
    txLog: async (hash) => {
      const res = await fetch(`${o.cfg.rest}/cosmos/tx/v1beta1/txs/${hash}`);
      const body = (await res.json()) as { tx_response?: { raw_log?: string } };
      return body.tx_response?.raw_log ?? "";
    },
  };
  return { ready: () => true, press: (kind, beforeSend) => pressV2(o.cfg, deps, kind, beforeSend) };
}
