import { expect, test } from "@playwright/test";
import app from "../../config/app.json" with { type: "json" };
import en from "../locales/en.json" with { type: "json" };

/**
 * "No EVM window is open" on Verify (decision 0050), in Chromium 1440 and WebKit iPhone 13. The REST answers are the
 * shapes the testnet gave on 2 Dec 2026; no request leaves the test machine.
 */
const SENDER = "qor1skd69eq006yju57wykhx0dul82900u4nr4d3f4";

test("Verify lists all nine Mentari accounts with no open EVM window, on a phone too", async ({ page }) => {
  const asked: string[] = [];
  await page.route("**/lcd/**", (r) => {
    const url = r.request().url();
    const m = /\/qorechain\/pqc\/v1\/evm_window\/(qor1[0-9a-z]+)$/.exec(url);
    if (!m) return r.fulfill({ status: 503, body: "" });
    asked.push(m[1]!);
    const ended = m[1] === SENDER;
    return r.fulfill({
      status: 200,
      json: { found: ended, live: false, opened_height: ended ? "10637914" : "0", expiry_height: ended ? "10655194" : "0" },
    });
  });
  await page.goto("/verify");
  const panel = page.locator("#windows");
  await expect(panel.getByText("9 of 9 Mentari accounts have no open EVM window")).toBeVisible({ timeout: 20_000 });
  await expect(panel.getByText(en.verify.windows.role.classicK)).toBeVisible();
  await expect(panel.getByText("Closed: the last window ended at block 10,655,194")).toBeVisible();
  expect(new Set(asked)).toEqual(new Set(app.evmWindows.accounts.map((a) => a.address)));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await panel.screenshot({ path: test.info().outputPath("windows.png") });
});
