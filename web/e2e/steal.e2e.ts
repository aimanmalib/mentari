import { expect, test, type Page } from "@playwright/test";
import app from "../../config/app.json" with { type: "json" };
import evidence from "../../evidence/testnet.json" with { type: "json" };
import en from "../locales/en.json" with { type: "json" };

/**
 * "Steal it with the classical key" (decision 0044) in a real browser (Chromium 1440 and WebKit iPhone 13): the home
 * page link lands on the section, one press posts once and shows each refusal in the chain's words, and a refusal
 * of the press falls back to recorded case K. The server's answer is the recorded case K run, as a live press returns it.
 */
const caseK = (evidence as { cases: { id: string }[] }).cases.find((c) => c.id === "K") as Record<string, unknown>;

async function quiet(page: Page): Promise<void> {
  await page.route(`${app.network.evmRpc.replace(/\/$/, "")}/**`, (r) => r.fulfill({ status: 503, body: "" }));
  await page.route(app.network.evmRpc, (r) => r.fulfill({ status: 503, body: "" }));
  await page.route("**/lcd/**", (r) => r.fulfill({ status: 503, body: "" }));
  await page.route("**/api/demo/status", (r) => r.fulfill({ status: 503, json: {} }));
}

test("the home page link opens the drill, one press shows five refusals and an unchanged account", async ({ page }) => {
  await quiet(page);
  const posts: { method: string; type: string | null }[] = [];
  await page.route("**/api/demo/steal", async (r) => {
    posts.push({ method: r.request().method(), type: r.request().headers()["content-type"] ?? null });
    const { id: _id, title: _t, ranAt: _r, setup: _s, ...run } = caseK;
    await r.fulfill({ status: 200, json: { ok: true, action: "steal", ...run, accepted: [], unchanged: true, evidenceCase: "K" } });
  });
  await page.goto("/");
  await page.getByRole("link", { name: en.steal.homeLink }).click();
  await expect(page).toHaveURL(/\/try#steal$/);
  const section = page.locator("#steal");
  await expect(section.getByRole("heading", { name: en.steal.title })).toBeInViewport();

  await section.getByRole("button", { name: new RegExp(en.steal.button) }).click();
  await expect(section.getByText(en.steal.verdictSafe)).toBeVisible();
  expect(posts).toEqual([{ method: "POST", type: "application/json" }]);
  await expect(section.locator(".steal-attempt.steal-refused")).toHaveCount(5);
  await expect(section.locator(".steal-attempt.steal-accepted")).toHaveCount(0);
  await expect(section.getByText("hybrid PQC signature required").first()).toBeVisible();
  await expect(section.locator("tr.steal-moved")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  // The before/after table fits the screen without scrolling sideways, on a phone too.
  expect(await section.locator(".steal-table-wrap").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("when the drill cannot run live, the page says why and shows recorded case K", async ({ page }) => {
  await quiet(page);
  await page.route("**/api/demo/steal", (r) => r.fulfill({ status: 429, headers: { "retry-after": "600" }, json: { ok: false, reason: "ip-limit", retryAfterSeconds: 600, fallback: { evidenceCase: "K" } } }));
  await page.goto("/try#steal");
  const section = page.locator("#steal");
  await section.getByRole("button", { name: new RegExp(en.steal.button) }).click();
  await expect(section.getByText(en.tryit.reason["ip-limit"])).toBeVisible();
  await expect(section.getByText(/case K/)).toBeVisible();
  await expect(section.locator(".steal-attempt.steal-refused")).toHaveCount(5);
  await expect(section.getByText(en.steal.verdictSafe)).toBeVisible();
});
