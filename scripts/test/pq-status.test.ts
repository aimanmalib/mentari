import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatPqStatus, nativePresses, parsePqStatus, readPqStatus, type LivePress } from "../src/pq-status.js";

const live = JSON.parse(readFileSync(new URL("../../evidence/live.json", import.meta.url), "utf8")) as { runs: LivePress[] };

// The shape `qore pq status <hash> --json` (@qorechain/qore-cli 0.1.1) printed for press 13 on 2 December 2026.
const hybrid = (over: Record<string, unknown> = {}) => ({
  network: "testnet",
  kind: "transaction",
  transaction_status: {
    hash: "3449E5913A0FE37E00FC47A3133ED45769D907BBE5AC2C118A9EBA15DD727B07",
    tier: "pqc",
    pqc_layer_count: 1,
    signer: "qor1skd69eq006yju57wykhx0dul82900u4nr4d3f4",
    verification: { checked: true, verified: true, sign_bytes_version: "v2", reason: null },
    ...over,
  },
});

describe("pq-status", () => {
  it("takes the Native presses from the live record and leaves out the early EVM ones", () => {
    const p = nativePresses(live.runs);
    expect(p.map((x) => x.n)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(p.every((x) => /^[0-9A-F]{64}$/.test(x.hash))).toBe(true);
    expect(p.filter((x) => x.action !== "retire").map((x) => x.txStatus)).toEqual(["reverted", "reverted", "reverted"]);
  });

  it("passes a hybrid, verified signature with one PQC layer", () => {
    expect(parsePqStatus(hybrid())).toEqual({
      tier: "pqc",
      layers: 1,
      verified: true,
      signer: "qor1skd69eq006yju57wykhx0dul82900u4nr4d3f4",
      reason: null,
    });
  });

  it("fails a classical tier, a failed check or a missing answer, and keeps a CLI error on its row", async () => {
    const presses = nativePresses(live.runs).slice(0, 4);
    const answers = [
      hybrid(),
      hybrid({ tier: "classical", pqc_layer_count: 0 }),
      hybrid({ verification: { checked: true, verified: false, reason: "bad signature" } }),
      null,
    ];
    const rows = await readPqStatus(presses, async (h) => {
      const i = presses.findIndex((p) => p.hash === h);
      if (i === 3) throw new Error("NOT_FOUND: no such transaction\nstack");
      return answers[i];
    });
    const { lines, ok } = formatPqStatus(rows);
    expect(ok).toBe(false);
    expect(lines[0]).toMatch(/^ok {3}press 4 retire C9E915DF… \(success\): tier pqc, 1 PQC layer, signature verified$/);
    expect(lines[1]).toMatch(/^FAIL press 5 .*tier classical, 0 PQC layer/);
    expect(lines[2]).toMatch(/^FAIL press 6 .*not verified \(bad signature\)$/);
    expect(lines[3]).toBe("FAIL press 7 retire 9D05A4A3… (success): qore pq status failed: NOT_FOUND: no such transaction");
    expect(lines.at(-1)).toBe(
      "qore pq status: 1 of 4 recorded Native presses hybrid-signed (secp256k1 + ML-DSA-87) and verified",
    );
  });

  it("is ok only when every press passes, and never on an empty record", async () => {
    const presses = nativePresses(live.runs);
    const all = await readPqStatus(presses, async () => hybrid());
    expect(formatPqStatus(all).ok).toBe(true);
    expect(formatPqStatus([]).ok).toBe(false);
  });
});
