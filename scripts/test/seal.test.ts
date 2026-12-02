import { buildRegisterKemKeyMessage, envelopeFromText, fromHex, generateSealKeys, open, recipientOf, sealKeysFromSeed } from "@qorechain/qoreseal";
import { KEM_ALGORITHM_ML_KEM_1024, msg, qorechainRegistry } from "@qorechain/sdk";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { addressedTo, anchorMemo, manifestText, parseAnchorMemo, sampleSites, sealSite, sha256Hex, siteAad } from "../src/seal.js";

const chainId = "qorechain-diana";
const contract = "0xF5cb2c6048a7CE8c5A7ACcc66eB8efc33942a448";
const purpose = "mentari-site-details";
const prefix = "mentari-seal/v1 sha256:";

describe("seal", () => {
  it("binds the additional data to the chain, the contract (lowercased) and the site", () => {
    expect(new TextDecoder().decode(siteAad(chainId, contract, "A"))).toBe(`mentari|${chainId}|${contract.toLowerCase()}|site:A`);
  });

  it("anchors the list of envelope hashes and reads the hash back only from its own memo", () => {
    const list = [
      { label: "A", sha256: "a".repeat(64) },
      { label: "B", sha256: "b".repeat(64) },
    ];
    expect(manifestText(list)).toBe(`A:${"a".repeat(64)}\nB:${"b".repeat(64)}`);
    const memo = anchorMemo(prefix, list);
    expect(memo.length).toBeLessThanOrEqual(256);
    expect(parseAnchorMemo(prefix, memo)).toBe(sha256Hex(manifestText(list)));
    expect(parseAnchorMemo(prefix, "Try it demo")).toBeNull();
    expect(parseAnchorMemo(prefix, `${prefix}${"z".repeat(64)}`)).toBeNull();
    expect(anchorMemo(prefix, [list[1]!, list[0]!])).not.toBe(memo);
  });

  it("seals to the registrar only: the registrar opens it, another key cannot, and the hint names the registrar", () => {
    const registrar = generateSealKeys();
    const stranger = generateSealKeys();
    const site = sampleSites([{ id: 1, label: "A" }])[0]!;
    const plaintext = new TextEncoder().encode(JSON.stringify(site));
    const { record, text } = sealSite({
      chainId, contract, purpose, site, plaintext, check: registrar, file: "evidence/seal/system-A.qseal",
      recipients: [{ name: "registrar", key: { mlkemPublicKey: registrar.mlkemPublicKey } }],
    });
    const envelope = envelopeFromText(text);
    expect(record.sha256).toBe(sha256Hex(envelope));
    expect(record.bytes).toBe(envelope.length);
    expect(text).not.toContain("Simulated owner");
    expect(addressedTo(envelope, registrar.mlkemPublicKey)).toBe(true);
    expect(addressedTo(envelope, stranger.mlkemPublicKey)).toBe(false);
    const aad = siteAad(chainId, contract, "A");
    expect(JSON.parse(new TextDecoder().decode(open({ chainId, purpose, envelope, keys: registrar, aad })))).toEqual(site);
    expect(() => open({ chainId, purpose, envelope, keys: stranger, aad })).toThrow();
    // The same envelope presented as another site's does not open: the additional data names the site.
    expect(() => open({ chainId, purpose, envelope, keys: registrar, aad: siteAad(chainId, contract, "B") })).toThrow();
  });

  it("the sample envelope opens with the published sample reader key as well as the registrar's", () => {
    const cfg = JSON.parse(readFileSync(new URL("../../config/seal.json", import.meta.url), "utf8")).seal;
    const sample = sealKeysFromSeed(fromHex(cfg.sampleReader.seedHex));
    const registrar = generateSealKeys();
    const site = { system: 0, label: "sample" };
    const { text } = sealSite({
      chainId, contract, purpose, site, plaintext: new Uint8Array([1, 2, 3]), check: sample, file: "x",
      recipients: [{ name: "registrar", key: { mlkemPublicKey: registrar.mlkemPublicKey } }, { name: "sample", key: recipientOf(sample) }],
    });
    const envelope = envelopeFromText(text);
    const aad = siteAad(chainId, contract, "sample");
    expect([...open({ chainId, purpose, envelope, keys: registrar, aad })]).toEqual([1, 2, 3]);
    expect([...open({ chainId, purpose, envelope, keys: sample, aad })]).toEqual([1, 2, 3]);
  });

  it("the SDK's MsgRegisterKEMKey encodes to the same bytes as QoreSeal's own builder", () => {
    const keys = generateSealKeys();
    const sender = "qor1fhv3ue4j2shru4w6qd409j5eqe60h4auxtqnd9";
    const sdk = qorechainRegistry().encodeAsAny(msg.pqc.registerKemKey({ sender, algorithmId: KEM_ALGORITHM_ML_KEM_1024, publicKey: keys.mlkemPublicKey }));
    const qs = buildRegisterKemKeyMessage({ sender, mlkemPublicKey: keys.mlkemPublicKey });
    expect(sdk.typeUrl).toBe(qs.typeUrl);
    expect(Buffer.from(sdk.value).toString("hex")).toBe(Buffer.from(qs.value).toString("hex"));
  });

  it("invents details for each simulated system and says so", () => {
    const sites = sampleSites([{ id: 1, label: "A" }, { id: 2, label: "B" }, { id: 3, label: "C" }]);
    expect(sites.map((s) => s.system)).toEqual([1, 2, 3]);
    expect(sites.every((s) => s.note.includes("Invented"))).toBe(true);
  });
});

describe("sealChecks", async () => {
  const { sealChecks } = await import("../src/seal-verify.js");
  const registrar = generateSealKeys();
  const cosmos = "qor1fhv3ue4j2shru4w6qd409j5eqe60h4auxtqnd9";
  const site = { system: 1, label: "A" };
  const { record, text } = sealSite({
    chainId, contract, purpose, site, plaintext: new Uint8Array([7]), check: registrar, file: "evidence/seal/system-A.qseal",
    recipients: [{ name: "registrar", key: { mlkemPublicKey: registrar.mlkemPublicKey } }],
  });
  const memo = anchorMemo(prefix, [record]);
  const rec = {
    registrar: { cosmos, kemSha256: sha256Hex(registrar.mlkemPublicKey), registerTx: null },
    envelopes: [record],
    manifestSha256: memo.slice(prefix.length),
    anchor: { tx: "AB".repeat(32), height: 5, memo },
  };
  const reader = (over: Partial<{ key: Uint8Array | null; text: string; memo: string; senders: string[]; hybrid: boolean; code: number; inBlock: boolean }> = {}) => ({
    kemKey: async () => ("key" in over ? over.key! : registrar.mlkemPublicKey),
    file: () => over.text ?? text,
    tx: async () =>
      over.inBlock === false ? null : { code: over.code ?? 0, height: 5, memo: over.memo ?? memo, senders: over.senders ?? [cosmos], hybrid: over.hybrid ?? true },
  });
  const failed = async (over: Parameters<typeof reader>[0]) => (await sealChecks(reader(over), rec, prefix)).filter((c) => c.outcome === "fail").map((c) => c.name);

  it("passes the recorded set", async () => {
    expect(await failed({})).toEqual([]);
  });
  it("fails when the key on chain was replaced or withdrawn", async () => {
    expect(await failed({ key: generateSealKeys().mlkemPublicKey })).toEqual(["registrar ML-KEM-1024 key", "envelope A"]);
    expect(await failed({ key: null })).toEqual(["registrar ML-KEM-1024 key", "envelope A"]);
  });
  it("fails when an envelope file was swapped", async () => {
    const other = sealSite({ chainId, contract, purpose, site, plaintext: new Uint8Array([8]), check: registrar, file: "x", recipients: [{ name: "r", key: { mlkemPublicKey: registrar.mlkemPublicKey } }] });
    expect(await failed({ text: other.text })).toEqual(["envelope A"]);
  });
  it("fails on a wrong memo, a classical or foreign anchor, a failed one, or none", async () => {
    expect(await failed({ memo: `${prefix}${"0".repeat(64)}` })).toEqual(["anchor memo"]);
    expect(await failed({ hybrid: false })).toEqual(["anchor transaction"]);
    expect(await failed({ senders: ["qor1someoneelse"] })).toEqual(["anchor transaction"]);
    expect(await failed({ code: 5 })).toEqual(["anchor transaction"]);
    expect(await failed({ inBlock: false })).toEqual(["anchor transaction"]);
  });
});
