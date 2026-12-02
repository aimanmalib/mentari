import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { validateMeterConfig, type MeterConfig } from "../../scripts/src/meter.js";
import { parseRunAt, type DailySchedule } from "./meter/daily.js";
import type { DemoChainConfig } from "./demo/live.js";
import type { StealConfig } from "./demo/steal.js";
import type { MeterChain } from "./meter/live.js";
import { EXPLORER_MOUNT, RECEIPT_MOUNT } from "./explorer.js";
import type { NativeLaneConfig } from "./native.js";
import type { ReadingsConfig } from "./readings.js";
import type { VideoCopyConfig } from "./video.js";

/** Everything the server reads from `config/`. Code never holds these values. */
export interface ServerConfig {
  /** Native REST origin the `/lcd` proxy may reach. Nothing else is ever fetched. */
  restOrigin: string;
  lcd: {
    /** Resolved path prefixes (placeholders already replaced). */
    allowedPrefixes: string[];
    cacheSeconds: number;
    cacheMaxEntries: number;
    timeoutMs: number;
    maxBodyBytes: number;
  };
  clientIp: {
    /** Proxies in front of the server (traefik on the host network). */
    trustedProxies: string[];
    /** Cloudflare edge ranges; only these may set `cf-connecting-ip`. */
    cloudflare: string[];
  };
  demo: DemoLimits;
  /** Where the demo sender sends and what (contracts, memo, case D target). */
  demoChain: DemoChainConfig;
  /** The daily meter run (block `daily` of `config/meter.json`). */
  meter: DailySchedule;
  /** What the live meter job needs: the simulated meter model, how far back it looks, and the contract. */
  meterJob: { model: MeterConfig; windowDays: number; chain: MeterChain };
  /** Which jobs send from the Native lane, and how (block `nativeRoute` of `config/app.json`, decision 0026). */
  nativeRoute: NativeRoute;
  /** `/go/tx/<hash>` and `/go/receipt/<id>` redirects (decisions 0033, 0034): explorer page shape, cache time, book. */
  explorer: { txTemplate: string; cacheSeconds: number; receiptsBook: string };
  /** `/api/readings` (decision 0037): the contract whose `attest` calls are listed, and how many, how often. */
  readings: Omit<ReadingsConfig, "restOrigin">;
  /** `/api/summary` (decision 0052): how long the counters are reused. */
  summary: { cacheSeconds: number };
  /** The demo video copy this server serves (`web.links.videoCopy` + `web.videoCopyFile` of `config/app.json`, decision 0032). */
  videoCopy: VideoCopyConfig;
  /** The live classical-key drill (`classicK` of `config/app.json` with the Native lane gas limits, decision 0044). */
  steal: StealConfig;
}

export interface NativeRoute {
  lane: NativeLaneConfig;
  /** "Retire now" is sent as a `MsgCrossVMCall`. */
  demoRetire: boolean;
  /** The three failure buttons (cases B, C, D) are sent as `MsgCrossVMCall`s (decision 0030). */
  demoCases: boolean;
  /** The wallet grant (`Mentari.transfer`) is sent as a `MsgCrossVMCall` (decision 0030). */
  grant: boolean;
  /** The daily meter job's `attest` calls are sent as `MsgCrossVMCall`s. */
  meter: boolean;
  retireGas: number;
  caseGas: number;
  grantGas: number;
  attestGas: number;
  /** Codespace of an EVM revert inside a Native call. A failure in any other codespace is not the expected revert. */
  revertCodespace: string;
}

/** Limits and switches for `/api/demo` (block `demo` of `config/limits.json`). */
export interface DemoLimits {
  /** Kill switch: `false` closes every demo send; the site then shows the recorded evidence. */
  enabled: boolean;
  maxConcurrent: number;
  perIpPerHour: number;
  /** Sends per UTC calendar day across all visitors. */
  perDay: number;
  /** Below this sender balance (whole QOR) the demo stops sending. */
  minSenderBalanceQor: number;
  /** Energy (Wh) one "Retire now" retires. */
  retireWh: number;
  /** Certificates (Wh) the demo account sends to a visitor's own wallet on request. */
  grantWh: number;
  /** Longest a visitor waits for one send; the slot stays taken until the chain call settles. */
  timeoutMs: number;
  /** Longest a visitor waits for the classical-key drill (five attempts and two state reads). */
  stealTimeoutMs: number;
  /** How long `/api/demo/status` reuses one read of the chain (balance, certificates, EVM window). */
  statusCacheMs: number;
}

export const CONFIG_DIR = fileURLToPath(new URL("../../config/", import.meta.url));

function readJson(dir: string, name: string): unknown {
  return JSON.parse(readFileSync(`${dir}${name}`, "utf8"));
}

function obj(v: unknown, where: string): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Error(`${where}: expected an object`);
  return v as Record<string, unknown>;
}

function str(v: unknown, where: string): string {
  if (typeof v !== "string" || v === "") throw new Error(`${where}: expected a non-empty string`);
  return v;
}

function posInt(v: unknown, where: string): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v <= 0) throw new Error(`${where}: expected a positive integer`);
  return v;
}

function bool(v: unknown, where: string): boolean {
  if (typeof v !== "boolean") throw new Error(`${where}: expected true or false`);
  return v;
}

function demoLimits(v: unknown): DemoLimits {
  const d = obj(v, "config/limits.json demo");
  const n = (k: string) => posInt(d[k], `demo.${k}`);
  return {
    enabled: bool(d.enabled, "demo.enabled"),
    maxConcurrent: n("maxConcurrent"),
    perIpPerHour: n("perIpPerHour"),
    perDay: n("perDay"),
    minSenderBalanceQor: n("minSenderBalanceQor"),
    retireWh: n("retireWh"),
    grantWh: n("grantWh"),
    timeoutMs: n("timeoutMs"),
    stealTimeoutMs: n("stealTimeoutMs"),
    statusCacheMs: n("statusCacheSeconds") * 1000,
  };
}

function dailySchedule(v: unknown): DailySchedule {
  const d = obj(v, "config/meter.json daily");
  let runAtMinute: number;
  try {
    runAtMinute = parseRunAt(str(d.runAtUtc, "daily.runAtUtc"));
  } catch (err) {
    throw new Error(`config/meter.json daily.runAtUtc: ${(err as Error).message}`);
  }
  return {
    enabled: bool(d.enabled, "daily.enabled"),
    runAtMinute,
    retryMinutes: posInt(d.retryMinutes, "daily.retryMinutes"),
  };
}

/** Same rule as `ReceiptNote.isValidMemo`: what the contracts accept as a memo or a probe note. */
const MEMO = /^[A-Za-z0-9 .:/#-]{0,40}$/;

function memo(v: unknown, where: string): string {
  if (typeof v !== "string" || !MEMO.test(v)) throw new Error(`${where}: expected up to 40 characters from [A-Za-z0-9 .:/#-]`);
  return v;
}

/** An EVM address, or "" while the contract is not deployed. */
function contractAddress(v: unknown, where: string): string {
  if (typeof v !== "string" || (v !== "" && !/^0x[0-9a-fA-F]{40}$/.test(v))) {
    throw new Error(`${where}: expected an EVM address or an empty string`);
  }
  return v;
}

function demoChain(
  meterChain: MeterChain,
  app: Record<string, unknown>,
  native: Record<string, unknown>,
  limitsDemo: unknown,
  restOrigin: string,
  restTimeoutMs: number,
): DemoChainConfig {
  const d = obj(limitsDemo, "config/limits.json demo");
  const target = native.notAllowlistedTarget;
  if (typeof target !== "string") throw new Error("config/app.json native.notAllowlistedTarget: expected a string");
  return {
    evmRpc: meterChain.evmRpc,
    evmChainId: meterChain.evmChainId,
    rest: restOrigin,
    receiptsBook: str(native.receiptsBook, "config/app.json native.receiptsBook"),
    mentari: meterChain.mentari,
    atomicityProbe: contractAddress(obj(app.contracts, "config/app.json contracts").atomicityProbe, "config/app.json contracts.atomicityProbe"),
    restTimeoutMs,
    retireMemo: memo(d.retireMemo, "demo.retireMemo"),
    probeNote: memo(d.probeNote, "demo.probeNote"),
    revertCaseGas: posInt(d.revertCaseGas, "demo.revertCaseGas"),
    caseDTarget: target,
    pay: payConfig(d.pay),
  };
}

/** `demo.pay` of config/limits.json: the payee (`qor1…`), the amount in uqor and the retirement memo (decision 0052). */
function payConfig(v: unknown): { to: string; uqor: string; memo: string } {
  const p = obj(v, "config/limits.json demo.pay");
  const to = str(p.to, "demo.pay.to");
  if (!/^qor1[02-9ac-hj-np-z]{38}$/.test(to)) throw new Error("demo.pay.to: expected a qor1 address");
  const uqor = str(p.uqor, "demo.pay.uqor");
  if (!/^[1-9][0-9]*$/.test(uqor)) throw new Error("demo.pay.uqor: expected a whole number of uqor");
  return { to, uqor, memo: memo(p.memo, "demo.pay.memo") };
}

function meterJob(meter: Record<string, unknown>, app: Record<string, unknown>, network: Record<string, unknown>) {
  const model = meter as unknown as MeterConfig;
  validateMeterConfig(model);
  const windowDays = obj(meter.daily, "config/meter.json daily").windowDays;
  if (!Number.isInteger(windowDays) || (windowDays as number) < 1 || (windowDays as number) > model.backfillDays) {
    throw new Error("config/meter.json daily.windowDays: expected a whole number from 1 to backfillDays");
  }
  const mentari = contractAddress(obj(app.contracts, "config/app.json contracts").mentari, "config/app.json contracts.mentari");
  const evmRpc = new URL(str(network.evmRpc, "config/app.json network.evmRpc"));
  if (evmRpc.protocol !== "https:") throw new Error("config/app.json network.evmRpc: must be https");
  const chain = { evmRpc: evmRpc.href, evmChainId: posInt(network.evmChainId, "network.evmChainId"), mentari };
  return { model, windowDays: windowDays as number, chain };
}

function nativeRoute(app: Record<string, unknown>, network: Record<string, unknown>, restOrigin: string): NativeRoute {
  const r = obj(app.nativeRoute, "config/app.json nativeRoute");
  const lane = obj(app.nativeLane, "config/app.json nativeLane");
  const price = lane.gasPriceUqor;
  if (typeof price !== "string" || !/^\d+(\.\d+)?$/.test(price))
    throw new Error("config/app.json nativeLane.gasPriceUqor: expected a decimal string");
  return {
    lane: {
      chainId: str(network.chainId, "config/app.json network.chainId"),
      rest: restOrigin,
      denom: str(lane.denom, "config/app.json nativeLane.denom"),
      gasPriceUqor: price,
      waitMs: posInt(lane.waitSeconds, "nativeLane.waitSeconds") * 1000,
      pollMs: posInt(lane.pollSeconds, "nativeLane.pollSeconds") * 1000,
    },
    demoRetire: bool(r.demoRetire, "nativeRoute.demoRetire"),
    demoCases: bool(r.demoCases, "nativeRoute.demoCases"),
    grant: bool(r.grant, "nativeRoute.grant"),
    meter: bool(r.meter, "nativeRoute.meter"),
    retireGas: posInt(r.retireGas, "nativeRoute.retireGas"),
    caseGas: posInt(r.caseGas, "nativeRoute.caseGas"),
    grantGas: posInt(r.grantGas, "nativeRoute.grantGas"),
    attestGas: posInt(r.attestGas, "nativeRoute.attestGas"),
    revertCodespace: str(r.revertCodespace, "config/app.json nativeRoute.revertCodespace"),
  };
}

function strList(v: unknown, where: string): string[] {
  if (!Array.isArray(v) || v.length === 0) throw new Error(`${where}: expected a non-empty list`);
  return v.map((x, i) => str(x, `${where}[${i}]`));
}

/** Replace `{name}` placeholders with values from `vars`; an unknown name is a config error. */
export function resolvePrefix(prefix: string, vars: Record<string, string>): string {
  const out = prefix.replace(/\{([A-Za-z]+)\}/g, (_m, name: string) => {
    const v = vars[name];
    if (v === undefined) throw new Error(`config/limits.json lcd.allowedPrefixes: unknown placeholder {${name}}`);
    return v;
  });
  if (!out.startsWith("/") || out.includes("//") || out.includes("..")) {
    throw new Error(`config/limits.json lcd.allowedPrefixes: "${out}" must be an absolute path without "//" or ".."`);
  }
  return out;
}

export function loadServerConfig(dir: string = CONFIG_DIR): ServerConfig {
  const app = obj(readJson(dir, "app.json"), "config/app.json");
  const limits = obj(readJson(dir, "limits.json"), "config/limits.json");
  const cf = obj(readJson(dir, "cloudflare-ips.json"), "config/cloudflare-ips.json");
  const meter = obj(readJson(dir, "meter.json"), "config/meter.json");
  const network = obj(app.network, "config/app.json network");
  const native = obj(app.native, "config/app.json native");
  const lcd = obj(limits.lcd, "config/limits.json lcd");
  const clientIp = obj(limits.clientIp, "config/limits.json clientIp");

  const rest = new URL(str(network.rest, "config/app.json network.rest"));
  if (rest.protocol !== "https:") throw new Error("config/app.json network.rest: must be https");
  const vars = { receiptsBook: str(native.receiptsBook, "config/app.json native.receiptsBook") };

  const lcdTimeoutMs = posInt(lcd.timeoutMs, "lcd.timeoutMs");
  const job = meterJob(meter, app, network);
  return {
    restOrigin: rest.origin,
    lcd: {
      allowedPrefixes: strList(lcd.allowedPrefixes, "lcd.allowedPrefixes").map((p) => resolvePrefix(p, vars)),
      cacheSeconds: posInt(lcd.cacheSeconds, "lcd.cacheSeconds"),
      cacheMaxEntries: posInt(lcd.cacheMaxEntries, "lcd.cacheMaxEntries"),
      timeoutMs: lcdTimeoutMs,
      maxBodyBytes: posInt(lcd.maxBodyBytes, "lcd.maxBodyBytes"),
    },
    clientIp: {
      trustedProxies: strList(clientIp.trustedProxies, "clientIp.trustedProxies"),
      cloudflare: [...strList(cf.v4, "cloudflare-ips v4"), ...strList(cf.v6, "cloudflare-ips v6")],
    },
    demo: demoLimits(limits.demo),
    demoChain: demoChain(job.chain, app, native, limits.demo, rest.origin, lcdTimeoutMs),
    meter: dailySchedule(meter.daily),
    meterJob: job,
    nativeRoute: nativeRoute(app, network, rest.origin),
    explorer: explorerLinks(app, limits),
    readings: readingsConfig(app, limits),
    summary: { cacheSeconds: posInt(obj(limits.summary, "config/limits.json summary").cacheSeconds, "summary.cacheSeconds") },
    videoCopy: videoCopy(app),
    steal: stealConfig(app),
  };
}

/** What the classical-key drill sends, from case K's own settings (`classicK`) and the Native lane's gas limits. */
function stealConfig(app: Record<string, unknown>): StealConfig {
  const k = obj(app.classicK, "config/app.json classicK");
  const w = obj(k.window, "config/app.json classicK.window");
  const gas = obj(obj(app.nativeLane, "config/app.json nativeLane").gas, "config/app.json nativeLane.gas");
  const qor = (v: unknown, where: string) => {
    if (typeof v !== "string" || !/^\d+(\.\d+)?$/.test(v)) throw new Error(`${where}: expected a decimal string`);
    return v;
  };
  const sendUqor = str(k.sendUqor, "config/app.json classicK.sendUqor");
  if (!/^[1-9]\d*$/.test(sendUqor)) throw new Error("config/app.json classicK.sendUqor: expected a whole number of uqor");
  return {
    retireWh: posInt(k.retireWh, "classicK.retireWh"),
    transferWh: posInt(k.transferWh, "classicK.transferWh"),
    sendUqor,
    memo: memo(k.memo, "classicK.memo"),
    window: { blocks: posInt(w.blocks, "classicK.window.blocks"), maxTxs: posInt(w.maxTxs, "classicK.window.maxTxs"), maxValueQor: qor(w.maxValueQor, "config/app.json classicK.window.maxValueQor") },
    evmGas: posInt(k.evmGas, "classicK.evmGas"),
    waitSeconds: posInt(k.waitSeconds, "classicK.waitSeconds"),
    decimals: posInt(obj(app.nativeLane, "config/app.json nativeLane").decimals, "nativeLane.decimals"),
    gas: { send: posInt(gas.send, "nativeLane.gas.send"), openWindow: posInt(gas.openWindow, "nativeLane.gas.openWindow"), registerKey: posInt(gas.registerKey, "nativeLane.gas.registerKey") },
  };
}

/** The video copy route: an absolute `.mp4` path with one plain file name, its size and SHA-256. Empty path = none. */
function videoCopy(app: Record<string, unknown>): VideoCopyConfig {
  const web = obj(app.web, "config/app.json web");
  const path = obj(web.links, "config/app.json web.links").videoCopy ?? "";
  const v = obj(web.videoCopyFile, "config/app.json web.videoCopyFile");
  const where = "config/app.json web.videoCopyFile";
  const bytes = posInt(v.bytes, "web.videoCopyFile.bytes");
  const sha256 = str(v.sha256, `${where}.sha256`);
  const cacheSeconds = posInt(v.cacheSeconds, "web.videoCopyFile.cacheSeconds");
  if (typeof path !== "string" || (path !== "" && !/^\/[a-z0-9-]+\/[a-z0-9-]+\.mp4$/.test(path))) {
    throw new Error("config/app.json web.links.videoCopy: must be empty or look like /video/name.mp4 (lower case, no other folders)");
  }
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error(`${where}.sha256: expected 64 lower-case hex characters`);
  return { path, bytes, sha256, cacheSeconds };
}

/** The `/api/readings` list: the Mentari contract (empty = no list) from config/app.json, sizes and cache time from config/limits.json. */
function readingsConfig(app: Record<string, unknown>, limits: Record<string, unknown>): ServerConfig["readings"] {
  // Empty until the contract is deployed; `meterJob` already refuses any other shape.
  const contract = String(obj(app.contracts, "config/app.json contracts").mentari ?? "");
  const r = obj(limits.readings, "config/limits.json readings");
  const n = (k: string) => posInt(r[k], `readings.${k}`);
  return { contract, max: n("max"), pageSize: n("pageSize"), maxPages: n("maxPages"), cacheSeconds: n("cacheSeconds") };
}

/** Explorer redirect settings. `web.explorer.evmTx` and `receiptTx` must point at this server's own routes. */
function explorerLinks(app: Record<string, unknown>, limits: Record<string, unknown>): ServerConfig["explorer"] {
  const web = obj(obj(app.web, "config/app.json web").explorer, "config/app.json web.explorer");
  const txTemplate = str(web.tx, "config/app.json web.explorer.tx");
  if (!txTemplate.startsWith("https://") || !txTemplate.includes("{hash}")) {
    throw new Error("config/app.json web.explorer.tx: must be an https URL with a {hash} placeholder");
  }
  const evmTx = str(web.evmTx, "config/app.json web.explorer.evmTx");
  if (evmTx !== `${EXPLORER_MOUNT}/{hash}`) {
    throw new Error(`config/app.json web.explorer.evmTx: must be "${EXPLORER_MOUNT}/{hash}" (the server route)`);
  }
  const receiptTx = str(web.receiptTx, "config/app.json web.explorer.receiptTx");
  if (receiptTx !== `${RECEIPT_MOUNT}/{id}`) {
    throw new Error(`config/app.json web.explorer.receiptTx: must be "${RECEIPT_MOUNT}/{id}" (the server route)`);
  }
  const lim = obj(limits.explorer, "config/limits.json explorer");
  const receiptsBook = str(obj(app.native, "config/app.json native").receiptsBook, "config/app.json native.receiptsBook");
  return { txTemplate, cacheSeconds: posInt(lim.redirectCacheSeconds, "explorer.redirectCacheSeconds"), receiptsBook };
}
