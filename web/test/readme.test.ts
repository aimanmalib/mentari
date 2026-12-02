import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The top of README.md and README.ms.md answers the judging rubric: a proof table of explorer links, the five official
// criteria, and counts read from evidence/. These tests keep those links and counts tied to the evidence files, so a
// README edit cannot point a judge at an EVM hash (the explorer cannot open one) or quote a number the evidence does
// not hold.
const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const json = (path: string) => JSON.parse(read(path));

// The official criteria names from the fest FAQ, quoted as they are written there.
const CRITERIA = [
  "Works as described",
  "QoreChain tech usage, verified in the repo and on chain",
  "Post-quantum correctness and security",
  "Originality",
  "Clarity, UX and documentation",
];

/** Every transaction hash the README links to on the explorer. */
export function explorerHashes(text: string): string[] {
  return [...text.matchAll(/https:\/\/explore\.qore\.network\/tx\/([^)\s"'>?]+)/g)].map((m) => m[1] ?? "");
}

/** Every Cosmos transaction hash recorded in evidence/ (cases, live presses, seal, QoreX, Mentari v2). */
function recordedCosmosHashes(): Set<string> {
  const found = new Set<string>();
  const walk = (value: unknown, key = ""): void => {
    if (typeof value === "string" && /^(cosmos_tx|cosmosTx)$/.test(key)) found.add(value);
    else if (Array.isArray(value)) value.forEach((v) => walk(v));
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, k);
  };
  walk(json("evidence/testnet.json"));
  walk(json("evidence/live.json"));
  // Mentari v2 (decision 0047): each deployment's recorded proofs, once they exist.
  for (const f of ["evidence/v2-receipts.json", "evidence/v2.json"]) if (existsSync(new URL(f, root))) walk(json(f));
  const seal = json("evidence/seal.json") as { registrar: { registerTx: string | null }; anchor: { tx: string } };
  if (seal.registrar.registerTx) found.add(seal.registrar.registerTx);
  found.add(seal.anchor.tx);
  // The real QoreX run (ADR 0042): its retire, its grant and its setup transactions.
  const qorex = json("evidence/qorex-real.json") as { tx: { hash: string }; grant_tx: { hash: string }; setup_txs: { tx: string }[] };
  for (const h of [qorex.tx.hash, qorex.grant_tx.hash, ...qorex.setup_txs.map((s) => s.tx)]) found.add(h);
  return found;
}

describe.each(["README.md", "README.ms.md"])("%s", (file) => {
  const text = read(file);
  const hashes = explorerHashes(text);

  it("opens every explorer link on Testnet, since the explorer starts on Mainnet otherwise", () => {
    const links = [...text.matchAll(/https:\/\/explore\.qore\.network\/[^)\s"'>]+/g)].map((m) => m[0]);
    expect(links.length).toBeGreaterThanOrEqual(10);
    for (const l of links) expect(l, `${file}: ${l}`).toMatch(/\?network=testnet$/);
  });

  it("links only Cosmos hashes (upper case, no 0x) that evidence/ records", () => {
    expect(hashes.length).toBeGreaterThanOrEqual(10);
    const recorded = recordedCosmosHashes();
    for (const hash of hashes) {
      expect(hash, `${file}: ${hash}`).toMatch(/^[0-9A-F]{64}$/);
      expect(recorded.has(hash), `${file}: ${hash} is not in evidence/`).toBe(true);
    }
  });

  it("points every file link in its header, the demo video among them, at a file in the repo", () => {
    const head = text.split("\n## ")[0] ?? "";
    const files = [...head.matchAll(/href="([^"#:]+)"/g)].map((m) => m[1] ?? "");
    expect(files).toContain("docs/video/mentari-demo.mp4");
    for (const f of files) expect(existsSync(new URL(f, root)), `${file}: ${f}`).toBe(true);
  });

  it("names the five official criteria", () => {
    for (const name of CRITERIA) expect(text, name).toContain(`| ${name} |`);
  });

  it("quotes the verify, press and decision counts from the evidence", () => {
    const verify = json("evidence/verify.json");
    expect(verify.failed).toBe(0);
    expect(text).toMatch(new RegExp(`\\b${verify.passed} (of|daripada) ${verify.checks}\\b`));
    const runs = json("evidence/live.json").runs.length;
    expect(text).toMatch(new RegExp(`\\b${runs} (recorded presses|tekanan direkod)`));
    const decisions = readdirSync(new URL("docs/decisions/", root)).filter((f) => /^\d{4}-.*\.md$/.test(f)).length;
    expect(text).toMatch(new RegExp(`\\b${decisions} \\[(decision records|rekod keputusan)\\]`));
  });
});

describe("the two READMEs", () => {
  it("link the same transactions", () => {
    expect(explorerHashes(read("README.ms.md")).sort()).toEqual(explorerHashes(read("README.md")).sort());
  });
});

// The "Cross-VM evidence for the manual check" block sits right after "Check it in 3 steps", so a judge who checks by
// hand finds every transaction in one table. Each hash and qor1 address in it must be one the evidence files record.
const EVIDENCE_BLOCK = [
  { file: "README.md", heading: "### Cross-VM evidence for the manual check", after: "## Check it in 3 steps", before: "## Proof on testnet", anchor: "#cross-vm-evidence-for-the-manual-check" },
  { file: "README.ms.md", heading: "### Bukti Cross-VM untuk semakan manual", after: "## Semak dalam 3 langkah", before: "## Bukti di testnet", anchor: "#bukti-cross-vm-untuk-semakan-manual" },
];

describe.each(EVIDENCE_BLOCK)("$file evidence block", ({ file, heading, after, before, anchor }) => {
  const text = read(file);
  const start = text.indexOf(`\n${heading}\n`);
  const block = text.slice(start, text.indexOf("\n## ", start + 1));
  const evidence = ["evidence/testnet.json", "evidence/accounts.json", "config/app.json"].map(read).join("\n");

  it("sits between the 3-step check and the proof table, and the header links to it", () => {
    expect(start, heading).toBeGreaterThan(text.indexOf(`\n${after}\n`));
    expect(text.indexOf(`\n${before}\n`)).toBeGreaterThan(start);
    expect(text.split("\n## ")[0]).toContain(`href="${anchor}"`);
  });

  it("quotes only hashes and qor1 addresses that evidence/ records", () => {
    const hashes = [...block.matchAll(/\b(0x[0-9a-f]{64}|[0-9A-F]{64})\b/g)].map((m) => m[1] ?? "");
    expect(hashes.length).toBeGreaterThanOrEqual(7);
    for (const h of hashes) expect(evidence.includes(`"${h}"`), `${file}: ${h} is not in evidence/`).toBe(true);
    const addresses = [...block.matchAll(/\bqor1[02-9ac-hj-np-z]{38,58}\b/g)].map((m) => m[0]);
    expect(addresses.length).toBeGreaterThanOrEqual(3);
    for (const a of addresses) expect(evidence.includes(`"${a}"`), `${file}: ${a}`).toBe(true);
  });

  it("shows the Native bank balance moving in the same transaction (cases J and J2)", () => {
    const cases = json("evidence/testnet.json").cases as { id: string; steps?: { cosmos_tx: string }[] }[];
    for (const id of ["J", "J2"]) {
      const tx = cases.find((c) => c.id === id)?.steps?.[0]?.cosmos_tx ?? "";
      expect(block, `${file}: case ${id}`).toContain(tx);
    }
  });
});
