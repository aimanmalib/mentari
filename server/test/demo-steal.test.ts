import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generatePqcKeypair } from "@qorechain/sdk";
import { hexToBytes } from "viem";
import { afterEach, describe, expect, it } from "vitest";
import type { Attempt, KState } from "../../scripts/src/classic-k.js";
import { DemoApi, type DemoRequest } from "../src/demo/api.js";
import { readStealKey, runDrill, STEAL_KEY_FILE, unchanged, type StealChain, type StealDeps, type StealRun } from "../src/demo/steal.js";
import { accountFromKey } from "../src/native.js";
import { demoLimits, FakeChain, stealConfig } from "./fixture.js";

const STATE: KState = {
  sequence: "1",
  evmNonce: 1,
  balanceUqor: "1200000",
  pqcRegisteredSha256: "2e".repeat(32),
  certificates: "1000",
  retirementsCount: "28",
  receiptsBook: "74",
  windowLive: false,
};

const refused = (action: Attempt["action"], lane: Attempt["lane"]): Attempt => ({
  action,
  lane,
  message: action,
  signed_with: "secp256k1 only",
  accepted: false,
  stage: lane === "native" ? "check" : "rpc",
  code: lane === "native" ? 20 : null,
  codespace: lane === "native" ? "pqc" : null,
  log: "hybrid PQC signature required",
  hash: "AA",
  height: null,
});

// A real key pair, so the SDK accepts the holder address and public key in the key-replacement message.
const HOLDER = accountFromKey({ privateKey: `0x${"11".repeat(32)}`, pqc: generatePqcKeypair() });
const holderDeps = {
  account: HOLDER.cosmos,
  evmAddress: HOLDER.evm,
  ecdsaPubkey: hexToBytes(HOLDER.publicKey as `0x${string}`),
  chainId: "fixture-1",
};

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function keyDir(body: unknown): string {
  const d = mkdtempSync(join(tmpdir(), "mentari-steal-"));
  dirs.push(d);
  writeFileSync(join(d, STEAL_KEY_FILE), JSON.stringify(body));
  return d;
}

describe("readStealKey", () => {
  it("is null with no folder or no file", () => {
    expect(readStealKey(undefined)).toBeNull();
    const d = mkdtempSync(join(tmpdir(), "mentari-steal-"));
    dirs.push(d);
    expect(readStealKey(d)).toBeNull();
  });

  it("reads the secp256k1 key", () => {
    const k = `0x${"11".repeat(32)}`;
    expect(readStealKey(keyDir({ privateKey: k }))).toBe(k);
  });

  it("refuses a file that holds anything besides the classical key, without echoing values", () => {
    const err = () => readStealKey(keyDir({ privateKey: `0x${"11".repeat(32)}`, pqcSecretKey: "0xsecret" }));
    expect(err).toThrow(/only privateKey is allowed; found pqcSecretKey/);
    expect(err).not.toThrow(/0xsecret/);
  });

  it("refuses a bad key, naming the field only", () => {
    expect(() => readStealKey(keyDir({ privateKey: "0x1234" }))).toThrow(`${STEAL_KEY_FILE} privateKey: expected a 32-byte hex key`);
  });
});

describe("runDrill", () => {
  it("sends the five case K attempts in order, with the case K messages, and reads state on both sides", async () => {
    const sent: { action: string; typeUrl?: string; gas?: number; fn?: string; args?: readonly unknown[] }[] = [];
    let reads = 0;
    const deps: StealDeps = {
      ...holderDeps,
      state: async () => {
        reads++;
        return STATE;
      },
      native: async (action, msg, gas) => {
        sent.push({ action, typeUrl: msg.typeUrl, gas });
        return refused(action, "native");
      },
      evm: async (action, fn, args) => {
        sent.push({ action, fn, args });
        return refused(action, "evm");
      },
    };
    const recipient = { cosmos: "qor1demo", evm: "0x859bA2e40f7e892e53cE25Ae67b79F3A8af7F2b3" as const };
    const run = await runDrill(deps, stealConfig(), recipient, "uqor");
    expect(sent.map((s) => s.action)).toEqual(["bank-send", "evm-retire", "evm-transfer", "evm-window-open", "pq-key-replace"]);
    expect(sent[0]).toMatchObject({ typeUrl: "/cosmos.bank.v1beta1.MsgSend", gas: 400000 });
    expect(sent[1]).toMatchObject({ fn: "retire", args: [500n, "Case K"] });
    expect(sent[2]).toMatchObject({ fn: "transfer", args: [recipient.evm, 100n] });
    expect(sent[3]).toMatchObject({ typeUrl: "/qorechain.pqc.v1.MsgOpenEVMWindow", gas: 400000 });
    expect(sent[4]?.typeUrl).toMatch(/MsgRegisterPQCKey/);
    expect(reads).toBe(2);
    expect(run.attackerKeySha256).toMatch(/^[0-9a-f]{64}$/);
    expect(run).toMatchObject({ account: HOLDER.cosmos, evm: HOLDER.evm });
  });

  it("makes a new attacker key for every press", async () => {
    const deps: StealDeps = {
      ...holderDeps,
      state: async () => STATE,
      native: async (a) => refused(a, "native"),
      evm: async (a) => refused(a, "evm"),
    };
    const r = { cosmos: "qor1demo", evm: "0x859bA2e40f7e892e53cE25Ae67b79F3A8af7F2b3" as const };
    const a = await runDrill(deps, stealConfig(), r, "uqor");
    const b = await runDrill(deps, stealConfig(), r, "uqor");
    expect(a.attackerKeySha256).not.toBe(b.attackerKeySha256);
  });
});

describe("unchanged", () => {
  it("is false when any of the holder's own fields moved", () => {
    expect(unchanged({ before: STATE, after: { ...STATE } })).toBe(true);
    expect(unchanged({ before: STATE, after: { ...STATE, balanceUqor: "1199000" } })).toBe(false);
    expect(unchanged({ before: STATE, after: { ...STATE, pqcRegisteredSha256: "ff".repeat(32) } })).toBe(false);
    expect(unchanged({ before: STATE, after: { ...STATE, windowLive: true } })).toBe(false);
    expect(unchanged({ before: STATE, after: { ...STATE, evmNonce: 2 } })).toBe(false);
  });

  it("does not judge the counts every account moves", () => {
    expect(unchanged({ before: STATE, after: { ...STATE, retirementsCount: "29", receiptsBook: "75" } })).toBe(true);
  });
});

class FakeSteal implements StealChain {
  isReady = true;
  isKeyed = true;
  runs = 0;
  result: () => Promise<StealRun> = async () => ({
    account: "qor1holder",
    evm: "0x2E8520cC8Ca2CeDa8d2a5bE684788D062c189DE9",
    attackerKeySha256: "ab".repeat(32),
    before: STATE,
    after: STATE,
    attempts: [
      refused("bank-send", "native"),
      refused("evm-retire", "evm"),
      refused("evm-transfer", "evm"),
      refused("evm-window-open", "native"),
      refused("pq-key-replace", "native"),
    ],
  });
  ready = () => this.isReady;
  keyed = async () => this.isKeyed;
  run = () => {
    this.runs++;
    return this.result();
  };
}

const req = (over: Partial<DemoRequest> = {}): DemoRequest => ({
  method: "POST",
  url: "/api/demo/steal",
  ip: "203.0.113.9",
  contentType: "application/json",
  ...over,
});
const body = (r: { body: unknown }): any => JSON.parse(String(r.body));

function api(steal: StealChain, limits = demoLimits({ perIpPerHour: 2, perDay: 9 })) {
  return new DemoApi(limits, new FakeChain(), undefined, undefined, steal);
}

describe("POST /api/demo/steal", () => {
  it("runs the drill and answers every attempt, the state on both sides and the verdict", async () => {
    const steal = new FakeSteal();
    const r = await api(steal).handle(req());
    expect(r.status).toBe(200);
    const out = body(r);
    expect(out).toMatchObject({ ok: true, action: "steal", accepted: [], unchanged: true, evidenceCase: "K", account: "qor1holder" });
    expect(out.attempts).toHaveLength(5);
    expect(out.before).toEqual(STATE);
    expect(steal.runs).toBe(1);
  });

  it("shows an accepted attempt as accepted", async () => {
    const steal = new FakeSteal();
    const base = steal.result;
    steal.result = async () => {
      const run = await base();
      run.attempts[0] = { ...run.attempts[0]!, accepted: true, stage: "block", code: 0, height: 9 };
      run.after = { ...STATE, balanceUqor: "1199000", sequence: "2" };
      return run;
    };
    const out = body(await api(steal).handle(req()));
    expect(out).toMatchObject({ ok: true, accepted: ["bank-send"], unchanged: false });
  });

  it("falls back to recorded case K when the drill is not configured", async () => {
    const steal = new FakeSteal();
    steal.isReady = false;
    const r = await api(steal).handle(req());
    expect(r.status).toBe(503);
    expect(body(r)).toEqual({ ok: false, reason: "unavailable", fallback: { evidenceCase: "K" } });
  });

  it("does not run, or use quota, when the holder has no ML-DSA-87 key", async () => {
    const steal = new FakeSteal();
    steal.isKeyed = false;
    const a = api(steal, demoLimits({ perIpPerHour: 1, perDay: 9 }));
    const r = await a.handle(req());
    expect(r.status).toBe(409);
    expect(body(r)).toMatchObject({ reason: "not-keyed", fallback: { evidenceCase: "K" } });
    expect(steal.runs).toBe(0);
    steal.isKeyed = true;
    expect((await a.handle(req())).status).toBe(200);
  });

  it("shares the demo limits with the other buttons", async () => {
    const steal = new FakeSteal();
    const a = api(steal, demoLimits({ perIpPerHour: 1, perDay: 9 }));
    expect((await a.handle(req())).status).toBe(200);
    const r = await a.handle(req());
    expect(r.status).toBe(429);
    expect(body(r)).toMatchObject({ reason: "ip-limit", fallback: { evidenceCase: "K" } });
    expect(r.headers["retry-after"]).toBeDefined();
  });

  it("stops at the kill switch", async () => {
    const r = await api(new FakeSteal(), demoLimits({ enabled: false })).handle(req());
    expect(body(r)).toMatchObject({ ok: false, reason: "disabled" });
  });

  it("answers a timeout with the recorded case when the drill outlives its deadline", async () => {
    const steal = new FakeSteal();
    steal.result = () => new Promise(() => undefined);
    const r = await api(steal, demoLimits({ stealTimeoutMs: 20 })).handle(req());
    expect(r.status).toBe(503);
    expect(body(r)).toMatchObject({ reason: "timeout", fallback: { evidenceCase: "K" } });
  });

  it("takes POST with a JSON body only", async () => {
    const a = api(new FakeSteal());
    expect((await a.handle(req({ method: "GET" }))).status).toBe(405);
    expect((await a.handle(req({ contentType: "text/plain" }))).status).toBe(415);
  });
});
