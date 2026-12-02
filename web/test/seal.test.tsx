import { readFileSync } from "node:fs";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import en from "../locales/en.json";
import ms from "../locales/ms.json";
import { SealedSitesView } from "../src/components/SealedSites.js";
import { checkSeal, isRegistrarSeed, openWithSeed, seal, sealRecord, type Fetcher } from "../src/data/seal.js";
import { I18nProvider } from "../src/i18n/I18n.js";
import chain from "./fixtures/seal-chain.json";

const render = (el: ReactElement, locale = "en") => renderToStaticMarkup(<I18nProvider locale={locale}>{el}</I18nProvider>);
const rec = sealRecord!;

/** The recorded REST answers, with optional edits, behind the site's /lcd prefix. */
function fetcher(edit: { kem?: unknown; anchor?: unknown; anchorStatus?: number } = {}): Fetcher {
  return async (url) => {
    const isKem = url.startsWith(`/lcd/qorechain/pqc/v1/kem/${rec.registrar.cosmos}`);
    const isTx = url === `/lcd/cosmos/tx/v1beta1/txs/${rec.anchor.tx}`;
    if (!isKem && !isTx) return { ok: false, status: 404, json: async () => ({}) };
    const status = isTx ? (edit.anchorStatus ?? 200) : 200;
    const body = isKem ? (edit.kem ?? chain.kem) : (edit.anchor ?? chain.anchor);
    return { ok: status === 200, status, json: async () => structuredClone(body) };
  };
}

describe("Sealed site details on Verify", () => {
  it("bundles the recorded envelopes and sits on the live Verify page", () => {
    expect(rec.envelopes.map((e) => e.label)).toEqual(["A", "B", "C", "sample"]);
    expect(readFileSync(new URL("../src/pages/Verify.tsx", import.meta.url), "utf8")).toMatch(/siteMode === "live" && \(\s*<Suspense fallback=\{null\}>\s*<SealedSites \/>/);
  });

  it("passes every check against the recorded chain answers", async () => {
    const r = await checkSeal(fetcher(), "/lcd", rec, seal.memoPrefix);
    expect(r.keyOnChain).toBe(true);
    expect(r.keyHeight).toBe(11146882);
    expect(r.envelopes.every((e) => e.sameBytes && e.toRegistrar)).toBe(true);
    expect(r.anchor).toEqual({ inBlock: true, height: 11146885, hybrid: true, byRegistrar: true, memoMatches: true });
    const html = render(<SealedSitesView rec={rec} report={r} />);
    expect(html).toContain("3 sites sealed to the registrar");
    expect(html).toContain("verify-ok");
    expect(html).not.toContain("check-bad");
    expect(html).toContain(`/tx/${rec.anchor.tx}`);
    expect(html).not.toContain("Simulated owner");
    expect(render(<SealedSitesView rec={rec} report={r} />, "ms")).toContain(ms.seal.openSample);
  });

  it("fails when the registrar's key was replaced, the memo differs, or the anchor is classical or missing", async () => {
    const otherKey = { ...chain.kem, key: { ...chain.kem.key, public_key: btoa("x".repeat(1568)) } };
    const k = await checkSeal(fetcher({ kem: otherKey }), "/lcd", rec, seal.memoPrefix);
    expect(k.keyOnChain).toBe(false);
    expect(k.envelopes.some((e) => e.toRegistrar)).toBe(false);
    expect(render(<SealedSitesView rec={rec} report={k} />)).toContain(en.seal.notOk);
    const memo = structuredClone(chain.anchor);
    memo.tx.body.memo = `${seal.memoPrefix}${"0".repeat(64)}`;
    expect((await checkSeal(fetcher({ anchor: memo }), "/lcd", rec, seal.memoPrefix)).anchor.memoMatches).toBe(false);
    const classical = structuredClone(chain.anchor);
    classical.tx.body.extension_options = [];
    expect((await checkSeal(fetcher({ anchor: classical }), "/lcd", rec, seal.memoPrefix)).anchor.hybrid).toBe(false);
    expect((await checkSeal(fetcher({ anchorStatus: 404 }), "/lcd", rec, seal.memoPrefix)).anchor.inBlock).toBe(false);
  });

  it("opens the sample envelope with the published key, and refuses that key for the real envelopes", () => {
    const sample = rec.envelopes.filter((e) => e.system === 0);
    const [opened] = openWithSeed(seal.sampleReader.seedHex, rec, sample);
    expect(opened!.fields.owner).toBe("Sample owner");
    expect(isRegistrarSeed(seal.sampleReader.seedHex, rec)).toBe(false);
    expect(() => openWithSeed(seal.sampleReader.seedHex, rec, rec.envelopes.filter((e) => e.system > 0))).toThrow("decrypt");
    expect(() => openWithSeed("not a seed", rec, sample)).toThrow("not-hex");
  });
});
