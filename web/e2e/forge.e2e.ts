import { expect, test, type Route } from "@playwright/test";
import { decodeFunctionData, encodeErrorResult, encodeFunctionResult, encodePacked, parseAbi, type Hex } from "viem";
import app from "../../config/app.json" with { type: "json" };
import en from "../locales/en.json" with { type: "json" };
import readings from "../test/fixtures/readings.json" with { type: "json" };
import fixture from "./fixture.json" with { type: "json" };

/**
 * "Forge a meter reading" (decision 0045) in a real browser (Chromium 1440 and WebKit iPhone 13): the browser makes an
 * ML-DSA-87 key and signs with it, and the page shows the precompile's "valid" next to the contract's refusal. The
 * EVM node is a stand-in that answers like the testnet did on 2 Dec 2026; no request leaves the test machine.
 */
const abi = parseAbi([
  "struct System { address meter; address producer; uint32 capacityW; uint32 firstDay; }",
  "function system(uint32 id) view returns (System)",
  "function maxWh(uint32 capacityW) view returns (uint64)",
  "function attestMessage(uint32 id, uint32 day, uint64 wh) view returns (bytes)",
  "function attested(uint32 id, uint32 day) view returns (bool)",
  "function attest(uint32 id, uint32 day, uint64 wh, bytes sig)",
  "function pqcVerify(bytes pubkey, bytes signature, bytes message) view returns (bool valid)",
  "function pqcKeyStatus(address account) view returns (bool registered, uint8 algorithmId, bytes pubkey, bool possessionProven)",
  "error BadSignature(address signer)",
]);
const METER = "0xFcdaD2B7A5782e4ee9e890a4bF24bE51801bAC44";

interface Call {
  to: string;
  data: Hex;
}

function answer(req: { id: number; method: string; params?: unknown[] }, seen: { blocks: string[]; signatureBytes: number[] }) {
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id: req.id, result });
  if (req.method === "eth_chainId") return ok(`0x${app.network.evmChainId.toString(16)}`);
  if (req.method !== "eth_call") return { jsonrpc: "2.0", id: req.id, error: { code: -32601, message: "not in this test" } };
  const [call, block] = req.params as [Call, string];
  const { functionName, args } = decodeFunctionData({ abi, data: call.data });
  const res = (value: unknown) => ok(encodeFunctionResult({ abi, functionName, result: value } as never));
  if (call.to.toLowerCase() === fixture.contract.toLowerCase()) seen.blocks.push(block);
  switch (functionName) {
    case "system":
      return res({ meter: METER, producer: METER, capacityW: 12000, firstDay: 20777 });
    case "maxWh":
      return res(96000n);
    case "attestMessage": {
      const [id, day, wh] = args as [number, number, bigint];
      return res(encodePacked(["string", "uint256", "address", "uint32", "uint32", "uint64"], ["Mentari:attest:v1", BigInt(app.network.evmChainId), fixture.contract as Hex, id, day, wh]));
    }
    case "attested":
      return res(false);
    case "pqcKeyStatus":
      return res([true, 1, `0x${"ab".repeat(2592)}`, true]);
    case "pqcVerify":
      seen.signatureBytes.push(((args as [Hex, Hex, Hex])[1].length - 2) / 2);
      return res(true);
    case "attest":
      return { jsonrpc: "2.0", id: req.id, error: { code: 3, message: "execution reverted", data: encodeErrorResult({ abi, errorName: "BadSignature", args: [METER] }) } };
  }
  return { jsonrpc: "2.0", id: req.id, error: { code: -32601, message: "not in this test" } };
}

test("the browser forges a signed reading, pqcVerify calls it valid, and the contract refuses it at the signature", async ({ page }) => {
  const seen = { blocks: [] as string[], signatureBytes: [] as number[] };
  const rpc = async (route: Route) => {
    const body = route.request().postDataJSON();
    const out = Array.isArray(body) ? body.map((r) => answer(r, seen)) : answer(body, seen);
    await route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, json: out });
  };
  await page.route(`${app.network.evmRpc.replace(/\/$/, "")}/**`, rpc);
  await page.route(app.network.evmRpc, rpc);
  await page.route("**/lcd/**", (r) => r.fulfill({ status: 503, body: "" }));
  await page.route("**/api/demo/status", (r) => r.fulfill({ status: 503, json: {} }));
  await page.route("**/api/readings", (r) => r.fulfill({ status: 200, json: { readings: readings.readings } }));
  await page.goto("/try");

  const section = page.locator("#forge");
  await section.getByRole("button", { name: new RegExp(en.forge.button) }).click();
  await expect(section.getByText(en.forge.verdict.refused)).toBeVisible({ timeout: 20_000 });
  await expect(section.getByText(en.forge.pqcValid)).toBeVisible();
  await expect(section.getByText(`BadSignature(${METER})`)).toBeVisible();
  // A real ML-DSA-87 signature, made in this browser.
  expect(seen.signatureBytes).toEqual([4627]);
  // Every contract read and the attest call ran one block before the newest accepted reading.
  const newest = Math.max(...readings.readings.map((r) => r.height));
  expect(new Set(seen.blocks)).toEqual(new Set([`0x${(newest - 1).toString(16)}`]));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
