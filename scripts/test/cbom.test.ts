import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// docs/cbom/cbom.json is the committed QoreScan output of `pnpm cbom` (scripts/cbom.sh).
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p: string) => JSON.parse(readFileSync(join(root, p), "utf8"));

type Occurrence = { location?: string; symbol?: string };
type Component = {
  name: string;
  cryptoProperties?: { assetType?: string };
  evidence?: { occurrences?: Occurrence[] };
  properties?: { name: string; value: string }[];
};
const cbom = read("docs/cbom/cbom.json") as {
  bomFormat: string;
  specVersion: string;
  components: Component[];
};
const byName = (n: string) => cbom.components.find((c) => c.name === n);
const prop = (c: Component | undefined, n: string) => c?.properties?.find((p) => p.name === n)?.value;
const accounts: string[] = [
  ...read("evidence/accounts.json").accounts.map((a: { cosmos: string }) => a.cosmos),
  read("evidence/testnet.json").cases.find((c: { id: string }) => c.id === "K").account,
];

describe("QoreScan CBOM", () => {
  it("is a CycloneDX 1.6 document", () => {
    expect(cbom.bomFormat).toBe("CycloneDX");
    expect(cbom.specVersion).toBe("1.6");
  });

  it("finds ML-DSA-87 in the contracts at the pqcVerify and pqcKeyStatus precompiles", () => {
    const where = (byName("ML-DSA-87")?.evidence?.occurrences ?? []).filter((o) => o.location === "Pqc.sol");
    expect(where.map((o) => o.symbol).sort()).toEqual(["pqcKeyStatus", "pqcVerify"]);
    expect(prop(byName("ML-DSA-87"), "qorescan:classification")).toBe("post-quantum");
  });

  it("has a registered hybrid ML-DSA-87 key for every Mentari account", () => {
    expect(accounts).toHaveLength(9);
    for (const a of accounts) {
      const key = byName(`Account PQC public key ${a}`);
      expect(key, a).toBeDefined();
      expect(prop(key, "qorescan:pqc:key-type")).toBe("hybrid");
    }
  });

  it("finds no classical signature algorithm in the contracts' own code", () => {
    for (const c of cbom.components) {
      if (prop(c, "qorescan:classification") !== "quantum-vulnerable") continue;
      const sol = (c.evidence?.occurrences ?? []).filter((o) => o.location?.endsWith(".sol"));
      expect(sol, c.name).toEqual([]);
    }
  });

  it("records the site's TLS key exchange as the hybrid X25519MLKEM768", () => {
    const tls = cbom.components.find((c) => c.name.startsWith("TLS "));
    expect(prop(tls, "qorescan:tls:key-exchange-group")).toBe("X25519MLKEM768");
  });
});
