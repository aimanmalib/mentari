import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The READMEs send jurors to exact contract lines for the two Solidity PQC features the project page cannot verify
// automatically. A contract edit that shifts those lines would leave a link on the wrong code, so each link is checked:
// the file exists, the lines exist, and the first linked line declares or calls the name in the link text.
const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

/** `[`Name`](contracts/src/File.sol#L1-L2)` links: the name, the file, and the first and last line. */
export function lineLinks(text: string): { name: string; file: string; from: number; to: number }[] {
  return [...text.matchAll(/\[`([\w.]+)`\]\((contracts\/src\/[\w/]+\.sol)#L(\d+)(?:-L(\d+))?\)/g)].map((m) => ({
    name: (m[1] ?? "").split(".").pop() ?? "",
    file: m[2] ?? "",
    from: Number(m[3]),
    to: Number(m[4] ?? m[3]),
  }));
}

describe.each(["README.md", "README.ms.md"])("%s contract line links", (file) => {
  const links = lineLinks(read(file));

  it("cover both PQC precompile calls", () => {
    const names = links.map((l) => l.name);
    expect(names).toEqual(expect.arrayContaining(["requireSignature", "_status", "_requireQuantumReady"]));
  });

  it("land on the named function in the current source", () => {
    for (const { name, file: src, from, to } of links) {
      const lines = read(src).split("\n");
      expect(to, `${file}: ${src}#L${from}-L${to}`).toBeLessThanOrEqual(lines.length);
      expect(from).toBeLessThanOrEqual(to);
      expect(lines[from - 1], `${file}: ${src}#L${from} should name ${name}`).toMatch(new RegExp(`\\b${name}\\b`));
    }
  });
});

describe("the hand-check note", () => {
  it("names the deployed contract address from config/app.json", () => {
    const { contracts } = JSON.parse(read("config/app.json")) as { contracts: { mentari: string } };
    expect(read("README.md")).toContain(`\`eth_getCode\` for \`${contracts.mentari}\``);
  });

  it("links each precompile line range to the call that uses it", () => {
    const pqc = read("contracts/src/lib/Pqc.sol").split("\n");
    const range = (a: number, b: number) => pqc.slice(a - 1, b).join("\n");
    expect(range(61, 68)).toContain("VERIFY.staticcall");
    expect(range(70, 75)).toContain("KEYS.staticcall");
  });
});
