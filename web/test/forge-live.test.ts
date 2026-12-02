import { PRECOMPILE_ADDRESSES } from "@qorechain/evm";
import { encodeAbiParameters, toFunctionSelector } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { siteConfig } from "../src/config.js";
import { liveForgeChain } from "../src/data/forge.js";

afterEach(() => vi.unstubAllGlobals());

describe("Forge on the live chain: pqcVerify through @qorechain/evm", () => {
  it("calls the adapter's pqcVerify precompile with the forger's key, signature and message", async () => {
    const sent: { to: string; data: string }[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      const req = JSON.parse(init.body) as { id: number; method: string; params: [{ to: string; data: string }] };
      sent.push(req.params[0]);
      const result = encodeAbiParameters([{ type: "bool" }], [true]);
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: req.id, result }), { headers: { "content-type": "application/json" } });
    });
    const chain = liveForgeChain("https://rpc.example", siteConfig.contract, siteConfig.pqcKeyRegistry);
    expect(await chain.pqcVerify("0x01", "0x02", "0x03")).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to.toLowerCase()).toBe(PRECOMPILE_ADDRESSES.pqcVerify.toLowerCase());
    expect(sent[0]!.data.slice(0, 10)).toBe(toFunctionSelector("pqcVerify(bytes,bytes,bytes)"));
  });

  it("the site's configured precompile addresses are the adapter's", () => {
    expect(siteConfig.pqcVerify.toLowerCase()).toBe(PRECOMPILE_ADDRESSES.pqcVerify.toLowerCase());
    expect(siteConfig.pqcKeyRegistry.toLowerCase()).toBe(PRECOMPILE_ADDRESSES.pqcKeyStatus.toLowerCase());
  });
});
