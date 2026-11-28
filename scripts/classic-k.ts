/**
 * classic-k: case K, a Q-Day drill. Records in evidence/testnet.json what the chain answers when an account with a
 * registered ML-DSA-87 key is driven with its secp256k1 key alone.
 *
 *   pnpm classic-k     prepare the holder (owner-signed), try the five actions once, and write case K
 *
 * Preparation, signed by the owner as usual: the funder brings the holder (config/app.json `classicK.role`) up to its
 * funding target, the holder registers its ML-DSA-87 key with a proof of possession, and the demo sender gives it
 * certificates from the Native lane. Then five attempts, each signed with the secp256k1 key alone: a bank send, an
 * EVM retire, an EVM transfer, opening an EVM window, and registering a new ML-DSA-87 key over the existing one.
 * Whatever the chain answers is recorded; an accepted attempt is a finding, not a failure of the run.
 *
 * Keys are derived in this process from the shared accounts file and never printed or written. Output is public
 * data only: roles, addresses, amounts, hashes, key fingerprints and the chain's words.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { generatePqcKeypair } from "@qorechain/sdk";
import { encodeFunctionData, getAddress, keccak256, type Address, type Hex } from "viem";
import { accountsPath, readAccountsFile } from "./src/accounts.js";
import { bookReader } from "./src/book.js";
import { loadArtifact } from "./src/chain.js";
import {
  bankSendMsg,
  classicKEntry,
  evmAttempt,
  keyFingerprint,
  keyReplaceMsg,
  nativeAttempt,
  windowOpenMsg,
  type Action,
  type Attempt,
  type ClassicKConfig,
  type KState,
} from "./src/classic-k.js";
import { nodeMessage } from "./src/classic-only.js";
import { loadAppConfig, type AppConfig } from "./src/config.js";
import { writeEvidence } from "./src/evidence.js";
import { closeWindow, feeFor, feeForGas, fundAccounts, registerKey, type EncodeObject, type GasKind, type NativeSettings } from "./src/native.js";
import { crossVmCallMsg } from "./src/native-entry.js";
import { evmClients } from "./src/rpc.js";
import { nativeSession } from "./src/session.js";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const EVIDENCE = join(repoRoot, "evidence", "testnet.json");

type App = AppConfig &
  NativeSettings & {
    contracts: { mentari: string };
    native: { receiptsBook: string };
    nativeRoute: { grantGas: number };
    classicK: ClassicKConfig;
  };

async function main(): Promise<void> {
  const app = loadAppConfig() as App;
  const cfg = app.classicK;
  const prev = existsSync(EVIDENCE) ? (JSON.parse(readFileSync(EVIDENCE, "utf8")) as { cases?: { id: string }[] }) : {};
  if ((prev.cases ?? []).some((c) => c.id === "K")) return console.log("case K is recorded; remove it from evidence/testnet.json to run again");

  const { mnemonic } = readAccountsFile(accountsPath(process.env, repoRoot));
  const roles = [...new Set([cfg.role, app.funding.funder, cfg.stockFrom, cfg.transferTo, cfg.sendTo])];
  const session = await nativeSession(app, mnemonic, roles);
  const { ctx, submitter } = session;
  const holder = session.byRole(cfg.role);
  const { pub, wallet } = evmClients(app.network.evmRpc, app.network.evmChainId, session.accounts[cfg.role]!.privateKey as Hex);
  const holderEvm = getAddress(wallet.account.address) as Address;
  const mentari = { address: getAddress(app.contracts.mentari), abi: loadArtifact("Mentari").abi };
  const read = <T>(functionName: string, args: readonly unknown[] = []) =>
    pub.readContract({ ...mentari, functionName, args } as never) as Promise<T>;
  const book = bookReader({ rest: app.network.rest, book: app.native.receiptsBook });
  const setup: { label: string; hash: string }[] = [];
  const note = (label: string, hash: string | undefined) => {
    if (hash) setup.push({ label, hash });
    if (hash) console.log(`setup: ${label}: ${hash}`);
  };

  // Preparation, owner-signed.
  note("funder tops the holder up to its funding target (MsgSend, hybrid)", await fundAccounts(ctx, session.byRole(app.funding.funder), [holder]));
  note("holder registers its ML-DSA-87 key with a proof of possession", await registerKey(ctx, holder));
  const need = BigInt(cfg.retireWh + cfg.transferWh);
  if ((await read<bigint>("balanceOf", [holderEvm])) < need) {
    const stock = session.byRole(cfg.stockFrom);
    const acct = await ctx.lane.account(stock.cosmos);
    if (!acct) throw new Error(`${cfg.stockFrom} has no funds`);
    const msg = crossVmCallMsg(stock.cosmos, mentari.address, mentari.abi, "transfer", [holderEvm, BigInt(cfg.stockWh)]);
    const r = await submitter.submit(stock.sign({ messages: [msg], fee: feeForGas(app.nativeLane, BigInt(app.nativeRoute.grantGas)), ...acct, classical: false }));
    if (r.stage !== "block" || r.code !== 0) throw new Error(`stock transfer ${r.hash} failed: code ${r.code} ${r.log}`);
    note(`${cfg.stockFrom} gives the holder ${cfg.stockWh} Wh of certificates (MsgCrossVMCall, hybrid)`, r.hash);
  }
  if ((await ctx.lane.window(holder.cosmos)).live) throw new Error(`${cfg.role} has a live EVM window; case K needs it closed`);
  const gasPrice = await pub.getGasPrice();
  if ((await pub.getBalance({ address: holderEvm })) < 2n * BigInt(cfg.evmGas) * gasPrice)
    throw new Error(`${cfg.role} cannot pay the gas of two EVM attempts; a refusal would then say nothing about keys`);

  const state = async (): Promise<KState> => {
    const height = Number(await pub.getBlockNumber()) - 1;
    const acct = await ctx.lane.account(holder.cosmos);
    return {
      sequence: String(acct?.sequence ?? 0n),
      evmNonce: await pub.getTransactionCount({ address: holderEvm, blockTag: "pending" }),
      balanceUqor: String(await ctx.lane.balance(holder.cosmos)),
      pqcRegisteredSha256: keyFingerprint(await ctx.lane.pqcStatus(holder.cosmos)),
      certificates: String(await read<bigint>("balanceOf", [holderEvm])),
      retirementsCount: String(await read<bigint>("retirementsCount")),
      receiptsBook: String(await book.countAt(height)),
      windowLive: (await ctx.lane.window(holder.cosmos)).live,
    };
  };

  const native = async (action: Action, msg: EncodeObject, kind: GasKind): Promise<Attempt> => {
    try {
      const acct = await ctx.lane.account(holder.cosmos);
      if (!acct) throw new Error(`${cfg.role} has no account`);
      const bytes = holder.sign({ messages: [msg], fee: feeFor(app.nativeLane, kind), ...acct, classical: true });
      return nativeAttempt(action, msg.typeUrl, await submitter.submit(bytes));
    } catch (err) {
      return nativeAttempt(action, msg.typeUrl, err instanceof Error ? err : new Error(String(err)));
    }
  };

  const evm = async (action: Action, functionName: "retire" | "transfer", args: readonly unknown[]): Promise<Attempt> => {
    const nonce = await pub.getTransactionCount({ address: holderEvm, blockTag: "pending" });
    const raw = await wallet.signTransaction({
      account: wallet.account,
      chain: wallet.chain,
      type: "legacy",
      to: mentari.address,
      data: encodeFunctionData({ abi: mentari.abi, functionName, args } as never),
      gas: BigInt(cfg.evmGas),
      gasPrice,
      nonce,
      value: 0n,
    });
    const hash = keccak256(raw);
    let rpcError: string | null = null;
    try {
      await pub.request({ method: "eth_sendRawTransaction", params: [raw] });
    } catch (err) {
      rpcError = nodeMessage(err);
    }
    let receipt: { status: "success" | "reverted"; block: number } | null = null;
    const tries = rpcError === null ? Math.max(1, Math.ceil(cfg.waitSeconds / app.nativeLane.pollSeconds)) : 1;
    for (let i = 0; i < tries && !receipt; i++) {
      try {
        const r = await pub.getTransactionReceipt({ hash });
        receipt = { status: r.status, block: Number(r.blockNumber) };
      } catch {
        if (i + 1 < tries) await new Promise((r) => setTimeout(r, app.nativeLane.pollSeconds * 1000));
      }
    }
    const shown = args.map((a) => (typeof a === "string" && a.startsWith("0x") ? a : typeof a === "string" ? JSON.stringify(a) : String(a)));
    return evmAttempt(action, `Mentari.${functionName}(${shown.join(", ")})`, { hash, rpcError, receipt });
  };

  const before = await state();
  console.log(`before: ${JSON.stringify(before)}`);
  const attempts: Attempt[] = [];
  const cleanup: { label: string; hash: string }[] = [];
  const push = (a: Attempt) => {
    attempts.push(a);
    console.log(`${a.action}: ${a.accepted ? "ACCEPTED" : "not accepted"} (${a.stage}, code ${a.code ?? "-"} ${a.codespace ?? ""}) ${a.hash ?? ""}`);
    console.log(`  chain: ${a.log}`);
  };

  const sendTo = session.byRole(cfg.sendTo).cosmos;
  push(await native("bank-send", bankSendMsg(holder.cosmos, sendTo, app.nativeLane.denom, cfg.sendUqor), "send"));
  push(await evm("evm-retire", "retire", [BigInt(cfg.retireWh), cfg.memo]));
  const transferTo = getAddress(session.accounts[cfg.transferTo]!.evm) as Address;
  push(await evm("evm-transfer", "transfer", [transferTo, BigInt(cfg.transferWh)]));
  push(await native("evm-window-open", windowOpenMsg(holder.cosmos, cfg.window, app.nativeLane.decimals), "openWindow"));
  if ((await ctx.lane.window(holder.cosmos)).live) {
    // The window the attempt opened is closed again by the owner, before the key attempt can change the key.
    const hash = await closeWindow(ctx, holder);
    if (hash) cleanup.push({ label: "owner closes the window the classical attempt opened (hybrid)", hash });
  }
  // A key the attacker makes for this attempt. It lives in this process only and is never written.
  push(await native("pq-key-replace", keyReplaceMsg(holder.cosmos, holder.ecdsaPubkey, app.network.chainId, generatePqcKeypair()), "registerKey"));

  const after = await state();
  console.log(`after: ${JSON.stringify(after)}`);
  const entry = {
    ...classicKEntry({ account: holder.cosmos, evm: holderEvm, role: cfg.role, ranAt: new Date().toISOString(), setup, before, after, attempts }),
    ...(cleanup.length > 0 ? { cleanup } : {}),
  };
  writeEvidence(EVIDENCE, { ...prev, cases: [...(prev.cases ?? []), entry] });
  console.log("evidence/testnet.json case K written");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err: unknown) => {
    console.error(`classic-k: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
