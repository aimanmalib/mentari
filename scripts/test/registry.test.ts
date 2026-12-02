import { gunzipSync } from "node:zlib";
import { MsgResetCircuitBreaker, MsgTripCircuitBreaker } from "cosmjs-types/cosmos/circuit/v1/tx";
import { MsgStoreCode } from "cosmjs-types/cosmwasm/wasm/v1/tx";
import { AccessType } from "cosmjs-types/cosmwasm/wasm/v1/types";
import { describe, expect, it } from "vitest";
import {
  STORE_CODE,
  allowlistSummary,
  allowlistUpdate,
  evmToNative,
  instantiate2Address,
  paramsDiff,
  storeMessages,
  storeSummary,
  type LiveCrossVmParams,
} from "../src/registry.js";

const GOV = "qor10d07y265gmmuvt4z0w9aw880jnsr700jwfyxr3";

/** The crossvm parameters on chain on 2 December 2026 (REST, 12:05 UTC), trimmed to two targets. */
function live(): LiveCrossVmParams {
  return {
    max_message_size: "65536",
    max_queue_size: 1000,
    queue_timeout_blocks: "100",
    enabled: true,
    bridge_allowed_targets: [
      "cosmwasm:qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8",
      "svm:11111111111111111111111111111111",
    ],
    bridge_target_pins: [
      {
        target: "cosmwasm:qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8",
        code_id: "865",
        history_len: "1",
        svm_code_hash: null,
        svm_deploy_slot: "0",
      },
    ],
    max_pending_per_sender: 100,
    max_cosmos_tx_gas: "50000000",
    record_retention_blocks: "100000",
    max_block_wasm_gas: "3000000",
    max_tx_wasm_share_bps: 5000,
    max_block_level_wasm_gas: "10000000",
    queue_wasm_reserve_bps: 2500,
    wasm_congestion_max_factor: 20,
    wasm_congestion_target_bps: 5000,
    wasm_congestion_factor_micro: "1000000",
    max_block_upload_bps: 5000,
    max_queue_timeouts_per_block: 100,
    bridge_svm_strict_cpi: [],
    bridge_svm_strict_delisted: [],
  };
}

describe("instantiate2 address", () => {
  it("reproduces CargoDeed's live registry (code 868, created with instantiate2)", () => {
    const checksum = Buffer.from("93cb981eb315c566ee9fd17b0f45ba83705ac911425c65f9bfec09d29affa770", "hex");
    expect(instantiate2Address(new Uint8Array(checksum), "qor198pa2u9c0xywv653heufu3hj34yepjezn577k3", "cargodeed-registry-v1")).toBe(
      "qor1l0uehljc7y0eg68s34nx4n350kqz69x8pj88c05lt2qrgqymqdusgwp8z0",
    );
  });

  it("changes with the salt and the creator", () => {
    const sum = new Uint8Array(32).fill(7);
    const a = instantiate2Address(sum, "qor1nhh5zsnhyag9f06ct6hpe34yk2m8xputtw4t63", "mentari-registry-v1");
    expect(instantiate2Address(sum, "qor1nhh5zsnhyag9f06ct6hpe34yk2m8xputtw4t63", "mentari-registry-v2")).not.toBe(a);
    expect(instantiate2Address(sum, "qor198pa2u9c0xywv653heufu3hj34yepjezn577k3", "mentari-registry-v1")).not.toBe(a);
  });

  it("maps an EVM contract to the qor1 account the bridge presents", () => {
    // Receipt 122 of the workshop book was written by Mentari v1 0xf5cb…a448 and records this sender.
    expect(evmToNative("0xf5cb2c6048a7ce8c5a7accc66eb8efc33942a448")).toBe("qor17h9jcczg5l8gckn6enrxaw80cvu59fzg2335fw");
    expect(() => evmToNative("0x1234")).toThrow();
  });
});

describe("store proposal messages", () => {
  it("open the breaker, store gzipped code for everybody, close the breaker, all as governance", () => {
    const wasm = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
    const [reset, store, trip] = storeMessages(GOV, wasm);
    expect(reset!.typeUrl).toBe("/cosmos.circuit.v1.MsgResetCircuitBreaker");
    expect(MsgResetCircuitBreaker.decode(reset!.value)).toEqual({ authority: GOV, msgTypeUrls: [STORE_CODE] });
    expect(store!.typeUrl).toBe(STORE_CODE);
    const s = MsgStoreCode.decode(store!.value);
    expect(s.sender).toBe(GOV);
    expect(Buffer.from(gunzipSync(s.wasmByteCode))).toEqual(Buffer.from(wasm));
    expect(s.instantiatePermission?.permission).toBe(AccessType.ACCESS_TYPE_EVERYBODY);
    expect(trip!.typeUrl).toBe("/cosmos.circuit.v1.MsgTripCircuitBreaker");
    expect(MsgTripCircuitBreaker.decode(trip!.value)).toEqual({ authority: GOV, msgTypeUrls: [STORE_CODE] });
  });

  it("summaries name the checksum, the build and the one-time bind", () => {
    const s = storeSummary({ sha256: "ab".repeat(32), bytes: 123, repo: "https://x", commit: "c0ffee", image: "img:1" });
    expect(s).toContain("ab".repeat(32));
    expect(s).toContain("no admin");
    expect(s).toContain("c0ffee");
    expect(allowlistSummary("qor1target", "70")).toContain("#70");
  });
});

describe("allowlist update", () => {
  const target = "qor1gvwqmvy3ceernegpdj0vv55mrdalr0fwp79n5ypd9kwvzhnfgr0q4c89ud";

  it("keeps every live value and adds exactly one unpinned target", () => {
    const l = live();
    const u = allowlistUpdate(GOV, l, target);
    expect(paramsDiff(l, u)).toEqual([`bridge_allowed_targets: added cosmwasm:${target}`]);
    expect(u.bridgeTargetPins).toEqual([
      { target: l.bridge_target_pins[0]!.target, codeId: "865", historyLen: "1" },
    ]);
    expect(u.bridgeAllowedTargets).toEqual([...l.bridge_allowed_targets, `cosmwasm:${target}`]);
  });

  it("refuses a target already listed and live state it cannot carry", () => {
    const l = live();
    expect(() => allowlistUpdate(GOV, l, "qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8")).toThrow(/already/);
    expect(() => allowlistUpdate(GOV, { ...l, bridge_svm_strict_cpi: ["x"] }, target)).toThrow(/strict_cpi/);
    const pinned = live();
    pinned.bridge_target_pins[0]!.svm_code_hash = "aa";
    expect(() => allowlistUpdate(GOV, pinned, target)).toThrow(/SVM/);
  });

  it("reports any other change, so the CLI can refuse it", () => {
    const l = live();
    const u = { ...allowlistUpdate(GOV, l, target), maxQueueSize: 5 };
    expect(paramsDiff(l, u)).toHaveLength(2);
  });
});
