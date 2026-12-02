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

const vintage = (system: number, day: number, minted: number, retired: number) => ({ system, day, minted, retired, remaining: minted - retired });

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

const CFG: V2DemoConfig = {
  mentariV2: "0x055ce4c73a923b9600683610d1d8d73e11ef575e",
  registry: "qor1gvwqmvy3ceernegpdj0vv55mrdalr0fwp79n5ypd9kwvzhnfgr0q4c89ud",
  rest: "https://rest.invalid",
  evmRpc: "https://rpc.invalid",
  evmChainId: 9800,
  systems: [1],
  gas: 3_000_000,
  retireWh: 500,
  memo: "Try it v2",
  validitySeconds: 900,
};

/** A chain where the registry refuses whatever exceeds a vintage, like mentari-registry. */
function fakeDeps(state: { remaining: number; balance: bigint }) {
  const sent: { args: readonly unknown[] }[] = [];
  const steps: string[] = [];
  let refused = false;
  const deps: V2Deps = {
    holder: "0x00000000000000000000000000000000000000aa",
    sign: () => {
      steps.push("sign");
      return "0x01";
    },
    pub: {
      readContract: (async (a: { functionName: string }) => (a.functionName === "balanceOf" ? state.balance : "0xabcd")) as never,
    },
    query: (async (q: Record<string, unknown>) =>
      "vintages" in q ? { vintages: [vintage(1, 20786, 23_000, 23_000 - state.remaining)] } : vintage(1, 20786, 23_000, 23_000 - state.remaining)) as never,
    caller: {
      call: async (c) => {
        steps.push("send");
        sent.push({ args: c.args });
        const claim = c.args[0] as { wh: bigint };
        refused = Number(claim.wh) > state.remaining;
        if (!refused) {
          state.remaining -= Number(claim.wh);
          state.balance -= claim.wh;
        }
        return { cosmosTx: "TX1", status: refused ? "reverted" : "success", height: 9, gasUsed: 1, code: refused ? 14 : 0, codespace: refused ? "crossvm" : "" };
      },
    },
    txLog: async () => (refused ? "execute failed: vintage 1/20786 has 100 Wh left to retire, 101 Wh asked: crossvm" : ""),
    now: () => 1_700_000_000_000,
  };
  return { deps, sent, steps };
}

describe("pressV2", () => {
  it("retires and reports the vintage and the holder before and after", async () => {
    const { deps, steps } = fakeDeps({ remaining: 23_000, balance: 1000n });
    const marks: string[] = [];
    const r = (await pressV2(CFG, deps, "retire", () => marks.push("commit")))!;
    expect(r).toMatchObject({ kind: "retire", accepted: true, asExpected: true, wh: 500, refusal: null });
    expect(r.vintage).toMatchObject({ retiredBefore: 0, retiredAfter: 500 });
    expect(r.holder).toMatchObject({ before: "1000", after: "500" });
    expect(steps).toEqual(["sign", "send"]);
    expect(marks).toEqual(["commit"]);
  });

  it("over-asks, and shows the registry's refusal with nothing changed", async () => {
    const { deps } = fakeDeps({ remaining: 100, balance: 1000n });
    const r = (await pressV2(CFG, deps, "over"))!;
    expect(r).toMatchObject({ kind: "over", accepted: false, asExpected: true, wh: 101, code: 14 });
    expect(r.refusal).toBe("vintage 1/20786 has 100 Wh left to retire, 101 Wh asked");
    expect(r.holder.before).toBe(r.holder.after);
    expect(r.vintage.retiredBefore).toBe(r.vintage.retiredAfter);
  });

  it("sends nothing when no vintage and balance allow the press", async () => {
    const { deps, sent } = fakeDeps({ remaining: 5000, balance: 10n });
    expect(await pressV2(CFG, deps, "over")).toBeNull();
    expect(sent).toEqual([]);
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
  kind: "over",
  accepted: false,
  asExpected: true,
  cosmosTx: "TX1",
  height: 9,
  code: 14,
  codespace: "crossvm",
  refusal: "vintage 1/20786 has 100 Wh left to retire, 101 Wh asked",
  wh: 101,
  vintage: { system: 1, day: 20786, minted: 23_000, retiredBefore: 22_900, retiredAfter: 22_900 },
  holder: { address: "0xaa", before: "1000", after: "1000" },
};

describe("DemoApi v2 routes", () => {
  it("answers a press with the chain's verdict", async () => {
    const v2 = new FakeV2(RESULT);
    const api = new DemoApi(demoLimits({ perIpPerHour: 9, perDay: 9 }), new FakeChain(), undefined, undefined, undefined, v2);
    const r = await api.handle(req("/api/demo/v2/over"));
    expect(r.status).toBe(200);
    expect(body(r)).toMatchObject({ ok: true, action: "v2-over", refusal: RESULT.refusal, asExpected: true });
    expect(v2.presses).toEqual(["over"]);
  });

  it("is unavailable until v2 is switched on, and checks method and body type", async () => {
    const off = new DemoApi(demoLimits(), new FakeChain(), undefined, undefined, undefined, noV2Chain);
    expect(body(await off.handle(req("/api/demo/v2/retire")))).toMatchObject({ ok: false, reason: "unavailable" });
    const api = new DemoApi(demoLimits(), new FakeChain(), undefined, undefined, undefined, new FakeV2(RESULT));
    expect((await api.handle(req("/api/demo/v2/retire", { method: "GET" }))).status).toBe(405);
    expect((await api.handle(req("/api/demo/v2/retire", { contentType: "text/plain" }))).status).toBe(415);
    expect((await api.handle(req("/api/demo/v2/other"))).status).toBe(404);
  });

  it("uses no quota when nothing can be sent, and shares the limits", async () => {
    const api = new DemoApi(demoLimits({ perIpPerHour: 1, perDay: 9 }), new FakeChain(), undefined, undefined, undefined, new FakeV2(null));
    expect(body(await api.handle(req("/api/demo/v2/over")))).toMatchObject({ ok: false, reason: "no-certificates" });
    expect(body(await api.handle(req("/api/demo/v2/over")))).toMatchObject({ ok: false, reason: "no-certificates" });
    const used = new DemoApi(demoLimits({ perIpPerHour: 1, perDay: 9 }), new FakeChain(), undefined, undefined, undefined, new FakeV2(RESULT));
    expect((await used.handle(req("/api/demo/v2/over"))).status).toBe(200);
    expect(body(await used.handle(req("/api/demo/v2/retire")))).toMatchObject({ ok: false, reason: "ip-limit" });
  });
});
