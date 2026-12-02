import { expect, test } from "@playwright/test";
import app from "../../config/app.json" with { type: "json" };
import en from "../locales/en.json" with { type: "json" };

/**
 * Pay and retire and its twin (decision 0051) in Chromium 1440 and WebKit iPhone 13. The server's answers have the
 * shape a live press returns; no request leaves the test machine.
 */
const PRODUCER = "qor1ff9rna233t4tmjuq4fxcwggngme76l2prglrg3";

test("Pay and retire shows the producer paid and both ledgers up; the twin shows nothing kept", async ({ page }) => {
  await page.route(`${app.network.evmRpc.replace(/\/$/, "")}/**`, (r) => r.fulfill({ status: 503, body: "" }));
  await page.route(app.network.evmRpc, (r) => r.fulfill({ status: 503, body: "" }));
  await page.route("**/lcd/**", (r) => r.fulfill({ status: 503, body: "" }));
  await page.route("**/api/demo/status", (r) => r.fulfill({ status: 503, json: {} }));
  const posts: string[] = [];
  await page.route("**/api/demo/pay**", async (r) => {
    const twin = r.request().url().endsWith("/pay/fail");
    posts.push(new URL(r.request().url()).pathname);
    await r.fulfill({
      status: 200,
      json: {
        ok: true,
        action: twin ? "pay-fail" : "pay",
        cosmosTx: (twin ? "F" : "E").repeat(64),
        txStatus: twin ? "reverted" : "success",
        receipts: { before: 124, after: twin ? 124 : 125 },
        retirements: { before: 39, after: twin ? 39 : 40 },
        payment: { to: PRODUCER, uqor: "10000", before: "2000000", after: twin ? "2000000" : "2010000" },
        asExpected: true,
      },
    });
  });
  await page.goto("/try#pay");
  const section = page.locator("#pay");
  await expect(section.getByRole("heading", { name: en.tryit.payTitle })).toBeVisible();

  await section.getByRole("button", { name: new RegExp(`^${en.tryit.pay.pay.label} Pays`) }).click();
  const out = page.locator(".demo-out");
  await expect(out.getByText("+0.01 QOR")).toBeVisible({ timeout: 20_000 });
  await expect(out.getByText(en.tryit.asExpected)).toBeVisible();
  await out.screenshot({ path: test.info().outputPath("pay.png") });

  await section.getByRole("button", { name: new RegExp(en.tryit.pay["pay-fail"].label) }).click();
  await expect(out.getByText(en.tryit.payeeUnchanged)).toBeVisible({ timeout: 20_000 });
  await out.screenshot({ path: test.info().outputPath("pay-fail.png") });
  expect(posts).toEqual(["/api/demo/pay", "/api/demo/pay/fail"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await section.screenshot({ path: test.info().outputPath("pay-section.png") });
});
