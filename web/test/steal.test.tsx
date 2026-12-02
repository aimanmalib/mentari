import type { ReactElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StealDemo, StealResult } from "../src/components/StealDemo.js";
import type { DemoFetch } from "../src/data/demo.js";
import { parseRun, recordedRun, runSteal, STEAL_ACTIONS, STEAL_REASONS, HOLDER_FIELDS, SHARED_FIELDS } from "../src/data/steal.js";
import { I18nProvider } from "../src/i18n/I18n.js";

const render = (el: ReactElement, locale = "en") => renderToStaticMarkup(<I18nProvider locale={locale}>{el}</I18nProvider>);
const evidence = JSON.parse(readFileSync(new URL("../../evidence/testnet.json", import.meta.url), "utf8"));
const caseK = evidence.cases.find((c: { id: string }) => c.id === "K");
const en = JSON.parse(readFileSync(new URL("../locales/en.json", import.meta.url), "utf8"));
const ms = JSON.parse(readFileSync(new URL("../locales/ms.json", import.meta.url), "utf8"));

const fetchOf =
  (status: number, body: unknown, seen: { url?: string; init?: Parameters<DemoFetch>[1] } = {}): DemoFetch =>
  async (url, init) => {
    seen.url = url;
    seen.init = init;
    return { status, json: async () => body };
  };

describe("parseRun", () => {
  it("reads recorded case K: five refused attempts, nothing of the holder's moved", () => {
    const run = recordedRun(evidence)!;
    expect(run).not.toBeNull();
    expect(run.attempts.map((a) => a.action)).toEqual([...STEAL_ACTIONS]);
    expect(run.accepted).toEqual([]);
    expect(run.unchanged).toBe(true);
    expect(run.ranAt).toBe(caseK.ranAt);
  });

  it("works out accepted and unchanged itself instead of trusting the answer", () => {
    const tampered = { ...caseK, accepted: [], unchanged: true, attempts: caseK.attempts.map((a: object, i: number) => (i === 0 ? { ...a, accepted: true } : a)) };
    tampered.after = { ...caseK.after, balanceUqor: "1199000" };
    const run = parseRun(tampered)!;
    expect(run.accepted).toEqual(["bank-send"]);
    expect(run.unchanged).toBe(false);
  });

  it("refuses a run with an attempt missing or out of order", () => {
    expect(parseRun({ ...caseK, attempts: caseK.attempts.slice(1) })).toBeNull();
    expect(parseRun({ ...caseK, attempts: [...caseK.attempts].reverse() })).toBeNull();
    expect(parseRun({ ...caseK, before: { ...caseK.before, evmNonce: "1" } })).toBeNull();
  });
});

describe("runSteal", () => {
  it("posts JSON to /steal and reads a live run", async () => {
    const seen: { url?: string; init?: Parameters<DemoFetch>[1] } = {};
    const out = await runSteal(fetchOf(200, { ok: true, action: "steal", ...caseK, ranAt: undefined }, seen), "/api/demo");
    expect(seen.url).toBe("/api/demo/steal");
    expect(seen.init).toMatchObject({ method: "POST", headers: { "content-type": "application/json" } });
    expect(out.kind).toBe("live");
  });

  it("turns refusals into reasons the page explains", async () => {
    expect(await runSteal(fetchOf(409, { ok: false, reason: "not-keyed" }), "/api/demo")).toEqual({ kind: "fallback", reason: "not-keyed" });
    expect(await runSteal(fetchOf(429, { ok: false, reason: "ip-limit", retryAfterSeconds: 90 }), "/api/demo")).toEqual({
      kind: "fallback",
      reason: "ip-limit",
      retryAfterSeconds: 90,
    });
    expect(await runSteal(fetchOf(503, { ok: false, reason: "something new" }), "/api/demo")).toEqual({ kind: "fallback", reason: "unavailable" });
    expect(await runSteal(fetchOf(200, { ok: true, attempts: [] }), "/api/demo")).toEqual({ kind: "fallback", reason: "unavailable" });
    const broken: DemoFetch = async () => {
      throw new Error("offline");
    };
    expect(await runSteal(broken, "/api/demo")).toEqual({ kind: "fallback", reason: "unreachable" });
  });

  it("knows every reason the server's drill can answer", () => {
    const api = readFileSync(new URL("../../server/src/demo/api.ts", import.meta.url), "utf8");
    const reasons = /type FallbackReason = ([^;]+);/.exec(api)![1]!.match(/"([\w-]+)"/g)!.map((r) => r.slice(1, -1));
    for (const r of reasons.filter((r) => r !== "not-quantum-ready" && r !== "window-closed" && r !== "no-certificates" && r !== "low-funds"))
      expect(STEAL_REASONS).toContain(r);
  });
});

describe("text", () => {
  it.each([
    ["en", en],
    ["ms", ms],
  ])("%s has every action, stage, field and reason", (_l, d) => {
    for (const a of STEAL_ACTIONS) expect(d.steal.action[a].label && d.steal.action[a].what).toBeTruthy();
    for (const s of ["check", "block", "rpc", "receipt", "no-answer"]) expect(d.steal.stage[s]).toBeTruthy();
    for (const f of [...HOLDER_FIELDS, ...SHARED_FIELDS]) expect(d.steal.field[f]).toBeTruthy();
    for (const r of STEAL_REASONS) expect(d.tryit.reason[r]).toBeTruthy();
  });
});

describe("StealResult", () => {
  it("shows the verdict, each refusal in the chain's words, and the account before and after", () => {
    const html = render(<StealResult run={recordedRun(evidence)!} />);
    expect(html).toContain("Nothing moved. The chain refused all five.");
    expect(html.match(/class="steal-attempt steal-refused"/g)).toHaveLength(5);
    expect(html).toContain("hybrid PQC signature required");
    expect(html).toContain("no open EVM authorisation window");
    expect(html).toContain("Refused before any block, so no fee was charged.");
    expect(html).not.toContain("steal-moved");
    // Refused transactions were never in a block, so none of them links to the explorer.
    expect(html).not.toContain(caseK.attempts[0].hash.slice(0, 20) + "\"");
  });

  it("shows an accepted attempt and the moved field in alarm colours", () => {
    const run = parseRun({ ...caseK, attempts: caseK.attempts.map((a: object, i: number) => (i === 0 ? { ...a, accepted: true, stage: "block", code: 0, height: 9 } : a)), after: { ...caseK.after, balanceUqor: "1199000" } })!;
    const html = render(<StealResult run={run} />);
    expect(html).toContain("1 of 5 accepted by the chain.");
    expect(html).toContain("steal-attempt steal-accepted");
    expect(html).toContain("steal-moved");
    expect(html).toContain("Included at block 9.");
  });

  it("speaks Malay", () => {
    const html = render(<StealResult run={recordedRun(evidence)!} />, "ms");
    expect(html).toContain("Tiada apa yang berubah. Rantaian menolak kelima-limanya.");
  });
});

describe("StealDemo", () => {
  it("shows the attacker button under its own heading, with an anchor the home page links to", () => {
    const html = render(<StealDemo recorded={null} />);
    expect(html).toContain('id="steal"');
    expect(html).toContain("Steal it with the classical key");
    expect(html).toContain("Try to steal it");
  });
});
