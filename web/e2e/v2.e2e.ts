import { expect, test, type Page } from "@playwright/test";
import app from "../../config/app.json" with { type: "json" };
import receipts from "../../evidence/v2-receipts.json" with { type: "json" };
import en from "../locales/en.json" with { type: "json" };

/**
 * Mentari v2 (decision 0047) in a real browser (Chromium 1440 and WebKit iPhone 13): "Retire with your post-quantum
 * signature" posts once to the receipts target and shows the text the key signed, the receipt and the state before
 * and after; Verify lists the receipts deployment's recorded proofs with the EVM contract's refusals by name.
 */
async function quiet(page: Page): Promise<void> {
  await page.route(`${app.network.evmRpc.replace(/\/$/, "")}/**`, (r) => r.fulfill({ status: 503, body: "" }));
  await page.route(app.network.evmRpc, (r) => r.fulfill({ status: 503, body: "" }));
  await page.route("**/lcd/**", (r) => r.fulfill({ status: 503, body: "" }));
  await page.route("**/api/demo/status", (r) => r.fulfill({ status: 503, json: {} }));
  await page.route("**/api/readings", (r) => r.fulfill({ status: 503, json: {} }));
}

const retire = receipts.steps.find((s) => s.name === "retire")!;
const PRESS = {
  ok: true,
  action: "v2-receipts-retire",
  target: "receipts",
  kind: "retire",
  accepted: true,
  asExpected: true,
  cosmosTx: retire.cosmos_tx,
  height: retire.height,
  code: 0,
  codespace: "",
  refusedBy: null,
  refusal: null,
  signedText: retire.signed_text,
  receiptId: 130,
  wh: 500,
  vintage: { system: 1, day: 20786, minted: 25350, retiredBefore: 0, retiredAfter: 500 },
  holder: { address: "0x859bA2e40f7e892e53cE25Ae67b79F3A8af7F2b3", before: "30000", after: "29500" },
};

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test("one press retires with an ML-DSA-87 signature and shows what the key signed", async ({ page }) => {
  await quiet(page);
  const posts: string[] = [];
  await page.route("**/api/demo/v2/receipts/retire", async (r) => {
    posts.push(`${r.request().method()} ${r.request().headers()["content-type"] ?? ""}`);
    await r.fulfill({ status: 200, json: PRESS });
  });
  await page.goto("/try#pq-retire");
  const section = page.locator("#pq-retire");
  await expect(section.getByRole("heading", { name: en.v2demo.signed.title })).toBeVisible();
  await section.getByRole("button", { name: new RegExp(en.v2demo.signed.button) }).click();
  await expect(section.getByText("Retired: 500 Wh, receipt #130 in the qday-receipts book")).toBeVisible();
  expect(posts).toEqual(["POST application/json"]);
  await expect(section.locator(".v2-signed pre")).toContainText("Mentari v2: retire certificates");
  await expect(section.locator(".v2-signed pre")).toContainText("vintage: system 1, day 20786");
  expect(await fits(page)).toBe(true);
  expect(await section.locator(".steal-table-wrap").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("a refused press says why, and Verify lists the recorded v2 proofs", async ({ page }) => {
  await quiet(page);
  await page.route("**/api/demo/v2/receipts/retire", (r) =>
    r.fulfill({ status: 429, headers: { "retry-after": "600" }, json: { ok: false, reason: "ip-limit", retryAfterSeconds: 600 } }),
  );
  await page.goto("/try#pq-retire");
  const section = page.locator("#pq-retire");
  await section.getByRole("button", { name: new RegExp(en.v2demo.signed.button) }).click();
  await expect(section.getByText(en.tryit.reason["ip-limit"])).toBeVisible();

  await page.goto("/verify");
  const rules = page.locator("#pq-signed-rules");
  await expect(rules.getByRole("heading", { name: en.verify.v2r.title })).toBeVisible();
  await expect(rules.locator(".pq-row")).toHaveCount(receipts.steps.length);
  await expect(rules.getByText("Refused by the EVM contract: VintageExhausted. Nothing moved.")).toBeVisible();
  await expect(rules.getByText("Refused by the EVM contract: BadSignature. Nothing moved.")).toBeVisible();
  // Mentari's own Native contract is named with its store proposal while it has no recorded proofs.
  await expect(rules.getByText(en.verify.v2r.registry.replace("{id}", "71"))).toBeVisible();
  await expect(rules.getByRole("link", { name: en.verify.v2r.registrySource })).toHaveAttribute("href", /\/tree\/main\/native\/contracts\/mentari-registry$/);
  await expect(rules.getByRole("link", { name: "Proposal #71 on chain (JSON)" })).toHaveAttribute("href", /\/cosmos\/gov\/v1\/proposals\/71$/);
  expect(await fits(page)).toBe(true);
});
