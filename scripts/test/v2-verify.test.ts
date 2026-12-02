import { describe, expect, it } from "vitest";
import { pickVintage, registryRefusal } from "../src/v2.js";
import { v2Checks, type V2Evidence, type V2Reader } from "../src/v2-verify.js";

const MENTARI_V2 = "0x055ce4c73a923b9600683610d1d8d73e11ef575e";
const REGISTRY = "qor1gvwqmvy3ceernegpdj0vv55mrdalr0fwp79n5ypd9kwvzhnfgr0q4c89ud";
const SHA = "6959d5a36d8f1379734ef7c9d00e1e194f8507c4caf4292207b8d1209cdfbbe7";
const HOLDER = "0x859bA2e40f7e892e53cE25Ae67b79F3A8af7F2b3";
const REFUSAL = "vintage 1/20786 has 4500 Wh left to retire, 4501 Wh asked";

const evidence: V2Evidence = {
  mentariV2: MENTARI_V2,
  registry: REGISTRY,
  registryCodeSha256: SHA,
  steps: [
    { name: "retire", cosmos_tx: "AA", code: 0, accepted: true, native_refusal: null },
    { name: "over-retire", cosmos_tx: "BB", code: 14, accepted: false, native_refusal: REFUSAL },
  ],
};

function reader(over: Partial<V2Reader> = {}, controller = "qor1qhxwf3e6jgaevqrgxcgdrkxnnwg77464xy3ffx"): V2Reader {
  return {
    contract: async () => ({ code_id: "872", admin: "", creator: "qor1nhh5zsnhyag9f06ct6hpe34yk2m8xputtw4t63" }),
    codeHash: async () => SHA.toUpperCase(),
    allowlist: async () => [`cosmwasm:${REGISTRY}`],
    registry: (async (q: Record<string, unknown>) => {
      if ("config" in q) return { controller };
      if ("totals" in q) return { minted: 9000, retired: 500, retirements: 1, vintages: 2 };
      return { id: 1, system: 1, day: 20786, wh: 500, holder: HOLDER.toLowerCase() };
    }) as V2Reader["registry"],
    evmTotals: async () => ({ minted: 9000n, retired: 500n, count: 1n }),
    evmRetirement: async () => ({ holder: HOLDER, system: 1, day: 20786, wh: 500n, receiptId: 1n }),
    tx: async (h) => (h === "AA" ? { code: 0, log: "" } : { code: 14, log: `failed to execute message; ${REFUSAL}` }),
    ...over,
  };
}

describe("v2Checks", () => {
  it("passes when the registry is the published build, bound, listed, and both lanes agree", async () => {
    const { evmToQor } = await import("@qorechain/sdk");
    const checks = await v2Checks(reader({}, evmToQor(MENTARI_V2)), evidence);
    expect(checks.filter((c) => c.outcome !== "pass")).toEqual([]);
    expect(checks.map((c) => c.name)).toContain("retirement 1 is the same on both lanes");
    expect(checks.find((c) => c.name.startsWith('proof "over-retire"'))?.detail).toBe(REFUSAL);
    // The Native log of a failed MsgCrossVMCall names no reason; a refusal read from a simulation is checked by its code.
    const sim: V2Evidence = { ...evidence, steps: [{ ...evidence.steps[1]!, refusal_source: "simulation" }] };
    const generic = { tx: async () => ({ code: 14, log: "execution reverted: EVM contract execution failed" }) };
    const simChecks = await v2Checks(reader(generic, evmToQor(MENTARI_V2)), sim);
    expect(simChecks.filter((c) => c.outcome !== "pass")).toEqual([]);
    expect(simChecks.find((c) => c.name.startsWith('proof "over-retire"'))?.detail).toBe(`${REFUSAL} (read from a simulation of the same call)`);
    const logOnly = await v2Checks(reader(generic, evmToQor(MENTARI_V2)), { ...evidence, steps: [evidence.steps[1]!] });
    expect(logOnly.filter((c) => c.outcome === "fail").map((c) => c.name)).toEqual(['proof "over-retire" ended as recorded']);
  });

  it("fails on an admin, another build, another controller, a missing listing or lanes that differ", async () => {
    const { evmToQor } = await import("@qorechain/sdk");
    const good = evmToQor(MENTARI_V2);
    const failing = async (r: V2Reader) => (await v2Checks(r, evidence)).filter((c) => c.outcome === "fail").map((c) => c.name);
    expect(await failing(reader({ contract: async () => ({ code_id: "872", admin: "qor1x", creator: "c" }) }, good))).toContain("registry has no admin");
    expect(await failing(reader({ codeHash: async () => "00" }, good))).toContain("registry code is the published build");
    expect(await failing(reader({}, "qor1other"))).toContain("registry controller is MentariV2");
    expect(await failing(reader({ allowlist: async () => [] }, good))).toContain("bridge allowlist lists the registry");
    expect(await failing(reader({ evmTotals: async () => ({ minted: 9000n, retired: 400n, count: 1n }) }, good))).toContain(
      "retired watt-hours agree across lanes",
    );
    expect(await failing(reader({ tx: async () => ({ code: 0, log: "" }) }, good))).toContain('proof "over-retire" ended as recorded');
    const sim: V2Evidence = { ...evidence, steps: [{ ...evidence.steps[1]!, refusal_source: "simulation" }] };
    expect((await v2Checks(reader({ tx: async () => ({ code: 0, log: "" }) }, good), sim)).filter((c) => c.outcome === "fail").map((c) => c.name)).toContain(
      'proof "over-retire" ended as recorded',
    );
  });

  it("stops at a missing registry", async () => {
    const checks = await v2Checks(reader({ contract: async () => null }), evidence);
    expect(checks).toHaveLength(1);
    expect(checks[0]!.outcome).toBe("fail");
  });
});

describe("v2 helpers", () => {
  it("picks the oldest vintage with room", () => {
    const v = (day: number, remaining: number) => ({ system: 1, day, minted: remaining, retired: 0, remaining });
    expect(pickVintage([v(3, 900), v(1, 100), v(2, 2000)], 500)?.day).toBe(2);
    expect(pickVintage([v(1, 10)], 500)).toBeNull();
  });

  it("finds the registry's refusal in a chain log", () => {
    expect(registryRefusal(`execute wasm contract failed: ${REFUSAL}: crossvm error`)).toBe(REFUSAL);
    expect(registryRefusal("only the controller (the MentariV2 contract) can write to the registry")).toBe(
      "only the controller (the MentariV2 contract) can write to the registry",
    );
    expect(registryRefusal("execution reverted: InsufficientBalance")).toBeNull();
    // A failed MsgCrossVMCall's log names no reason; a simulation's BridgeCallFailed, decoded by describeRevert, does.
    expect(registryRefusal(`BridgeCallFailed("cross-VM call failed: ${REFUSAL}: execute wasm contract failed: CosmWasm contract execution failed")`)).toBe(REFUSAL);
    expect(registryRefusal("BadSignature(0x0000000000000000000000000000000000000001)")).toBeNull();
  });
});

describe("receiptsChecks", () => {
  const CONTRACT = "0xa38b5261c463f581d1d721fe2fd4e73f406fe2dc";
  const GUARD = "0x1b2c6188fab4fb6f9cb7b115b4e917eeb07f1745";
  const BOOK = "qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8";
  const HOLDER = "0xA931a4936cAE0B3490DBe1e86484eE09F7567d01";
  const ev = {
    mentariV2: CONTRACT,
    nativeTarget: BOOK,
    guard: GUARD,
    steps: [
      { name: "retire", cosmos_tx: "AA", code: 0, accepted: true },
      { name: "over-retire", cosmos_tx: "BB", code: 14, accepted: false, evm_refusal: "VintageExhausted" },
    ],
  };
  async function reader(over: Partial<import("../src/v2-verify.js").ReceiptsReader> = {}) {
    const { evmToQor } = await import("@qorechain/sdk");
    return {
      guardOwner: async () => "0x0000000000000000000000000000000000000000",
      contractGuard: async () => GUARD,
      nativeTarget: async () => BOOK,
      evmTotals: async () => ({ minted: 1000n, retired: 500n, supply: 500n, count: 1n }),
      evmRetirement: async () => ({ holder: HOLDER, system: 1, day: 20786, wh: 500n, receiptId: 130n }),
      bookReceipt: async () => ({ sender: evmToQor(CONTRACT), note: `MTR2 n=1 v=1/20786 wh=500 by=${HOLDER.toLowerCase()} m=Mentari v2 proof` }),
      tx: async (h: string) => (h === "AA" ? { code: 0, log: "" } : { code: 14, log: "" }),
      ...over,
    };
  }

  it("passes for a guard with no owner, the book target, matching notes and recorded proofs", async () => {
    const { receiptsChecks } = await import("../src/v2-verify.js");
    const checks = await receiptsChecks(await reader(), ev);
    expect(checks.filter((c) => c.outcome !== "pass")).toEqual([]);
    expect(checks.map((c) => c.name)).toContain("v2 receipts: retirement 1 has receipt 130 in the book");
  });

  it("fails on a guard owner, another note, another sender or a different chain answer", async () => {
    const { receiptsChecks } = await import("../src/v2-verify.js");
    const failing = async (over: Parameters<typeof reader>[0]) =>
      (await receiptsChecks(await reader(over), ev)).filter((c) => c.outcome === "fail").map((c) => c.name);
    expect(await failing({ guardOwner: async () => "0x00000000000000000000000000000000000000aa" })).toContain("v2 receipts: holder guard has no owner");
    expect(await failing({ bookReceipt: async () => ({ sender: "qor1other", note: "MTR2 n=1" }) })).toContain("v2 receipts: retirement 1 has its receipt in the book");
    expect(await failing({ evmTotals: async () => ({ minted: 1000n, retired: 500n, supply: 400n, count: 0n }) })).toContain("v2 receipts: minted minus retired equals supply");
    expect(await failing({ tx: async () => ({ code: 0, log: "" }) })).toContain('v2 receipts: proof "over-retire" ended as recorded');
  });
});
