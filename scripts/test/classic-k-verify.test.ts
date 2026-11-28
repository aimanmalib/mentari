import { describe, expect, it } from "vitest";
import type { Attempt, ClassicKEntry, KState } from "../src/classic-k.js";
import { classicKChecks, classicKReader, type KReader } from "../src/classic-k-verify.js";
import type { Lane } from "../src/lane.js";

const STATE: KState = {
  sequence: "1",
  evmNonce: 1,
  balanceUqor: "1200000",
  pqcRegisteredSha256: "aa11",
  certificates: "1000",
  retirementsCount: "28",
  receiptsBook: "74",
  windowLive: false,
};

const attempt = (action: Attempt["action"], lane: Attempt["lane"], hash: string | null, accepted = false): Attempt => ({
  action,
  lane,
  message: "m",
  signed_with: "secp256k1 only",
  accepted,
  stage: accepted ? "block" : "check",
  code: accepted ? 0 : 20,
  codespace: "pqc",
  log: "refused",
  hash,
  height: accepted ? 10 : null,
});

function entry(over: Partial<ClassicKEntry> = {}): ClassicKEntry {
  return {
    id: "K",
    title: "t",
    account: "qor1holder",
    evm: "0x00000000000000000000000000000000000000Bb",
    role: "holder",
    ranAt: "2026-11-28T00:00:00Z",
    setup: [],
    before: { ...STATE },
    after: { ...STATE },
    attempts: [
      attempt("bank-send", "native", "N1"),
      attempt("evm-retire", "evm", "0xe1"),
      attempt("evm-transfer", "evm", "0xe2"),
      attempt("evm-window-open", "native", "N2"),
      attempt("pq-key-replace", "native", "N3"),
    ],
    ...over,
  };
}

function reader(over: Partial<KReader> = {}, inBlock: string[] = []): KReader {
  return {
    sequence: async () => "1",
    evmNonce: async () => 1,
    balanceUqor: async () => "1200000",
    pqcRegisteredSha256: async () => "aa11",
    certificates: async () => "1000",
    windowLive: async () => false,
    nativeTxInBlock: async (h) => inBlock.includes(h),
    evmTxInBlock: async (h) => inBlock.includes(h),
    ...over,
  };
}

const failed = (cs: { outcome: string; name: string }[]) => cs.filter((c) => c.outcome === "fail").map((c) => c.name);

describe("classicKChecks", () => {
  it("passes the recorded case K: five refusals in no block, the holder unchanged", async () => {
    const checks = await classicKChecks(reader(), [entry()]);
    expect(checks).toHaveLength(12);
    expect(failed(checks)).toEqual([]);
    expect(checks[0]!.name).toBe("case K bank-send (secp256k1 only) is in no block");
    expect(checks.map((c) => c.name)).toContain("case K holder still has the ML-DSA-87 key it registered");
  });

  it("leaves other cases alone", async () => {
    expect(await classicKChecks(reader(), [{ id: "J", steps: [] }, { id: "I", attempts: [] }])).toEqual([]);
  });

  it("fails when a refused attempt turns up in a block", async () => {
    const checks = await classicKChecks(reader({}, ["0xe1", "N3"]), [entry()]);
    expect(failed(checks)).toEqual(["case K evm-retire (secp256k1 only) is in no block", "case K pq-key-replace (secp256k1 only) is in no block"]);
  });

  it("fails when the key, the sequence or the nonce moved, or uqor or certificates went down", async () => {
    const checks = await classicKChecks(
      reader({
        pqcRegisteredSha256: async () => "bb22",
        sequence: async () => "2",
        evmNonce: async () => 2,
        balanceUqor: async () => "1199999",
        certificates: async () => "500",
        windowLive: async () => true,
      }),
      [entry()],
    );
    expect(failed(checks)).toEqual([
      "case K holder still has the ML-DSA-87 key it registered",
      "case K holder sequence still 1",
      "case K holder EVM nonce still 1",
      "case K holder uqor not below 1200000",
      "case K holder certificates not below 1000 Wh",
      "case K holder has no live EVM window",
    ]);
  });

  it("passes when someone sent the holder more uqor or certificates", async () => {
    const checks = await classicKChecks(reader({ balanceUqor: async () => "9000000", certificates: async () => "1500" }), [entry()]);
    expect(failed(checks)).toEqual([]);
  });

  it("fails a record whose before and after differ although every attempt was refused", async () => {
    const checks = await classicKChecks(reader(), [entry({ after: { ...STATE, certificates: "500" } })]);
    expect(failed(checks)).toContain("case K record: before and after are equal, as five refusals require");
  });

  it("checks an accepted attempt is in a block, and skips the equal-record check", async () => {
    const e = entry();
    e.attempts[0] = attempt("bank-send", "native", "N1", true);
    const checks = await classicKChecks(reader({}, ["N1"]), [e]);
    expect(failed(checks)).toEqual([]);
    expect(checks.map((c) => c.name)).toContain("case K bank-send (secp256k1 only) is in a block");
    expect(checks.map((c) => c.name)).not.toContain("case K record: before and after are equal, as five refusals require");
  });

  it("marks a read the node cannot answer unavailable, not passed", async () => {
    const checks = await classicKChecks(
      reader({
        nativeTxInBlock: async () => {
          throw new Error("HTTP 500");
        },
      }),
      [entry()],
    );
    expect(checks.filter((c) => c.outcome === "unavailable")).toHaveLength(3);
  });
});

describe("classicKReader", () => {
  const lane = {} as Lane;
  const fakeFetch = (status: number) => (async () => new Response("{}", { status })) as unknown as typeof fetch;
  const make = (status: number) => classicKReader({ lane, rest: "https://rest/", pub: {} as never, mentari: "0x00000000000000000000000000000000000000Aa", fetch: fakeFetch(status) });

  it("reads a Native transaction as in a block on 200, in no block on 404, and throws otherwise", async () => {
    expect(await make(200).nativeTxInBlock("H")).toBe(true);
    expect(await make(404).nativeTxInBlock("H")).toBe(false);
    await expect(make(500).nativeTxInBlock("H")).rejects.toThrow("HTTP 500");
  });
});
