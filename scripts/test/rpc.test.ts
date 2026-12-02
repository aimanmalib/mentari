import { qorechainTestnet } from "@qorechain/evm";
import { describe, expect, it } from "vitest";
import { evmClients, publicClient } from "../src/rpc.js";

const KEY = `0x${"11".repeat(32)}` as const;

describe("EVM lane clients", () => {
  it("use QoreChain's own testnet chain from @qorechain/evm, pointed at the configured RPC", () => {
    const c = publicClient("https://evm.example", 9800);
    expect(c.chain?.name).toBe(qorechainTestnet.name);
    expect(c.chain?.nativeCurrency).toEqual(qorechainTestnet.nativeCurrency);
    expect(c.chain?.blockExplorers).toEqual(qorechainTestnet.blockExplorers);
    expect(c.chain?.rpcUrls.default.http).toEqual(["https://evm.example"]);
    expect(evmClients("https://evm.example", 9800, KEY).wallet.chain?.id).toBe(9800);
  });

  it("give any other chain id (a local node) a minimal definition", () => {
    const c = publicClient("http://127.0.0.1:8545", 31337);
    expect(c.chain?.id).toBe(31337);
    expect(c.chain?.name).toBe("qorechain");
  });
});
