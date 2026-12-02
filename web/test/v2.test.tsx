import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NativeRulesView } from "../src/components/NativeRules.js";
import { parseV2, readV2Live, registryQuery } from "../src/data/v2.js";
import { I18nProvider } from "../src/i18n/I18n.js";

const render = (el: ReactElement, locale = "en") => renderToStaticMarkup(<I18nProvider locale={locale}>{el}</I18nProvider>);

/** The shape `pnpm v2 prove` writes to evidence/v2.json (values are made up). */
const RAW = {
  mentariV2: "0x055ce4c73a923b9600683610d1d8d73e11ef575e",
  registry: "qor1gvwqmvy3ceernegpdj0vv55mrdalr0fwp79n5ypd9kwvzhnfgr0q4c89ud",
  registryCodeSha256: "6959d5a36d8f1379734ef7c9d00e1e194f8507c4caf4292207b8d1209cdfbbe7",
  proposals: { store: "70", allowlist: "71" },
  vintage: { system: 1, day: 20786 },
  steps: [
    { name: "retire", expect: "accepted", question: "q", args: { holder: "0x1", system: 1, day: 20786, wh: 500 }, cosmos_tx: "AAAA1111", height: 5, code: 0, codespace: "", accepted: true, native_refusal: null, as_expected: true },
    {
      name: "over-retire",
      expect: "refused on the Native lane",
      question: "q",
      args: { holder: "0x1", system: 1, day: 20786, wh: 4501 },
      cosmos_tx: "BBBB2222",
      height: 6,
      code: 14,
      codespace: "crossvm",
      accepted: false,
      native_refusal: "vintage 1/20786 has 4500 Wh left to retire, 4501 Wh asked",
      as_expected: true,
    },
    { name: "over-spend", expect: "refused on the EVM lane", question: "q", args: { wh: 9999, system: 1, day: 20786 }, cosmos_tx: "CCCC3333", height: 7, code: 14, codespace: "crossvm", accepted: false, native_refusal: null, as_expected: true },
    { name: "bad", expect: "maybe", cosmos_tx: "DDDD" },
  ],
};

describe("parseV2", () => {
  it("keeps well-formed steps and drops the rest", () => {
    const r = parseV2(RAW)!;
    expect(r.steps.map((s) => s.name)).toEqual(["retire", "over-retire", "over-spend"]);
    expect(r.steps[1]).toMatchObject({ accepted: false, nativeRefusal: RAW.steps[1]!.native_refusal, wh: 4501, day: 20786 });
    expect(r.proposals).toEqual({ store: "70", allowlist: "71" });
  });

  it("is null without steps or addresses", () => {
    expect(parseV2(null)).toBeNull();
    expect(parseV2({ ...RAW, steps: [] })).toBeNull();
    expect(parseV2({ ...RAW, registry: "" })).toBeNull();
  });
});

describe("NativeRulesView", () => {
  const record = parseV2(RAW)!;
  const live = {
    status: "ready" as const,
    value: {
      evm: { minted: 54_321n, retired: 500n, retirements: 1n },
      native: { minted: 54_321n, retired: 500n, retirements: 1n },
      controller: "qor1qhxwf3e6jgaevqrgxcgdrkxnnwg77464xy3ffx",
      agree: true,
    },
  };

  it("shows the Native refusal in the registry's own words and both lanes agreeing", () => {
    const html = render(<NativeRulesView record={record} live={live} />);
    expect(html).toContain("Both lanes agree right now");
    expect(html).toContain("54,321 Wh minted, 500 Wh retired, 1 retirements");
    expect(html).toContain("Refused by the Native registry: “vintage 1/20786 has 4500 Wh left to retire, 4501 Wh asked”");
    expect(html).toContain("Refused by MentariV2 before the bridge call");
    expect(html).toContain("#70");
    expect(html).toContain("#71");
    expect(html).toContain("BBBB2222");
  });

  it("reads in Malay", () => {
    const html = render(<NativeRulesView record={record} live={live} />, "ms");
    expect(html).toContain("Kedua-dua lajur sepadan sekarang");
    expect(html).toContain("Ditolak oleh daftar Native");
  });

  it("says when the lanes disagree, and when they cannot be read", () => {
    const bad = { status: "ready" as const, value: { ...live.value, agree: false } };
    expect(render(<NativeRulesView record={record} live={bad} />)).toContain("The lanes disagree right now");
    expect(render(<NativeRulesView record={record} live={{ status: "error" }} />)).toContain("Could not read both lanes");
  });
});

describe("registryQuery", () => {
  it("asks the proxy with a base64 query and returns data", async () => {
    let url = "";
    const f = (async (u: string) => {
      url = u;
      return new Response(JSON.stringify({ data: { retired: 3 } }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await registryQuery<{ retired: number }>("/lcd", "qor1reg", { totals: {} }, f)).toEqual({ retired: 3 });
    expect(url).toBe(`/lcd/cosmwasm/wasm/v1/contract/qor1reg/smart/${encodeURIComponent(btoa('{"totals":{}}'))}`);
  });

  it("throws on an error answer", async () => {
    const f = (async () => new Response("{}", { status: 500 })) as unknown as typeof fetch;
    await expect(registryQuery("/lcd", "qor1reg", {}, f)).rejects.toThrow(/500/);
  });

  it("exports the live reader", () => {
    expect(typeof readV2Live).toBe("function");
  });
});

describe("V2PressResult and runV2", () => {
  const press = {
    target: "registry" as const,
    kind: "over" as const,
    accepted: false,
    asExpected: true,
    cosmosTx: "ABCDEF0123456789ABCDEF",
    height: 9,
    code: 14,
    codespace: "crossvm",
    refusedBy: "native" as const,
    refusal: "vintage 1/20786 has 100 Wh left to retire, 101 Wh asked",
    signedText: "Mentari v2: retire certificates\ncontract: 0xa38b\nwatt-hours: 101",
    receiptId: null,
    wh: 101,
    vintage: { system: 1, day: 20786, minted: 23_000, retiredBefore: 22_900, retiredAfter: 22_900 },
    holder: { address: "0xaa", before: "1000", after: "1000" },
  };

  it("shows the registry's refusal, what the key signed, and both rows unchanged", async () => {
    const { V2PressResult } = await import("../src/components/V2Demo.js");
    const html = render(<V2PressResult press={press} />);
    expect(html).toContain("Refused by the Native registry. Nothing moved.");
    expect(html).toContain("vintage 1/20786 has 100 Wh left to retire, 101 Wh asked");
    expect(html).toContain("What the ML-DSA-87 key signed");
    expect(html).toContain("Mentari v2: retire certificates");
    expect(html).toContain("22,900");
    expect(html).toContain("1,000");
    expect(render(<V2PressResult press={press} />, "ms")).toContain("Ditolak oleh daftar Native");
  });

  it("names an EVM refusal, and shows an accepted retirement with its receipt", async () => {
    const { V2PressResult } = await import("../src/components/V2Demo.js");
    const evm = { ...press, target: "receipts" as const, refusedBy: "evm" as const, refusal: "VintageExhausted" };
    const evmHtml = render(<V2PressResult press={evm} />);
    expect(evmHtml).toContain("Refused by MentariV2 on the EVM lane. Nothing moved.");
    expect(evmHtml).toContain("VintageExhausted");
    const ok = { ...press, target: "receipts" as const, kind: "retire" as const, accepted: true, refusedBy: null, refusal: null, code: 0, codespace: "", wh: 500, receiptId: 131 };
    expect(render(<V2PressResult press={ok} />)).toContain("Retired: 500 Wh, receipt #131 in the qday-receipts book");
    const reg = { ...ok, target: "registry" as const, receiptId: 4 };
    expect(render(<V2PressResult press={reg} />)).toContain("recorded by the Native registry as #4");
  });

  it("parses a live answer and turns refusals into fallbacks", async () => {
    const { runV2 } = await import("../src/data/v2.js");
    let url = "";
    const answer = (b: unknown) => async (u: string) => ((url = u), { json: async () => b });
    expect(await runV2(answer({ ok: true, ...press }), "/api/demo", "registry", "over")).toEqual({ kind: "live", press });
    expect(url).toBe("/api/demo/v2/registry/over");
    expect(await runV2(answer({ ok: false, reason: "ip-limit", retryAfterSeconds: 120 }), "/api/demo", "receipts", "retire")).toEqual({
      kind: "fallback",
      reason: "ip-limit",
      retryAfterSeconds: 120,
    });
    expect(url).toBe("/api/demo/v2/receipts/retire");
    expect(await runV2(answer({ ok: false, reason: "weird" }), "/api/demo", "registry", "retire")).toEqual({ kind: "fallback", reason: "unavailable" });
    expect(await runV2(answer({ ok: true, ...press, target: "other" }), "/api/demo", "registry", "retire")).toEqual({ kind: "fallback", reason: "unavailable" });
    const broken = async () => {
      throw new Error("offline");
    };
    expect(await runV2(broken, "/api/demo", "registry", "retire")).toEqual({ kind: "fallback", reason: "unreachable" });
  });
});
