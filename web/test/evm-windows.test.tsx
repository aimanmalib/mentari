import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import app from "../../config/app.json";
import accounts from "../../evidence/accounts.json";
import en from "../locales/en.json";
import ms from "../locales/ms.json";
import { EvmWindowsView } from "../src/components/EvmWindows.js";
import { siteConfig } from "../src/config.js";
import { parseWindow, readWindows, type Fetch } from "../src/data/evmWindows.js";
import { I18nProvider } from "../src/i18n/I18n.js";

const render = (el: ReactElement, locale = "en") => renderToStaticMarkup(<I18nProvider locale={locale}>{el}</I18nProvider>);

/** The demo sender's window as the testnet gave it on 2 Dec 2026 (14:30 UTC); the other accounts answer as one that never had a window. */
const ENDED = { found: true, live: false, opened_height: "10637914", expiry_height: "10655194", max_txs: "300" };
const NEVER = { found: false, live: false, opened_height: "0", expiry_height: "0", max_txs: "0" };
const SENDER = "qor1skd69eq006yju57wykhx0dul82900u4nr4d3f4";

function fetcher(edit: Record<string, unknown> = {}): { fetchFn: Fetch; urls: string[] } {
  const urls: string[] = [];
  const fetchFn: Fetch = async (url) => {
    urls.push(url);
    const addr = url.split("/").pop()!;
    const body = edit[addr] ?? (addr === SENDER ? ENDED : NEVER);
    return { ok: true, status: 200, json: async () => structuredClone(body) };
  };
  return { fetchFn, urls };
}

describe("No EVM window is open (decision 0050)", () => {
  it("lists every Mentari account: the eight in evidence/accounts.json and the case K holder", () => {
    const listed = siteConfig.evmWindows.map((a) => a.address);
    expect(listed).toHaveLength(9);
    for (const a of accounts.accounts) expect(listed).toContain(a.cosmos);
    expect(listed).toContain("qor196zjpnyv5t8d4rf2t0ngg7ydqckp380fa9vrs3");
    expect(new Set(listed).size).toBe(9);
    expect(app.evmWindows.accounts.every((a) => /^qor1[02-9ac-hj-np-z]{38}$/.test(a.address))).toBe(true);
  });

  it("reads each window through the site's read-only proxy prefix", async () => {
    const { fetchFn, urls } = fetcher();
    const windows = await readWindows(fetchFn, "/lcd", siteConfig.evmWindows);
    expect(urls).toEqual(siteConfig.evmWindows.map((a) => `/lcd/qorechain/pqc/v1/evm_window/${a.address}`));
    expect(windows.filter((w) => w.live)).toHaveLength(0);
    expect(windows.find((w) => w.address === SENDER)).toMatchObject({ found: true, live: false, expiry: 10655194 });
  });

  it("says all closed, in English and Malay, and names how each one is closed", async () => {
    const windows = await readWindows(fetcher().fetchFn, "/lcd", siteConfig.evmWindows);
    const html = render(<EvmWindowsView windows={windows} />);
    expect(html).toContain("9 of 9 Mentari accounts have no open EVM window");
    expect(html).toContain("Closed: the last window ended at block 10,655,194");
    expect(html.match(/Closed: no window was ever opened/g)).toHaveLength(8);
    expect(html).toContain("verify-ok");
    const bm = render(<EvmWindowsView windows={windows} />, "ms");
    expect(bm).toContain("9 daripada 9 akaun Mentari tiada EVM window terbuka");
    for (const k of Object.keys(en.verify.windows.role)) expect(ms.verify.windows.role).toHaveProperty(k);
  });

  it("shows an open window in the warning colour instead of hiding it", async () => {
    const live = { ...ENDED, live: true, expiry_height: "99999999" };
    const windows = await readWindows(fetcher({ [SENDER]: live }).fetchFn, "/lcd", siteConfig.evmWindows);
    const html = render(<EvmWindowsView windows={windows} />);
    expect(html).toContain("8 of 9 Mentari accounts have no open EVM window");
    expect(html).toContain("Open until block 99,999,999");
    expect(html).toContain("verify-bad");
  });

  it("refuses an answer without found/live, or a failed read, instead of calling it closed", async () => {
    const a = siteConfig.evmWindows[0]!;
    expect(() => parseWindow(a, { live: false })).toThrow(/found\/live/);
    expect(() => parseWindow(a, { found: true, live: false, expiry_height: "-1" })).toThrow(/expiry_height/);
    const down: Fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
    await expect(readWindows(down, "/lcd", [a])).rejects.toThrow(/HTTP 503/);
  });
});
