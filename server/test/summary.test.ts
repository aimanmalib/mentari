import { encodeFunctionData, parseAbi } from "viem";
import { describe, expect, it } from "vitest";
import { route } from "../src/app.js";
import { decodeReading, Summary, type SummaryChain } from "../src/summary.js";

const attestAbi = parseAbi(["function attest(uint32 id, uint32 day, uint64 wh, bytes sig)"]);
const calldata = encodeFunctionData({ abi: attestAbi, functionName: "attest", args: [3, 20788, 65107n, "0x1234"] });
const counters = { minted: "1417797", retired: "19500", supply: "1398297", retirementsCount: 39, latestReceipt: 124, block: 11150000 };

function chain(over: Partial<SummaryChain> = {}, calls = { n: 0 }): SummaryChain {
  return {
    counters: async () => {
      calls.n++;
      return counters;
    },
    newestReading: async () => ({ cosmosTx: "A".repeat(64), height: 11116550, calldata }),
    ...over,
  };
}

describe("/api/summary", () => {
  it("decodes the newest reading's system, day and watt-hours from its attest calldata", () => {
    expect(decodeReading(calldata)).toEqual({ system: 3, day: 20788, wh: "65107" });
    expect(decodeReading("0xdeadbeef")).toBeNull();
  });

  it("answers the counters and the newest reading, and says when it read them", async () => {
    const s = new Summary({ cacheSeconds: 15 }, chain(), () => Date.parse("2026-12-02T15:00:00Z"));
    const reply = await s.handle("GET");
    expect(reply.status).toBe(200);
    expect(reply.headers["cache-control"]).toBe("public, max-age=15");
    expect(JSON.parse(String(reply.body))).toEqual({
      ...counters,
      reading: { system: 3, day: 20788, wh: "65107", height: 11116550, cosmosTx: "A".repeat(64) },
      readAt: "2026-12-02T15:00:00.000Z",
    });
  });

  it("reads the chain once per cache period, even for requests that arrive together", async () => {
    let now = 0;
    const calls = { n: 0 };
    const s = new Summary({ cacheSeconds: 15 }, chain({}, calls), () => now);
    await Promise.all([s.value(), s.value(), s.value()]);
    expect(calls.n).toBe(1);
    now = 14_000;
    await s.value();
    expect(calls.n).toBe(1);
    now = 15_001;
    const stale = await s.value();
    expect(stale.readAt).toBe(new Date(0).toISOString());
    expect(calls.n).toBe(2);
    await new Promise((r) => setTimeout(r, 0));
    expect((await s.value()).readAt).toBe(new Date(15_001).toISOString());
  });

  it("still answers the counters when the reading list fails, and 502 when the counters fail", async () => {
    const noReading = new Summary({ cacheSeconds: 15 }, chain({ newestReading: async () => Promise.reject(new Error("rest")) }));
    expect((await noReading.value()).reading).toBeNull();
    const down = new Summary({ cacheSeconds: 15 }, chain({ counters: async () => Promise.reject(new Error("rpc")) }));
    // A failed refresh after a good read keeps answering the last good value.
    let now = 0;
    let fail = false;
    const flaky = new Summary({ cacheSeconds: 15 }, chain({ counters: async () => (fail ? Promise.reject(new Error("rpc")) : counters) }), () => now);
    await flaky.value();
    fail = true;
    now = 20_000;
    expect((await flaky.handle("GET")).status).toBe(200);
    expect((await down.handle("GET")).status).toBe(502);
    expect((await down.handle("POST")).status).toBe(405);
  });

  it("is routed at /api/summary when configured, and is a 404 like any unknown /api path when not", async () => {
    const summary = new Summary({ cacheSeconds: 15 }, chain());
    const info = { method: "GET", url: "/api/summary", ip: "1.2.3.4" };
    const parts = { summary } as unknown as Parameters<typeof route>[1];
    expect((await route(info, parts)).status).toBe(200);
    expect((await route(info, {} as Parameters<typeof route>[1])).status).toBe(404);
  });
});
