import { addressesFrom20 } from "@qorechain/sdk";
import { getAddress, hexToBytes, parseAbi, type Abi, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { revertName } from "../../../scripts/src/chain.js";
import { describeRevert } from "../../../scripts/src/revert.js";
import { publicClient } from "../../../scripts/src/rpc.js";
import type { V2Kind, V2PressResult, V2PressTarget } from "../../../scripts/src/v2-press.js";
import { signV2Text } from "../../../scripts/src/v2-sign.js";
import { registryRefusal } from "../../../scripts/src/v2.js";
import { nativeCaller, type NativeCaller, type NativeLaneConfig } from "../native.js";
import { readDemoKey } from "./keys.js";

export type { V2Kind, V2PressResult, V2PressTarget };

/**
 * The Mentari v2 buttons on Try it (decision 0047). The demo sender signs a retirement claim with its ML-DSA-87 key in
 * QoreSign's message format and sends it from the Native lane as one hybrid-signed `MsgCrossVMCall` into the target's
 * `retire`:
 * - `retire`: `retireWh` against the oldest vintage with that much left;
 * - `over`: one watt-hour more than the smallest vintage has left, while the sender holds enough certificates, so only
 *   the vintage rule can refuse: the Native registry (registry target) or MentariV2Receipts on the EVM lane (receipts).
 * The answer carries the signed text, the chain's verdict, the refusal and the state before and after.
 */

export interface V2DemoConfig {
  target: V2PressTarget;
  mentariV2: string;
  nativeChainId: string;
  rest: string;
  evmRpc: string;
  evmChainId: number;
  systems: number[];
  firstDay: number;
  gas: number;
  retireWh: number;
  memo: string;
  /** Seconds a signed claim stays valid. */
  validitySeconds: number;
}

export interface V2DemoChain {
  ready(): boolean;
  /** Null when no vintage and balance allow this press right now. `beforeSend` runs just before the transaction. */
  press(kind: V2Kind, beforeSend?: () => void): Promise<V2PressResult | null>;
}

export const noV2Chain: V2DemoChain = { ready: () => false, press: async () => null };

export interface Vintage {
  system: number;
  day: number;
  minted: number;
  retired: number;
}

/** The vintage and amount for a press, or null when the sender's balance or the vintages do not allow it. */
export function planPress(kind: V2Kind, vintages: readonly Vintage[], balance: bigint, retireWh: number): { v: Vintage; wh: number } | null {
  const left = (x: Vintage) => x.minted - x.retired;
  if (kind === "retire") {
    const v = [...vintages].filter((x) => left(x) >= retireWh).sort((a, b) => a.day - b.day || a.system - b.system)[0];
    return v && balance >= BigInt(retireWh) ? { v, wh: retireWh } : null;
  }
  const v = [...vintages].filter((x) => left(x) > 0 && BigInt(left(x) + 1) <= balance).sort((a, b) => left(a) - left(b))[0];
  return v ? { v, wh: left(v) + 1 } : null;
}

const v2Abi = parseAbi([
  "struct Claim { address holder; uint32 system; uint32 day; uint64 wh; uint64 deadline; }",
  "struct Vintage { uint64 minted; uint64 retired; }",
  "struct Retirement { address holder; uint32 system; uint32 day; uint64 wh; uint64 receiptId; uint64 timestamp; }",
  "function retire(Claim c, string memo, bytes sig) returns (uint256 n, uint64 receiptId)",
  "function retireText(Claim c, string memo) view returns (string)",
  "function retireMessage(Claim c, string memo) view returns (bytes)",
  "function balanceOf(address a) view returns (uint256)",
  "function vintage(uint32 id, uint32 day) view returns (Vintage)",
  "function retirementsCount() view returns (uint256)",
  "function retirement(uint256 n) view returns (Retirement)",
  "error VintageExhausted(uint32 system, uint32 day, uint64 remaining, uint64 wh)",
  "error ReceiptIdMismatch(uint64 id, uint256 expected)",
  "error ReceiptIdNotIncreasing(uint64 id, uint64 last)",
  "error InsufficientBalance(uint256 balance, uint256 needed)",
  "error BadSignature(address signer)",
  "error UnknownVintage(uint32 system, uint32 day)",
  "error BridgeCallFailed(bytes reason)",
]);

export interface V2Deps {
  caller: Pick<NativeCaller, "call">;
  holder: Address;
  /** Signs the contract's text with QoreSign; `bytes` is the contract's own message, which must match. */
  sign: (text: string, bytes: Hex) => Hex;
  pub: Pick<PublicClient, "readContract" | "simulateContract">;
  /** Raw log of a Native transaction, for the registry's words. */
  txLog: (hash: string) => Promise<string>;
  now?: () => number;
}

/** One press, against the chain behind `d`. */
export async function pressV2(cfg: V2DemoConfig, d: V2Deps, kind: V2Kind, beforeSend: () => void = () => undefined): Promise<V2PressResult | null> {
  const address = getAddress(cfg.mentariV2);
  const read = <T>(functionName: string, args: readonly unknown[] = []) =>
    d.pub.readContract({ address, abi: v2Abi, functionName, args } as never) as Promise<T>;
  const balance = () => read<bigint>("balanceOf", [d.holder]);
  const vintageOf = async (system: number, day: number): Promise<Vintage> => {
    const v = await read<{ minted: bigint; retired: bigint }>("vintage", [system, day]);
    return { system, day, minted: Number(v.minted), retired: Number(v.retired) };
  };
  const today = Math.floor((d.now ?? Date.now)() / 86_400_000);
  const days = Array.from({ length: Math.max(0, today - cfg.firstDay) }, (_, i) => cfg.firstDay + i);
  const vintages = (await Promise.all(cfg.systems.flatMap((s) => days.map((day) => vintageOf(s, day))))).filter((v) => v.minted > 0);
  const before = await balance();
  const plan = planPress(kind, vintages, before, cfg.retireWh);
  if (!plan) return null;
  const deadline = BigInt(Math.floor((d.now ?? Date.now)() / 1000) + cfg.validitySeconds);
  const claim = { holder: d.holder, system: plan.v.system, day: plan.v.day, wh: BigInt(plan.wh), deadline };
  const signedText = await read<string>("retireText", [claim, cfg.memo]);
  const sig = d.sign(signedText, await read<Hex>("retireMessage", [claim, cfg.memo]));
  beforeSend();
  const r = await d.caller.call({ contract: address, abi: v2Abi as unknown as Abi, functionName: "retire", args: [claim, cfg.memo, sig], gas: cfg.gas });
  const accepted = r.status === "success" && r.code === 0;
  let refusedBy: V2PressResult["refusedBy"] = null;
  let refusal: string | null = null;
  if (!accepted) {
    // The Native log of a failed MsgCrossVMCall rarely quotes the registry; simulating the same call does, inside
    // BridgeCallFailed's Error(string). Only then is the refusal the registry's; any other revert is MentariV2's own.
    refusal = cfg.target === "registry" ? registryRefusal(await d.txLog(r.cosmosTx).catch(() => "")) : null;
    if (!refusal) {
      const err = await d.pub
        .simulateContract({ address, abi: v2Abi, functionName: "retire", args: [claim, cfg.memo, sig], account: d.holder } as never)
        .then(() => undefined, (e: unknown) => e);
      if (err !== undefined) {
        const said = cfg.target === "registry" ? registryRefusal(describeRevert(err) ?? "") : null;
        refusal = said ?? revertName(err) ?? null;
        refusedBy = said ? "native" : refusal ? "evm" : null;
      }
    } else refusedBy = "native";
  }
  let receiptId: number | null = null;
  if (accepted) {
    const n = await read<bigint>("retirementsCount");
    receiptId = Number((await read<{ receiptId: bigint }>("retirement", [n])).receiptId);
  }
  const after = await vintageOf(plan.v.system, plan.v.day);
  return {
    target: cfg.target,
    kind,
    accepted,
    // Over-asking must be refused, and on the registry deployment by the registry itself.
    asExpected: kind === "retire" ? accepted : !accepted && refusal !== null && (cfg.target !== "registry" || refusedBy === "native"),
    cosmosTx: r.cosmosTx,
    height: r.height,
    code: r.code,
    codespace: r.codespace,
    refusedBy,
    refusal,
    signedText,
    receiptId,
    wh: plan.wh,
    vintage: { system: plan.v.system, day: plan.v.day, minted: plan.v.minted, retiredBefore: plan.v.retired, retiredAfter: after.retired },
    holder: { address: d.holder, before: String(before), after: String(await balance()) },
  };
}

/** The live buttons of one deployment, or `noV2Chain` until it is set and the demo key file has its ML-DSA-87 key. */
export function liveV2Chain(o: { cfg: V2DemoConfig; keysDir: string | undefined; lane: NativeLaneConfig }): V2DemoChain {
  if (!o.cfg.mentariV2) return noV2Chain;
  let key;
  try {
    key = readDemoKey(o.keysDir);
  } catch {
    return noV2Chain;
  }
  if (!key?.pqc) return noV2Chain;
  const pqc = key.pqc;
  const privateKey = key.privateKey;
  const holder = privateKeyToAccount(privateKey).address as Address;
  const who = { cosmos: addressesFrom20(hexToBytes(holder)).cosmos, privateKey, pqSecretKey: pqc.secretKey, pqPublicKey: pqc.publicKey };
  const deps: V2Deps = {
    caller: nativeCaller(o.lane, { privateKey, pqc }),
    holder,
    sign: (text, bytes) => signV2Text(o.cfg.nativeChainId, who, text, bytes),
    pub: publicClient(o.cfg.evmRpc, o.cfg.evmChainId),
    txLog: async (hash) => {
      const res = await fetch(`${o.cfg.rest}/cosmos/tx/v1beta1/txs/${hash}`);
      const body = (await res.json()) as { tx_response?: { raw_log?: string } };
      return body.tx_response?.raw_log ?? "";
    },
  };
  return { ready: () => true, press: (kind, beforeSend) => pressV2(o.cfg, deps, kind, beforeSend) };
}
