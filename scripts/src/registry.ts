import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { bech32ToHex, hexToBech32 } from "@qorechain/sdk";
import { MsgResetCircuitBreaker, MsgTripCircuitBreaker } from "cosmjs-types/cosmos/circuit/v1/tx";
import { MsgStoreCode } from "cosmjs-types/cosmwasm/wasm/v1/tx";
import { AccessType } from "cosmjs-types/cosmwasm/wasm/v1/types";

/**
 * The Native registry of Mentari v2 (`native/contracts/mentari-registry`): its address before it exists, and the
 * governance messages that store it and put it on the CrossVM bridge allowlist. Pure functions; the CLI in
 * `registry.ts` reads the chain and signs.
 *
 * Uploading Wasm on QoreChain goes through governance: MsgStoreCode is closed to everyone and also held by the
 * circuit breaker, so the store proposal opens the breaker, stores the code and closes it again, in the shape of the
 * builder proposals that passed (#50, #55, #61). The allowlist proposal replaces every crossvm parameter at once, so
 * it is built from the parameters in force with exactly one target added (#53, #59, #67).
 */

export const STORE_CODE = "/cosmwasm.wasm.v1.MsgStoreCode";
/** instantiate2 salt. The registry's address depends only on the code checksum, the creator and this salt. */
export const SALT = "mentari-registry-v1";
export const LABEL = "mentari-registry";

export const sha256 = (...parts: Uint8Array[]): Uint8Array => {
  const h = createHash("sha256");
  for (const p of parts) h.update(p);
  return new Uint8Array(h.digest());
};
const hex = (b: Uint8Array): string => Buffer.from(b).toString("hex");
const u64be = (n: number): Uint8Array => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
};

/** The bytes of a qor1 address (20 for an account or EVM contract, 32 for a Wasm contract). */
export function addressBytes(addr: string): Uint8Array {
  return Buffer.from(bech32ToHex(addr).replace(/^0x/, ""), "hex");
}

/**
 * wasmd's instantiate2 address with fix_msg = false (wasmd `BuildContractAddressPredictable`, ADR-028
 * `address.Module("wasm", key)`): sha256(sha256("module") || "wasm\0" || key), where key is each of checksum,
 * creator and salt prefixed by its length as a big-endian u64, followed by a zero length for the init message.
 */
export function instantiate2Address(checksum: Uint8Array, creator: string, salt: string, prefix = "qor"): string {
  const c = addressBytes(creator);
  const s = Buffer.from(salt, "utf8");
  const key = Buffer.concat([u64be(checksum.length), checksum, u64be(c.length), c, u64be(s.length), s, u64be(0)]);
  const addr = sha256(sha256(Buffer.from("module")), Buffer.from("wasm\0"), key);
  return hexToBech32(`0x${hex(addr)}`, prefix);
}

/** The qor1 account of an EVM address: the same 20 bytes. This is the `sender` a bridge call presents. */
export function evmToNative(evm: string, prefix = "qor"): string {
  if (!/^0x[0-9a-fA-F]{40}$/.test(evm)) throw new Error(`not an EVM address: ${evm}`);
  return hexToBech32(evm.toLowerCase(), prefix);
}

export interface Any {
  typeUrl: string;
  value: Uint8Array;
}

/** The three messages of the store proposal: open the breaker for MsgStoreCode, store, close it again. */
export function storeMessages(authority: string, wasm: Uint8Array): Any[] {
  return [
    {
      typeUrl: "/cosmos.circuit.v1.MsgResetCircuitBreaker",
      value: MsgResetCircuitBreaker.encode({ authority, msgTypeUrls: [STORE_CODE] }).finish(),
    },
    {
      typeUrl: STORE_CODE,
      value: MsgStoreCode.encode(
        MsgStoreCode.fromPartial({
          sender: authority,
          wasmByteCode: gzipSync(wasm, { level: 9 }),
          instantiatePermission: { permission: AccessType.ACCESS_TYPE_EVERYBODY, addresses: [] },
        }),
      ).finish(),
    },
    {
      typeUrl: "/cosmos.circuit.v1.MsgTripCircuitBreaker",
      value: MsgTripCircuitBreaker.encode({ authority, msgTypeUrls: [STORE_CODE] }).finish(),
    },
  ];
}

/** The crossvm parameters as REST returns them (snake_case). */
export interface LiveCrossVmParams {
  max_message_size: string;
  max_queue_size: number;
  queue_timeout_blocks: string;
  enabled: boolean;
  bridge_allowed_targets: string[];
  bridge_target_pins: { target: string; code_id: string; history_len: string; svm_code_hash?: string | null; svm_deploy_slot?: string }[];
  max_pending_per_sender: number;
  max_cosmos_tx_gas: string;
  record_retention_blocks: string;
  max_block_wasm_gas: string;
  max_tx_wasm_share_bps: number;
  max_block_level_wasm_gas: string;
  queue_wasm_reserve_bps: number;
  wasm_congestion_max_factor: number;
  wasm_congestion_target_bps: number;
  max_block_upload_bps: number;
  max_queue_timeouts_per_block: number;
  bridge_svm_strict_cpi?: string[];
  [k: string]: unknown;
}

/**
 * The MsgUpdateParams fields (camelCase, as `qorechainTypes.crossvm.MsgUpdateParams` takes them) that keep every
 * live value and add `target` to the allowlist, unpinned. Refuses when the target is already listed, when a live
 * target has no pin entry we could copy faithfully, or when the live state holds something this message cannot carry.
 */
export function allowlistUpdate(authority: string, live: LiveCrossVmParams, target: string): Record<string, unknown> {
  const entry = `cosmwasm:${target}`;
  if (live.bridge_allowed_targets.includes(entry)) throw new Error(`${entry} is already allowlisted`);
  if ((live.bridge_svm_strict_cpi ?? []).length > 0) {
    throw new Error("bridge_svm_strict_cpi is set on chain; this message would clear it. Stop.");
  }
  for (const p of live.bridge_target_pins) {
    if (p.svm_code_hash || (p.svm_deploy_slot && p.svm_deploy_slot !== "0")) {
      throw new Error(`pin ${p.target} carries SVM fields this encoder does not copy. Stop.`);
    }
  }
  return {
    authority,
    maxMessageSize: String(live.max_message_size),
    maxQueueSize: Number(live.max_queue_size),
    queueTimeoutBlocks: String(live.queue_timeout_blocks),
    enabled: Boolean(live.enabled),
    bridgeAllowedTargets: [...live.bridge_allowed_targets, entry],
    bridgeTargetPins: live.bridge_target_pins.map((p) => ({ target: p.target, codeId: p.code_id, historyLen: p.history_len })),
    maxPendingPerSender: Number(live.max_pending_per_sender),
    maxCosmosTxGas: String(live.max_cosmos_tx_gas),
    recordRetentionBlocks: String(live.record_retention_blocks),
    maxBlockWasmGas: String(live.max_block_wasm_gas),
    maxTxWasmShareBps: Number(live.max_tx_wasm_share_bps),
    maxBlockLevelWasmGas: String(live.max_block_level_wasm_gas),
    queueWasmReserveBps: Number(live.queue_wasm_reserve_bps),
    wasmCongestionMaxFactor: Number(live.wasm_congestion_max_factor),
    wasmCongestionTargetBps: Number(live.wasm_congestion_target_bps),
    maxBlockUploadBps: Number(live.max_block_upload_bps),
    maxQueueTimeoutsPerBlock: Number(live.max_queue_timeouts_per_block),
  };
}

/**
 * Every difference between the live parameters and the update, as "field: before -> after" lines. The allowlist
 * proposal is sent only when this is exactly one line: the added target.
 */
export function paramsDiff(live: LiveCrossVmParams, update: Record<string, unknown>): string[] {
  const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
  const out: string[] = [];
  for (const [k, v] of Object.entries(update)) {
    if (k === "authority") continue;
    const s = snake(k);
    if (s === "bridge_allowed_targets") {
      const before = new Set(live.bridge_allowed_targets);
      const after = v as string[];
      for (const t of live.bridge_allowed_targets) if (!after.includes(t)) out.push(`${s}: removed ${t}`);
      for (const t of after) if (!before.has(t)) out.push(`${s}: added ${t}`);
      continue;
    }
    if (s === "bridge_target_pins") {
      const norm = (p: { target: string; code_id?: string; codeId?: string; history_len?: string; historyLen?: string }) =>
        `${p.target}#${p.code_id ?? p.codeId}#${p.history_len ?? p.historyLen}`;
      const a = live.bridge_target_pins.map(norm).join("|");
      const b = (v as { target: string; codeId: string; historyLen: string }[]).map(norm).join("|");
      if (a !== b) out.push(`${s}: ${a} -> ${b}`);
      continue;
    }
    if (String(live[s]) !== String(v)) out.push(`${s}: ${String(live[s])} -> ${String(v)}`);
  }
  return out;
}

export interface StoreSummaryInput {
  sha256: string;
  bytes: number;
  repo: string;
  commit: string;
  image: string;
}

export const STORE_TITLE = "Testnet: store mentari-registry, the Native vintage registry of Mentari solar certificates";

export function storeSummary(s: StoreSummaryInput): string {
  return (
    `Stores mentari-registry 0.1.0 (sha256 ${s.sha256}, ${s.bytes} bytes, built reproducibly with ${s.image} ` +
    `from native/ in ${s.repo} at commit ${s.commit}) for the Build Before Q-Day Cross-VM track. Mentari mints one ` +
    `certificate per solar watt-hour when a meter's ML-DSA-87 signed daily reading passes pqcVerify on the EVM lane. ` +
    `This contract is the Native registry of record for each vintage (one system, one UTC day): the MentariV2 EVM ` +
    `contract writes every mint and every retirement here through the 0x0901 bridge in the same transaction, and the ` +
    `registry refuses a vintage minted twice, a retirement id used twice or out of order, and any retirement that ` +
    `would take a vintage past what its meter attested, which reverts the whole EVM transaction. It will be ` +
    `instantiated with instantiate2 (salt "${SALT}"), no admin and no migrate entry point; its creator can bind the ` +
    `controller (the MentariV2 contract) once and never again. A second proposal adds the instance to ` +
    `bridge_allowed_targets.`
  );
}

export const ALLOWLIST_TITLE = "Testnet: allow cross-VM bridge calls to the Mentari vintage registry";

export function allowlistSummary(target: string, storeProposal: string): string {
  return (
    `Adds the Mentari vintage registry ${target} to bridge_allowed_targets, unpinned: it is created by instantiate2 ` +
    `(salt "${SALT}") from the code stored by proposal #${storeProposal}, with no admin, so it can never be migrated ` +
    `(the FAQ allows a contract without an admin to be listed unpinned). Its address is fixed by the code checksum, ` +
    `the creator and the salt, and the instance will exist before this proposal executes. It lets the MentariV2 EVM ` +
    `contract record each mint and retirement of solar certificates on the Native lane in the same transaction; the ` +
    `registry accepts writes only from that one controller. All other cross-VM parameters, targets and pins are ` +
    `unchanged.`
  );
}
