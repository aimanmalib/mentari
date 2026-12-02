import { describe, expect, it } from "vitest";
import { windowChecks, windowReader, type WindowReader } from "../src/windows-verify.js";

const ACCOUNTS = [
  { key: "demoSender", address: "qor1sender" },
  { key: "meterA", address: "qor1meter" },
];

describe("pnpm verify: no EVM window is open (decision 0050)", () => {
  it("passes an ended window and an account that never had one", async () => {
    const read: WindowReader = async (a) => (a === "qor1sender" ? { found: true, live: false, expiry: 10655194 } : { found: false, live: false, expiry: 0 });
    const checks = await windowChecks(read, ACCOUNTS);
    expect(checks.map((c) => [c.outcome, c.detail])).toEqual([
      ["pass", "last window ended at block 10655194"],
      ["pass", "never opened"],
    ]);
    expect(checks.every((c) => c.group === "windows")).toBe(true);
  });

  it("fails a live window and an account the node cannot answer for", async () => {
    const read: WindowReader = async (a) => {
      if (a === "qor1meter") throw new Error("HTTP 503");
      return { found: true, live: true, expiry: 99 };
    };
    const checks = await windowChecks(read, ACCOUNTS);
    expect(checks.map((c) => [c.outcome, c.detail])).toEqual([
      ["fail", "open until block 99"],
      ["fail", "could not be read (HTTP 503)"],
    ]);
  });

  it("reads the chain's evm_window route and refuses an answer without found/live", async () => {
    const urls: string[] = [];
    const f = (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify(url.endsWith("bad") ? { live: false } : { found: false, live: false, expiry_height: "0" }));
    }) as unknown as typeof fetch;
    const read = windowReader("https://rest.example/", f);
    await expect(read("qor1ok")).resolves.toEqual({ found: false, live: false, expiry: 0 });
    await expect(read("qor1bad")).rejects.toThrow(/found\/live/);
    expect(urls[0]).toBe("https://rest.example/qorechain/pqc/v1/evm_window/qor1ok");
  });
});
