import {
  MSG_SEND_TYPE_URL,
  buildRegisterPqcKeyMsg,
  openEvmWindowMsg,
  pqcStatusPublicKey,
  sha256Hex,
  signProofOfPossession,
  type PqcKeypair,
  type PqcStatus,
} from "@qorechain/sdk";
import { encodeFunctionData, keccak256, type Abi, type Address, type PublicClient } from "viem";
import type { Wallet } from "./chain.js";
import { nodeMessage } from "./classic-only.js";
import type { Submitted } from "./lane.js";
import { toUqor, type EncodeObject } from "./native.js";

/**
 * Case K: a Q-Day drill. An account holds a registered ML-DSA-87 key, uqor and certificates. Someone who has only
 * its secp256k1 key (what a quantum attacker could recover from the public key) tries five things with it. The run
 * records whatever the chain answers, accepted or not; nothing here retries or works around an answer.
 *
 * This file holds the pure parts: the message builders and the record format. `scripts/classic-k.ts` sends.
 */

/** The five actions, in the order the run sends them. The EVM calls go before the window attempt, so each is
 * answered for an account with no window, whatever the window attempt does. The key replacement goes last. */
export const ACTIONS = ["bank-send", "evm-retire", "evm-transfer", "evm-window-open", "pq-key-replace"] as const;
export type Action = (typeof ACTIONS)[number];

/** The `classicK` block of config/app.json. */
export interface ClassicKConfig {
  /** The holder: an account no recurring job uses, so a change to it can only come from this run. */
  role: string;
  /** The role that gives the holder `stockWh` of certificates from the Native lane when it holds fewer than `retireWh`. */
  stockFrom: string;
  stockWh: number;
  retireWh: number;
  transferWh: number;
  /** Role the EVM transfer attempt names as recipient. */
  transferTo: string;
  /** uqor the bank-send attempt moves, and the role it names as recipient. */
  sendUqor: string;
  sendTo: string;
  /** The window the attacker asks for: no targets, so it would admit any EVM transaction. */
  window: { blocks: number; maxTxs: number; maxValueQor: string };
  memo: string;
  /** Gas limit of each EVM attempt. Fixed, so no estimate runs before the send. */
  evmGas: number;
  /** How long to look for a receipt of an EVM attempt the node took. */
  waitSeconds: number;
}

/** What the run reads about the holder before the first attempt and after the last. Public data only. */
export interface KState {
  /** Native account sequence. */
  sequence: string;
  /** EVM nonce (pending). */
  evmNonce: number;
  balanceUqor: string;
  /** SHA-256 of the registered ML-DSA-87 public key, or null when none is registered. */
  pqcRegisteredSha256: string | null;
  certificates: string;
  retirementsCount: string;
  receiptsBook: string;
  windowLive: boolean;
}

/** One attempt as `evidence/testnet.json` records it. */
export interface Attempt {
  action: Action;
  lane: "native" | "evm";
  /** The message type URL, or the contract call. */
  message: string;
  signed_with: "secp256k1 only";
  /** True when the chain included the transaction and it ran (code 0, or an EVM receipt with status success). */
  accepted: boolean;
  /** `check`: refused before any block. `block`: included. `rpc`: the EVM node refused it. `receipt`: the EVM node took it. */
  stage: "check" | "block" | "rpc" | "receipt" | "no-answer";
  code: number | null;
  codespace: string | null;
  /** The chain's own words: its log or error message. */
  log: string;
  hash: string | null;
  height: number | null;
}

/** Case K in `evidence/testnet.json` `cases`. */
export interface ClassicKEntry {
  id: "K";
  title: string;
  account: string;
  evm: string;
  role: string;
  ranAt: string;
  /** The holder's own setup, signed by the owner: funding, key registration (with proof of possession), stock. */
  setup: { label: string; hash: string }[];
  before: KState;
  after: KState;
  attempts: Attempt[];
}

export const TITLE = "Q-Day drill: five actions on an ML-DSA-87 account, signed with the secp256k1 key alone";

const LOG_MAX = 600;
const clip = (s: string) => (s.length > LOG_MAX ? `${s.slice(0, LOG_MAX)}…` : s);

/** MsgSend of `amount` uqor. */
export function bankSendMsg(from: string, to: string, denom: string, amount: string): EncodeObject {
  return { typeUrl: MSG_SEND_TYPE_URL, value: { fromAddress: from, toAddress: to, amount: [{ denom, amount }] } };
}

/** MsgOpenEVMWindow with no targets: the widest window an attacker could ask for. */
export function windowOpenMsg(sender: string, w: ClassicKConfig["window"], decimals: number): EncodeObject {
  return openEvmWindowMsg({ sender, blocks: w.blocks, maxTxs: w.maxTxs, maxValue: toUqor(w.maxValueQor, decimals).toString() });
}

/**
 * A registration of a NEW ML-DSA-87 key the attacker made, with a valid proof of possession for that key. It is the
 * one PQC message the chain takes with a secp256k1 signature alone (the first registration has no PQC key to sign
 * with), so it is what someone holding only the classical key would try. A rotation needs a signature from the old
 * ML-DSA-87 key, which the attacker does not have.
 */
export function keyReplaceMsg(sender: string, ecdsaPubkey: Uint8Array, chainId: string, attackerKey: PqcKeypair): EncodeObject {
  const proof = signProofOfPossession({ chainId, account: sender, keypair: attackerKey });
  return buildRegisterPqcKeyMsg(sender, { pqcKeypair: attackerKey, ecdsaPubkey, proofOfPossession: proof }) as EncodeObject;
}

/** SHA-256 of the registered public key, or null when the status has none. */
export function keyFingerprint(status: PqcStatus): string | null {
  if (!status.registered) return null;
  const pub = pqcStatusPublicKey(status);
  return pub ? sha256Hex(pub).replace(/^0x/, "") : "registered, key not readable";
}

/** A Native attempt from the lane's answer, or from the error when the lane gave none. */
export function nativeAttempt(action: Action, message: string, r: Submitted | Error): Attempt {
  const base = { action, lane: "native" as const, message, signed_with: "secp256k1 only" as const };
  if (r instanceof Error)
    return { ...base, accepted: false, stage: "no-answer", code: null, codespace: null, log: clip(r.message), hash: null, height: null };
  const accepted = r.stage === "block" && r.code === 0;
  const log = r.log.trim() || (accepted ? `code 0 at block ${r.height}; the chain returned no log` : `code ${r.code} ${r.codespace}`);
  return { ...base, accepted, stage: r.stage, code: r.code, codespace: r.codespace, log: clip(log), hash: r.hash, height: r.height };
}

/** An EVM attempt: the node's refusal, or the receipt it produced (or none) within the wait. */
export function evmAttempt(
  action: Action,
  message: string,
  r: { hash: string; rpcError: string | null; receipt: { status: "success" | "reverted"; block: number } | null },
): Attempt {
  const base = { action, lane: "evm" as const, message, signed_with: "secp256k1 only" as const, hash: r.hash, codespace: null };
  if (r.receipt)
    return {
      ...base,
      accepted: r.receipt.status === "success",
      stage: "receipt",
      code: r.receipt.status === "success" ? 1 : 0,
      log: `included at block ${r.receipt.block}, receipt status ${r.receipt.status}`,
      height: r.receipt.block,
    };
  if (r.rpcError !== null) return { ...base, accepted: false, stage: "rpc", code: null, log: clip(r.rpcError), height: null };
  return { ...base, accepted: false, stage: "no-answer", code: null, log: "the node took the transaction and no receipt appeared", height: null };
}

/** Case K, checked: all five actions, each once, in order. */
export function classicKEntry(e: Omit<ClassicKEntry, "id" | "title">): ClassicKEntry {
  const names = e.attempts.map((a) => a.action);
  if (names.join() !== ACTIONS.join()) throw new Error(`case K needs the attempts ${ACTIONS.join(", ")}; got ${names.join(", ")}`);
  return { id: "K", title: TITLE, ...e };
}

/** What one EVM attempt needs: a public client, the holder's wallet (secp256k1 key only) and fixed gas terms. */
export interface EvmTry {
  pub: Pick<PublicClient, "getTransactionCount" | "request" | "getTransactionReceipt">;
  wallet: Wallet;
  to: Address;
  abi: Abi;
  gas: bigint;
  gasPrice: bigint;
  waitSeconds: number;
  pollSeconds: number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Sign one legacy EVM transaction with the secp256k1 key alone, send it raw (no estimate, no retry), and look for a
 * receipt for `waitSeconds` when the node took it. Used by `pnpm classic-k` and by the site's live drill.
 */
export async function tryEvm(d: EvmTry, action: Action, functionName: "retire" | "transfer", args: readonly unknown[]): Promise<Attempt> {
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const nonce = await d.pub.getTransactionCount({ address: d.wallet.account.address, blockTag: "pending" });
  const raw = await d.wallet.signTransaction({
    account: d.wallet.account,
    chain: d.wallet.chain,
    type: "legacy",
    to: d.to,
    data: encodeFunctionData({ abi: d.abi, functionName, args } as never),
    gas: d.gas,
    gasPrice: d.gasPrice,
    nonce,
    value: 0n,
  } as never);
  const hash = keccak256(raw);
  let rpcError: string | null = null;
  try {
    await d.pub.request({ method: "eth_sendRawTransaction", params: [raw] } as never);
  } catch (err) {
    rpcError = nodeMessage(err);
  }
  let receipt: { status: "success" | "reverted"; block: number } | null = null;
  const tries = rpcError === null ? Math.max(1, Math.ceil(d.waitSeconds / d.pollSeconds)) : 1;
  for (let i = 0; i < tries && !receipt; i++) {
    try {
      const r = await d.pub.getTransactionReceipt({ hash });
      receipt = { status: r.status, block: Number(r.blockNumber) };
    } catch {
      if (i + 1 < tries) await sleep(d.pollSeconds * 1000);
    }
  }
  const shown = args.map((a) => (typeof a === "string" && a.startsWith("0x") ? a : typeof a === "string" ? JSON.stringify(a) : String(a)));
  return evmAttempt(action, `Mentari.${functionName}(${shown.join(", ")})`, { hash, rpcError, receipt });
}
