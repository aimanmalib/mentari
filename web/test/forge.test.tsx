import type { ReactElement } from "react";
import { readFileSync } from "node:fs";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ForgeResult } from "../src/components/ForgeDemo.js";
import { forgeReading, refusedAtSignature, type ForgeChain, type ForgeRun } from "../src/data/forge.js";
import { attestMessage, bytes, type ReadingTx } from "../src/data/readings.js";
import { I18nProvider } from "../src/i18n/I18n.js";

const render = (el: ReactElement, locale = "en") => renderToStaticMarkup(<I18nProvider locale={locale}>{el}</I18nProvider>);
// Real accepted readings from the testnet (the same fixture the Verify check uses).
const fixture = JSON.parse(readFileSync(new URL("./fixtures/readings.json", import.meta.url), "utf8")) as { readings: ReadingTx[]; chainId: number; contract: string };
const OPTS = { chainId: fixture.chainId ?? 9800, contract: fixture.contract ?? "0xf5cb2c6048a7ce8c5a7accc66eb8efc33942a448" };
const METER = "0xFcdaD2B7A5782e4ee9e890a4bF24bE51801bAC44";
const meterKey = ml_dsa87.keygen();
const toHex = (b: Uint8Array) => `0x${Buffer.from(b).toString("hex")}` as `0x${string}`;
const signer = { keygen: () => ml_dsa87.keygen(), sign: (m: Uint8Array, sk: Uint8Array) => ml_dsa87.sign(m, sk) };

/** A contract that behaves like Mentari.attest: the day must be open, then the signature must be the meter's. */
function fakeChain(over: Partial<ForgeChain> = {}): ForgeChain & { blocks: bigint[] } {
  const blocks: bigint[] = [];
  return {
    blocks,
    system: async (_id, block) => (blocks.push(block), { meter: METER, capacityW: 12000 }),
    maxWh: async (w) => (BigInt(w) * 80n) / 10n,
    attestMessage: async (id, day, wh) => attestMessage(OPTS.chainId, OPTS.contract, { id, day, wh }),
    attested: async () => false,
    keyOf: async () => toHex(meterKey.publicKey),
    pqcVerify: async (pub, sig, msg) => ml_dsa87.verify(bytes(sig), bytes(msg), bytes(pub)),
    callAttest: async (id, day, wh, sig) =>
      ml_dsa87.verify(bytes(sig), bytes(attestMessage(OPTS.chainId, OPTS.contract, { id, day, wh })), meterKey.publicKey)
        ? null
        : { error: "BadSignature", args: [METER] },
    ...over,
  };
}

describe("forgeReading", () => {
  it("copies the newest accepted reading, runs one block before it, and is refused at the signature", async () => {
    const chain = fakeChain();
    const run = await forgeReading(fixture.readings, chain, signer, OPTS);
    const newest = Math.max(...fixture.readings.map((r) => r.height));
    expect(run.real.height).toBe(newest);
    expect(run.block).toBe(newest - 1);
    expect(chain.blocks).toEqual([BigInt(newest - 1)]);
    expect(run.wh).toBe(96000n);
    expect(run.messageMatches).toBe(true);
    expect(run.dayOpen).toBe(true);
    expect(run.pqcValid).toBe(true);
    expect(run.refusal).toEqual({ error: "BadSignature", args: [METER] });
    expect(refusedAtSignature(run)).toBe(true);
    expect(run.forgerKeySha256).not.toBe(run.meterKeySha256);
  });

  it("reports a contract that would accept, and a refusal before the signature, as what they are", async () => {
    const yes = await forgeReading(fixture.readings, fakeChain({ callAttest: async () => null }), signer, OPTS);
    expect(yes.refusal).toBeNull();
    expect(refusedAtSignature(yes)).toBe(false);
    const early = await forgeReading(fixture.readings, fakeChain({ attested: async () => true, callAttest: async () => ({ error: "AlreadyAttested", args: [3, 20788] }) }), signer, OPTS);
    expect(early.dayOpen).toBe(false);
    expect(refusedAtSignature(early)).toBe(false);
  });

  it("refuses to run with no accepted reading", async () => {
    await expect(forgeReading([], fakeChain(), signer, OPTS)).rejects.toThrow(/no accepted reading/);
  });
});

describe("ForgeResult", () => {
  const run: ForgeRun = {
    real: { cosmosTx: "529C86D8E6878C0ABD37E233D24AD0F5DFC5307E0F752400F8B771C4C4B2A1B1", height: 11116550, id: 3, day: 20788, wh: 65107n, sig: "0x" },
    block: 11116549,
    meter: METER,
    meterKeySha256: "d6".repeat(32),
    forgerKeySha256: "67".repeat(32),
    wh: 96000n,
    messageMatches: true,
    dayOpen: true,
    pqcValid: true,
    refusal: { error: "BadSignature", args: [METER] },
  };

  it("shows the valid signature next to the contract's refusal", () => {
    const html = render(<ForgeResult run={run} />);
    expect(html).toContain("Forgery refused. A valid ML-DSA-87 signature is not enough.");
    expect(html).toContain("Valid. The signature is good for the forger&#x27;s key.");
    expect(html).toContain(`BadSignature(${METER})`);
    expect(html).toContain("11,116,549");
  });

  it("says so when the contract would have accepted", () => {
    expect(render(<ForgeResult run={{ ...run, refusal: null }} />)).toContain("The contract would have accepted this forged reading.");
  });

  it("speaks Malay", () => {
    expect(render(<ForgeResult run={run} />, "ms")).toContain("Pemalsuan ditolak.");
  });
});
