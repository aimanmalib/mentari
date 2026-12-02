import { ContractFunctionRevertedError, encodeErrorResult, parseAbi } from "viem";
import { describe, expect, it } from "vitest";
import { DemoApi, type DemoRequest } from "../src/demo/api.js";
import { noV2Chain, planPress, pressV2, type V2DemoChain, type V2DemoConfig, type V2Deps, type V2Kind, type V2PressResult } from "../src/demo/v2demo.js";
import { demoLimits, FakeChain } from "./fixture.js";

const req = (url: string, over: Partial<DemoRequest> = {}): DemoRequest => ({
  method: "POST",
  url,
  ip: "203.0.113.7",
  contentType: "application/json",
  ...over,
});
const body = (r: { body: unknown }): any => JSON.parse(String(r.body));
const vintage = (system: number, day: number, minted: number, retired: number) => ({ system, day, minted, retired });

describe("planPress", () => {
  const vintages = [vintage(1, 20787, 23_000, 22_900), vintage(2, 20786, 37_000, 0), vintage(1, 20786, 23_000, 0)];

  it("retires against the oldest vintage that has enough left", () => {
    expect(planPress("retire", vintages, 10_000n, 500)).toEqual({ v: vintages[2], wh: 500 });
    expect(planPress("retire", vintages, 499n, 500)).toBeNull();
  });

  it("over-asks the smallest vintage by one, only when the balance covers it", () => {
    expect(planPress("over", vintages, 10_000n, 500)).toEqual({ v: vintages[0], wh: 101 });
    expect(planPress("over", vintages, 100n, 500)).toBeNull();
    expect(planPress("over", [vintage(1, 1, 5, 5)], 10_000n, 500)).toBeNull();
  });
});

const DAY = 20_788;
const cfg = (target: "registry" | "receipts"): V2DemoConfig => ({
  target,
  mentariV2: "0xa38b5261c463f581d1d721fe2fd4e73f406fe2dc",
  nativeChainId: "qorechain-diana",
  rest: "https://rest.invalid",
  evmRpc: "https://rpc.invalid",
  evmChainId: 9800,
  systems: [1],
  firstDay: DAY - 2,
  gas: 3_000_000,
  retireWh: 500,
  memo: "Try it v2",
  validitySeconds: 900,
});

const ERRORS = parseAbi([
  "error VintageExhausted(uint32 system, uint32 day, uint64 remaining, uint64 wh)",
  "error BridgeCallFailed(bytes reason)",
  "error Error(string)",
]);
/** What a failed MsgCrossVMCall's log says on the Native lane (case J2): no reason. */
const GENERIC_LOG = "failed to execute message; message index: 0: execution reverted: EVM contract execution failed: EVM contract execution failed";

/** A chain where the vintage rule refuses whatever exceeds a vintage, like both v2 deployments. */
function fakeDeps(state: { remaining: number; balance: bigint }, target: "registry" | "receipts", logQuotes = true) {
  const steps: string[] = [];
  let refused = false;
  let retirements = 0;
  const minted = 23_000;
  const deps: V2Deps = {
    holder: "0x00000000000000000000000000000000000000aa",
    sign: (text, bytes) => {
      steps.push(`sign:${text.split("\n")[0]}:${bytes}`);
      return "0x01";
    },
    pub: {
      readContract: (async (a: { functionName: string; args: unknown[] }) => {
        if (a.functionName === "balanceOf") return state.balance;
        if (a.functionName === "vintage") {
          const day = Number(a.args[1]);
          return day === DAY - 2 ? { minted: BigInt(minted), retired: BigInt(minted - state.remaining) } : { minted: 0n, retired: 0n };
        }
        if (a.functionName === "retireText") return "Mentari v2: retire certificates\n…";
        if (a.functionName === "retireMessage") return "0xabcd";
        if (a.functionName === "retirementsCount") return BigInt(retirements);
        if (a.functionName === "retirement") return { receiptId: 131n };
        throw new Error(a.functionName);
      }) as never,
      simulateContract: (async () => {
        // The registry deployment reverts with the bridge's refusal; the receipts deployment with its own error.
        const words = `cross-VM call failed: vintage 1/${DAY - 2} has 100 Wh left to retire, 101 Wh asked: execute wasm contract failed`;
        const data =
          target === "registry"
            ? encodeErrorResult({ abi: ERRORS, errorName: "BridgeCallFailed", args: [encodeErrorResult({ abi: ERRORS, errorName: "Error", args: [words] })] })
            : encodeErrorResult({ abi: ERRORS, errorName: "VintageExhausted", args: [1, DAY - 2, 100n, 101n] });
        throw new ContractFunctionRevertedError({ abi: ERRORS, data, functionName: "retire" });
      }) as never,
    },
    caller: {
      call: async (c) => {
        steps.push("send");
        const claim = c.args[0] as { wh: bigint };
        refused = Number(claim.wh) > state.remaining;
        if (!refused) {
          state.remaining -= Number(claim.wh);
          state.balance -= claim.wh;
          retirements += 1;
        }
        return { cosmosTx: "TX1", status: refused ? "reverted" : "success", height: 9, gasUsed: 1, code: refused ? 14 : 0, codespace: refused ? "crossvm" : "" };
      },
    },
    txLog: async () =>
      refused && target === "registry" && logQuotes ? `execute failed: vintage 1/${DAY - 2} has 100 Wh left to retire, 101 Wh asked: crossvm` : GENERIC_LOG,
    now: () => (DAY + 0.5) * 86_400_000,
  };
  return { deps, steps };
}

describe("pressV2", () => {
  it("signs the contract's text, retires, and reports the receipt and the state before and after", async () => {
    const { deps, steps } = fakeDeps({ remaining: 23_000, balance: 1000n }, "receipts");
    const marks: string[] = [];
    const r = (await pressV2(cfg("receipts"), deps, "retire", () => marks.push("commit")))!;
    expect(r).toMatchObject({ target: "receipts", kind: "retire", accepted: true, asExpected: true, wh: 500, refusal: null, receiptId: 131 });
    expect(r.signedText).toContain("Mentari v2: retire certificates");
    expect(r.vintage).toMatchObject({ retiredBefore: 0, retiredAfter: 500 });
    expect(r.holder).toMatchObject({ before: "1000", after: "500" });
    expect(steps).toEqual(["sign:Mentari v2: retire certificates:0xabcd", "send"]);
    expect(marks).toEqual(["commit"]);
  });

  it("registry: shows the Native registry's refusal in its own words", async () => {
    const { deps } = fakeDeps({ remaining: 100, balance: 1000n }, "registry");
    const r = (await pressV2(cfg("registry"), deps, "over"))!;
    expect(r).toMatchObject({ accepted: false, asExpected: true, wh: 101, refusedBy: "native", receiptId: null });
    expect(r.refusal).toBe(`vintage 1/${DAY - 2} has 100 Wh left to retire, 101 Wh asked`);
    expect(r.holder.before).toBe(r.holder.after);
    // When the Native log names no reason, the simulation's BridgeCallFailed does, and it is still the registry's.
    const generic = fakeDeps({ remaining: 100, balance: 1000n }, "registry", false);
    const g = (await pressV2(cfg("registry"), generic.deps, "over"))!;
    expect(g).toMatchObject({ accepted: false, asExpected: true, refusedBy: "native", refusal: `vintage 1/${DAY - 2} has 100 Wh left to retire, 101 Wh asked` });
  });

  it("receipts: names the EVM contract's refusal", async () => {
    const { deps } = fakeDeps({ remaining: 100, balance: 1000n }, "receipts");
    const r = (await pressV2(cfg("receipts"), deps, "over"))!;
    expect(r).toMatchObject({ accepted: false, asExpected: true, refusedBy: "evm", refusal: "VintageExhausted" });
  });

  it("sends nothing when no vintage and balance allow the press", async () => {
    const { deps, steps } = fakeDeps({ remaining: 5000, balance: 10n }, "receipts");
    expect(await pressV2(cfg("receipts"), deps, "over")).toBeNull();
    expect(steps).toEqual([]);
  });
});

class FakeV2 implements V2DemoChain {
  presses: V2Kind[] = [];
  constructor(private readonly result: V2PressResult | null) {}
  ready() {
    return true;
  }
  async press(kind: V2Kind, beforeSend?: () => void) {
    this.presses.push(kind);
    if (this.result) beforeSend?.();
    return this.result;
  }
}

const RESULT: V2PressResult = {
  target: "registry",
  kind: "over",
  accepted: false,
  asExpected: true,
  cosmosTx: "TX1",
  height: 9,
  code: 14,
  codespace: "crossvm",
  refusedBy: "native",
  refusal: "vintage 1/20786 has 100 Wh left to retire, 101 Wh asked",
  signedText: "Mentari v2: retire certificates\n…",
  receiptId: null,
  wh: 101,
  vintage: { system: 1, day: 20786, minted: 23_000, retiredBefore: 22_900, retiredAfter: 22_900 },
  holder: { address: "0xaa", before: "1000", after: "1000" },
};

describe("DemoApi v2 routes", () => {
  it("answers a press on its target with the chain's verdict", async () => {
    const registry = new FakeV2(RESULT);
    const api = new DemoApi(demoLimits({ perIpPerHour: 9, perDay: 9 }), new FakeChain(), undefined, undefined, undefined, { registry });
    const r = await api.handle(req("/api/demo/v2/registry/over"));
    expect(r.status).toBe(200);
    expect(body(r)).toMatchObject({ ok: true, action: "v2-registry-over", refusal: RESULT.refusal, asExpected: true });
    expect(registry.presses).toEqual(["over"]);
    expect(body(await api.handle(req("/api/demo/v2/receipts/retire")))).toMatchObject({ ok: false, reason: "unavailable" });
  });

  it("is unavailable until a target is switched on, and checks method and body type", async () => {
    const off = new DemoApi(demoLimits(), new FakeChain(), undefined, undefined, undefined, { receipts: noV2Chain });
    expect(body(await off.handle(req("/api/demo/v2/receipts/retire")))).toMatchObject({ ok: false, reason: "unavailable" });
    const api = new DemoApi(demoLimits(), new FakeChain(), undefined, undefined, undefined, { receipts: new FakeV2(RESULT) });
    expect((await api.handle(req("/api/demo/v2/receipts/retire", { method: "GET" }))).status).toBe(405);
    expect((await api.handle(req("/api/demo/v2/receipts/retire", { contentType: "text/plain" }))).status).toBe(415);
    expect((await api.handle(req("/api/demo/v2/receipts/other"))).status).toBe(404);
    expect((await api.handle(req("/api/demo/v2/retire"))).status).toBe(404);
  });

  it("uses no quota when nothing can be sent, and shares the limits", async () => {
    const api = new DemoApi(demoLimits({ perIpPerHour: 1, perDay: 9 }), new FakeChain(), undefined, undefined, undefined, { receipts: new FakeV2(null) });
    expect(body(await api.handle(req("/api/demo/v2/receipts/over")))).toMatchObject({ ok: false, reason: "no-certificates" });
    expect(body(await api.handle(req("/api/demo/v2/receipts/over")))).toMatchObject({ ok: false, reason: "no-certificates" });
    const used = new DemoApi(demoLimits({ perIpPerHour: 1, perDay: 9 }), new FakeChain(), undefined, undefined, undefined, { receipts: new FakeV2(RESULT) });
    expect((await used.handle(req("/api/demo/v2/receipts/over"))).status).toBe(200);
    expect(body(await used.handle(req("/api/demo/v2/receipts/retire")))).toMatchObject({ ok: false, reason: "ip-limit" });
  });
});
