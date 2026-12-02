import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import testnet from "../../evidence/testnet.json";
import limits from "../../config/limits.json";
import { DemoResult } from "../src/components/DemoResult.js";
import { siteConfig } from "../src/config.js";
import { knownFallback, runDemo, type DemoFetch, type DemoOutcome } from "../src/data/demo.js";
import { parseEvidence } from "../src/data/evidence.js";
import { I18nProvider } from "../src/i18n/I18n.js";

const render = (el: ReactElement, locale = "en") => renderToStaticMarkup(<I18nProvider locale={locale}>{el}</I18nProvider>);
const PRODUCER = "qor1ff9rna233t4tmjuq4fxcwggngme76l2prglrg3";
const TX = "E".repeat(64);
const answer = (status: "success" | "reverted", after: string, extra: Record<string, unknown> = {}) => ({
  ok: true,
  cosmosTx: TX,
  txStatus: status,
  receipts: { before: 40, after: status === "success" ? 41 : 40 },
  retirements: { before: 30, after: status === "success" ? 31 : 30 },
  payment: { to: PRODUCER, uqor: "10000", before: "2000000", after },
  asExpected: true,
  ...extra,
});
const fetchOf = (body: unknown, seen: string[] = []): DemoFetch => async (url) => {
  seen.push(url);
  return { status: 200, json: async () => body };
};

describe("Pay and retire (decision 0051)", () => {
  it("pays the producer from config/limits.json demo.pay", () => {
    expect(limits.demo.pay.to).toBe(PRODUCER);
    expect(siteConfig.payUqor).toBe(limits.demo.pay.uqor);
  });

  it("posts to /pay and /pay/fail and reads the payee's balance around the transaction", async () => {
    const seen: string[] = [];
    const paid = await runDemo(fetchOf(answer("success", "2010000"), seen), "/api/demo", "pay");
    expect(paid).toMatchObject({ kind: "sent", action: "pay", expect: "success", tx: { lane: "native", hash: TX }, payment: { before: "2000000", after: "2010000" }, evidenceCase: "J" });
    const twin = await runDemo(fetchOf(answer("reverted", "2000000"), seen), "/api/demo", "pay-fail");
    expect(twin).toMatchObject({ kind: "sent", action: "pay-fail", expect: "revert", txStatus: "reverted", evidenceCase: "J2" });
    expect(seen).toEqual(["/api/demo/pay", "/api/demo/pay/fail"]);
  });

  it("treats a pay answer without a readable payment as unavailable", async () => {
    const out = await runDemo(fetchOf(answer("success", "x")), "/api/demo", "pay");
    expect(out).toMatchObject({ kind: "fallback", reason: "unavailable", evidenceCase: "J" });
  });

  it("shows the producer paid with both ledgers up, and the twin with the payment undone, in English and Malay", async () => {
    const paid = (await runDemo(fetchOf(answer("success", "2010000")), "/api/demo", "pay")) as DemoOutcome;
    const html = render(<DemoResult outcome={paid} recorded={null} recheck={null} />);
    expect(html).toContain("Producer&#x27;s QOR (payment 0.01)");
    expect(html).toMatch(/2\.00<\/span>.*2\.01<\/strong>/);
    expect(html).toContain("+0.01 QOR");
    expect(html).toContain("All three are in the same block");
    const twin = (await runDemo(fetchOf(answer("reverted", "2000000")), "/api/demo", "pay-fail")) as DemoOutcome;
    const t = render(<DemoResult outcome={twin} recorded={null} recheck={null} />);
    expect(t).toContain("Unchanged: the payment was undone");
    expect(t).toContain("InsufficientBalance");
    expect(render(<DemoResult outcome={twin} recorded={null} recheck={null} />, "ms")).toContain("Tidak berubah: bayaran dibatalkan");
  });

  it("falls back to recorded cases J and J2, which carry their Native hash and both ledgers", () => {
    const cases = parseEvidence(testnet.cases);
    const j = cases.find((c) => c.id === "J")!;
    const j2 = cases.find((c) => c.id === "J2")!;
    expect(j).toMatchObject({ expect: "success", cosmos_tx: "C1503B00FEB65516D85DBC8832F32A3FD99625F807D4CEBB9A2B1BF0FB4B2527", receipts: { before: 32, after: 33 } });
    expect(j2).toMatchObject({ expect: "revert", cosmos_tx: "3E2F2D8D3E0386F2162D0AE1EC49FBABDEFEDEE29202D480D70FC5557BF7E3AD", receipts: { before: 33, after: 33 } });
    expect(knownFallback({ enabled: false, ready: false, busy: false, remainingToday: 0, remainingForYou: 0 }, "pay")).toMatchObject({ evidenceCase: "J" });
  });
});
