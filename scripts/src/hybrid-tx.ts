import { EthNativeSigner, qorechainRegistry, resolveSignBytesVersion, type UnifiedAccount } from "@qorechain/sdk";
import { MsgCancelProposal, MsgSubmitProposal } from "cosmjs-types/cosmos/gov/v1/tx";
import { MsgExecuteContract, MsgInstantiateContract2 } from "cosmjs-types/cosmwasm/wasm/v1/tx";
import type { Submitted, Submitter } from "./lane.js";

/**
 * Hybrid-signed (secp256k1 + ML-DSA-87) Native transactions carrying governance and CosmWasm messages, which the
 * SDK's default registry does not encode. Used by `registry.ts` (proposals, instantiate2, bind) and `v2.ts` (the
 * direct-write probe). Simulates for gas unless a fixed gas limit is given: a probe that the chain must refuse
 * cannot be simulated, and is sent with a fixed limit so the refusal lands in a block.
 */

export type Msg = { typeUrl: string; value: unknown };

export const wasmGovRegistry = () =>
  qorechainRegistry([
    ["/cosmos.gov.v1.MsgSubmitProposal", MsgSubmitProposal],
    ["/cosmos.gov.v1.MsgCancelProposal", MsgCancelProposal],
    ["/cosmwasm.wasm.v1.MsgInstantiateContract2", MsgInstantiateContract2],
    ["/cosmwasm.wasm.v1.MsgExecuteContract", MsgExecuteContract],
  ] as never);

export interface HybridEnv {
  chainId: string;
  rest: string;
  /** uqor per gas unit. */
  gasPrice: number;
  lane: Submitter & { account(address: string): Promise<{ accountNumber: bigint; sequence: bigint } | undefined> };
  log?: (line: string) => void;
}

/** Sign and (with `send`) broadcast. Without `gas`, simulates first and refuses to send what the simulation refuses. */
export async function hybridTx(
  env: HybridEnv,
  acc: UnifiedAccount,
  messages: Msg[],
  opts: { send: boolean; label: string; gas?: bigint },
): Promise<Submitted | undefined> {
  const log = env.log ?? ((line: string) => console.log(line));
  const version = await resolveSignBytesVersion({ chainId: env.chainId, rest: env.rest });
  const signer = new EthNativeSigner(acc, { signMode: "hybrid", signBytesVersion: version, registry: wasmGovRegistry() } as never);
  const seq = await env.lane.account(acc.cosmos);
  if (!seq) throw new Error(`${acc.cosmos} has no account on chain`);
  const fee = (gas: bigint) => String(Math.ceil(Number(gas) * env.gasPrice));
  const sign = (gas: bigint) =>
    signer.sign({
      chainId: env.chainId,
      messages: messages as never,
      fee: { amount: [{ denom: "uqor", amount: fee(gas) }], gas: gas.toString() },
      accountNumber: seq.accountNumber,
      sequence: seq.sequence,
    }).txRawBytes;
  let gas = opts.gas;
  if (gas === undefined) {
    const sim = await fetch(`${env.rest}/cosmos/tx/v1beta1/simulate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tx_bytes: Buffer.from(sign(30_000_000n)).toString("base64") }),
    });
    const body = (await sim.json()) as { gas_info?: { gas_used: string }; message?: string };
    if (!body.gas_info) throw new Error(`${opts.label}: simulation refused: ${body.message ?? JSON.stringify(body)}`);
    const used = BigInt(body.gas_info.gas_used);
    gas = (used * 14n) / 10n + 50_000n;
    log(`${opts.label}: simulated ${used} gas, limit ${gas}, fee ${fee(gas)} uqor`);
  }
  if (!opts.send) return undefined;
  const res = await env.lane.submit(sign(gas));
  log(`${opts.label}: tx ${res.hash} stage ${res.stage} code ${res.code} height ${res.height} ${res.code ? res.log.slice(0, 300) : ""}`);
  return res;
}
