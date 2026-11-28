import { MSG_SEND_TYPE_URL, deriveUnifiedAccount, generatePqcKeypair, sha256Hex, verifyProofOfPossession } from "@qorechain/sdk";
import { hexToBytes, type Hex } from "viem";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ACTIONS,
  bankSendMsg,
  classicKEntry,
  evmAttempt,
  keyFingerprint,
  keyReplaceMsg,
  nativeAttempt,
  windowOpenMsg,
  type Attempt,
  type ClassicKConfig,
  type KState,
} from "../src/classic-k.js";
import type { Submitted } from "../src/lane.js";
import { indexOf } from "../src/session.js";

const SENDER = "qor1nhh5zsnhyag9f06ct6hpe34yk2m8xputtw4t63";
const TO = "qor1fhv3ue4j2shru4w6qd409j5eqe60h4auxtqnd9";
const SEED = (n: number) => new Uint8Array(32).fill(n);
const VECTOR = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

function submitted(over: Partial<Submitted>): Submitted {
  return { hash: "AB".repeat(32), stage: "check", code: 4, codespace: "sdk", log: "", height: null, gasUsed: null, events: [], ...over };
}

describe("message builders", () => {
  it("bank-send is a plain MsgSend of the configured amount", () => {
    const m = bankSendMsg(SENDER, TO, "uqor", "1000");
    expect(m.typeUrl).toBe(MSG_SEND_TYPE_URL);
    expect(m.value).toEqual({ fromAddress: SENDER, toAddress: TO, amount: [{ denom: "uqor", amount: "1000" }] });
  });

  it("evm-window-open asks for a window with no targets, the value in base units", () => {
    const m = windowOpenMsg(SENDER, { blocks: 100, maxTxs: 5, maxValueQor: "0.5" }, 6);
    expect(m.typeUrl).toBe("/qorechain.pqc.v1.MsgOpenEVMWindow");
    const v = m.value as Record<string, unknown>;
    expect(v.sender).toBe(SENDER);
    expect(String(v.maxValue)).toBe("500000");
    expect((v.allowedTargets as unknown[] | undefined) ?? []).toEqual([]);
  });

  it("pq-key-replace registers the attacker's new key with a proof the chain can check, for the holder's address", async () => {
    const holder = await deriveUnifiedAccount(VECTOR, 8);
    const ECDSA = hexToBytes(holder.publicKey as Hex);
    const attacker = generatePqcKeypair(SEED(7));
    const m = keyReplaceMsg(holder.cosmos, ECDSA, "qorechain-diana", attacker);
    expect(m.typeUrl).toMatch(/^\/qorechain\.pqc\.v1\.MsgRegisterPQCKey/);
    const v = m.value as { sender: string; publicKey: Uint8Array; proofOfPossession: Uint8Array; ecdsaPubkey: Uint8Array };
    expect(v.sender).toBe(holder.cosmos);
    expect(Buffer.from(v.publicKey).equals(Buffer.from(attacker.publicKey))).toBe(true);
    expect(Buffer.from(v.ecdsaPubkey).equals(Buffer.from(ECDSA))).toBe(true);
    expect(verifyProofOfPossession({ chainId: "qorechain-diana", account: holder.cosmos, publicKey: attacker.publicKey, proof: v.proofOfPossession })).toBe(true);
    expect(Buffer.from(attacker.publicKey).equals(Buffer.from(holder.pqc.publicKey))).toBe(false);
    // The proof is bound to the chain: the same proof does not hold for another chain id.
    expect(verifyProofOfPossession({ chainId: "other", account: holder.cosmos, publicKey: attacker.publicKey, proof: v.proofOfPossession })).toBe(false);
  });

  it("a key fingerprint is the SHA-256 of the registered public key, and null with no key", () => {
    const k = generatePqcKeypair(SEED(1));
    expect(keyFingerprint({ registered: true, pubkey: k.publicKey })).toBe(sha256Hex(k.publicKey).replace(/^0x/, ""));
    expect(keyFingerprint({ registered: false })).toBeNull();
  });
});

describe("attempt records", () => {
  it("a Native refusal before any block keeps the chain's words and is not accepted", () => {
    const a = nativeAttempt("bank-send", MSG_SEND_TYPE_URL, submitted({ log: "signature verification failed: hybrid signature required" }));
    expect(a).toMatchObject({ accepted: false, stage: "check", code: 4, lane: "native", signed_with: "secp256k1 only" });
    expect(a.log).toContain("hybrid signature required");
  });

  it("a Native transaction included with code 0 is accepted, and an empty log is said so", () => {
    const a = nativeAttempt("evm-window-open", "/x", submitted({ stage: "block", code: 0, codespace: "", height: 42 }));
    expect(a).toMatchObject({ accepted: true, stage: "block", height: 42 });
    expect(a.log).toBe("code 0 at block 42; the chain returned no log");
  });

  it("a Native transaction included with a failure code is not accepted", () => {
    const a = nativeAttempt("pq-key-replace", "/x", submitted({ stage: "block", code: 9, codespace: "pqc", height: 5, log: "key already registered" }));
    expect(a).toMatchObject({ accepted: false, stage: "block", code: 9, codespace: "pqc", log: "key already registered" });
  });

  it("no answer from the lane is recorded with the error, not as a refusal code", () => {
    const a = nativeAttempt("bank-send", "/x", new Error("broadcast: HTTP 500"));
    expect(a).toMatchObject({ accepted: false, stage: "no-answer", code: null, hash: null, log: "broadcast: HTTP 500" });
  });

  it("EVM: a node refusal, a successful receipt and a silent node read differently", () => {
    const refused = evmAttempt("evm-retire", "Mentari.retire(500, \"Case K\")", { hash: "0x1", rpcError: "no open EVM authorisation window", receipt: null });
    expect(refused).toMatchObject({ accepted: false, stage: "rpc", log: "no open EVM authorisation window", lane: "evm" });
    const ran = evmAttempt("evm-transfer", "Mentari.transfer(0x2, 100)", { hash: "0x1", rpcError: null, receipt: { status: "success", block: 9 } });
    expect(ran).toMatchObject({ accepted: true, stage: "receipt", height: 9 });
    const reverted = evmAttempt("evm-transfer", "t", { hash: "0x1", rpcError: null, receipt: { status: "reverted", block: 9 } });
    expect(reverted.accepted).toBe(false);
    const silent = evmAttempt("evm-retire", "r", { hash: "0x1", rpcError: null, receipt: null });
    expect(silent).toMatchObject({ accepted: false, stage: "no-answer" });
  });
});

describe("case K entry", () => {
  const state: KState = {
    sequence: "2",
    evmNonce: 2,
    balanceUqor: "1000",
    pqcRegisteredSha256: "ab",
    certificates: "1000",
    retirementsCount: "30",
    receiptsBook: "40",
    windowLive: false,
  };
  const attempt = (action: Attempt["action"]): Attempt => nativeAttempt(action, "/x", submitted({ log: "no" }));
  const base = { account: SENDER, evm: "0x1", role: "classic K holder", ranAt: "", setup: [], before: state, after: state };

  it("needs all five actions, once each, in order", () => {
    expect(classicKEntry({ ...base, attempts: ACTIONS.map(attempt) })).toMatchObject({ id: "K" });
    expect(() => classicKEntry({ ...base, attempts: ACTIONS.slice(0, 4).map(attempt) })).toThrow(/needs the attempts/);
    expect(() => classicKEntry({ ...base, attempts: [...ACTIONS].reverse().map(attempt) })).toThrow(/needs the attempts/);
  });

  it("config/app.json classicK names roles that exist, a funded holder used by no other block, and a window with no targets", () => {
    const app = JSON.parse(readFileSync(fileURLToPath(new URL("../../config/app.json", import.meta.url)), "utf8"));
    const k = app.classicK as ClassicKConfig;
    for (const role of [k.role, k.stockFrom, k.transferTo, k.sendTo]) expect(() => indexOf(app, role)).not.toThrow();
    expect(app.funding.targetsQor[k.role]).toBeDefined();
    const elsewhere = JSON.stringify({ ...app, classicK: undefined, accounts: undefined, funding: undefined });
    expect(elsewhere).not.toContain(`"${k.role}"`);
    expect(Object.keys(k.window).sort()).toEqual(["blocks", "maxTxs", "maxValueQor"]);
  });
});
