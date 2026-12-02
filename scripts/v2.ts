/**
 * Mentari v2 on the testnet (decision 0047): the asset-kit guard, two MentariV2 deployments, their systems, readings and
 * proof transactions. Every call after a deploy is one hybrid-signed Native-lane MsgCrossVMCall from the deployer, with
 * no EVM window; the signatures inside are ML-DSA-87 (registrar and meters as in v1, holders in QoreSign's message format).
 *
 *   pnpm v2 deploy-guard               asset-kit QoreChainHybridHolderGuard, then renounce its ownership (window open)
 *   pnpm v2 deploy   --target <t>      MentariV2 (registry) or MentariV2Receipts (receipts); window open, close after
 *   pnpm v2 register --target <t>      systems A to C, first day config/v2.json firstDay
 *   pnpm v2 attest   --target <t>      every finished day since firstDay not yet attested
 *   pnpm v2 prove    --target <t>      transfer, retire, refusals; evidence/v2.json (registry) or v2-receipts.json
 *   pnpm v2 stock-demo --target <t>    the demo sender's certificates for the Try it buttons
 *   pnpm v2 status
 *
 * <t> is registry (default) or receipts. Accounts come from MENTARI_ACCOUNTS by the roles in config/app.json.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { deriveUnifiedAccount, resolveSignBytesVersion, type UnifiedAccount } from "@qorechain/sdk";
import { MsgExecuteContract } from "cosmjs-types/cosmwasm/wasm/v1/tx";
import { createPublicClient, createWalletClient, defineChain, getAddress, http, type Abi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { accountsPath, readAccountsFile } from "./src/accounts.js";
import { deploy, loadArtifact, revertName } from "./src/chain.js";
import { describeRevert } from "./src/revert.js";
import { loadAppConfig } from "./src/config.js";
import { hybridTx } from "./src/hybrid-tx.js";
import { restLane, type Submitted } from "./src/lane.js";
import { attestMessage, loadMeterConfig, registerMessage, signMessage, simulatedWh } from "./src/meter.js";
import { crossVmCallMsg } from "./src/native-entry.js";
import { actorFrom, feeForGas, type Actor } from "./src/native.js";
import { indexOf } from "./src/session.js";
import { signV2Text, type V2Signer } from "./src/v2-sign.js";
import { evidenceFile, loadV2Config, registryRefusal, saveV2Config, smartQuery, targetFrom, type V2Target } from "./src/v2.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const app = loadAppConfig() as ReturnType<typeof loadAppConfig> & { native: { receiptsBook: string } };
const meters = loadMeterConfig();
const cfg = loadV2Config();
const REST = app.network.rest;
const lane = restLane({ rest: REST, denom: "uqor", waitMs: 120_000, pollMs: 2_000 });
const chain = defineChain({
  id: app.network.evmChainId,
  name: app.network.chainId,
  nativeCurrency: { name: app.network.symbol, symbol: app.network.symbol, decimals: app.network.evmDecimals },
  rpcUrls: { default: { http: [app.network.evmRpc] } },
});
const pub = createPublicClient({ chain, transport: http() });
const [cmd, ...rest] = process.argv.slice(2);
const target: V2Target = targetFrom(rest);
const dep = cfg.deployments[target];
const art = loadArtifact(target === "registry" ? "MentariV2" : "MentariV2Receipts");
const abi = art.abi as Abi;

const { mnemonic } = readAccountsFile(accountsPath(process.env, ROOT));
const account = (role: string): Promise<UnifiedAccount> => deriveUnifiedAccount(mnemonic, indexOf(app, role));
const signer = (a: UnifiedAccount): V2Signer => ({ cosmos: a.cosmos, privateKey: a.privateKey as Hex, pqSecretKey: a.pqc.secretKey, pqPublicKey: a.pqc.publicKey });

function contract(): Address {
  if (!dep.address) throw new Error(`config/v2.json deployments.${target} has no address yet`);
  return getAddress(dep.address);
}
const read = <T>(functionName: string, args: readonly unknown[] = []): Promise<T> =>
  pub.readContract({ address: contract(), abi, functionName, args } as never) as Promise<T>;

let relayer: Actor | undefined;
async function relay(): Promise<Actor> {
  if (!relayer) {
    const version = await resolveSignBytesVersion({ chainId: app.network.chainId, rest: REST });
    relayer = actorFrom("funder and deployer", await account("funder and deployer"), app.network.chainId, version);
  }
  return relayer;
}

/** One MsgCrossVMCall into the deployment from the deployer, hybrid-signed. Returns the chain's verdict. */
async function call(functionName: string, args: readonly unknown[], gas: number): Promise<Submitted> {
  const actor = await relay();
  if ((await lane.window(actor.cosmos)).live) throw new Error("the deployer has a live EVM window; close it first");
  const acct = await lane.account(actor.cosmos);
  if (!acct) throw new Error("deployer has no account");
  const msg = crossVmCallMsg(actor.cosmos, contract(), abi, functionName, args);
  const fee = feeForGas({ denom: "uqor", gasPriceUqor: "0.15" }, BigInt(gas));
  return lane.submit(actor.sign({ messages: [msg], fee, ...acct, classical: false }));
}

const show = (r: Submitted) => `tx ${r.hash} ${r.stage} code ${r.code}${r.codespace ? `/${r.codespace}` : ""} height ${r.height} gas ${r.gasUsed}`;

async function chainDay(): Promise<number> {
  return Math.floor(Number((await pub.getBlock()).timestamp) / 86_400);
}

async function windowWallet() {
  const deployer = await account("funder and deployer");
  if (!(await lane.window(deployer.cosmos)).live) throw new Error("open the deployer's window first: pnpm native window deploy");
  return { deployer, wallet: createWalletClient({ chain, transport: http(), account: privateKeyToAccount(deployer.privateKey as Hex) }) };
}

async function cmdDeployGuard(): Promise<void> {
  if (cfg.guard) throw new Error(`config/v2.json already has a guard at ${cfg.guard}`);
  const { deployer, wallet } = await windowWallet();
  const guardArt = loadArtifact("QoreChainHybridHolderGuard");
  const d = await deploy(pub, wallet, guardArt, [getAddress(deployer.evm)]);
  console.log(`deployed QoreChainHybridHolderGuard at ${d.address} (block ${d.block}): ${d.tx}`);
  const tx = await wallet.writeContract({ address: d.address, abi: guardArt.abi, functionName: "renounceOwnership", args: [], chain } as never);
  const rc = await pub.waitForTransactionReceipt({ hash: tx });
  const owner = await pub.readContract({ address: d.address, abi: guardArt.abi, functionName: "owner", args: [] } as never);
  console.log(`renounceOwnership: ${tx} (${rc.status}); owner now ${String(owner)}`);
  if (rc.status !== "success" || String(owner) !== "0x0000000000000000000000000000000000000000") throw new Error("the guard still has an owner");
  cfg.guard = d.address;
  saveV2Config(cfg);
}

async function cmdDeploy(): Promise<void> {
  if (dep.address) throw new Error(`config/v2.json deployments.${target} already at ${dep.address}`);
  if (!cfg.guard) throw new Error("deploy the guard first: pnpm v2 deploy-guard");
  const registrar = await account("registrar");
  const { wallet } = await windowWallet();
  const d = await deploy(pub, wallet, art, [getAddress(registrar.evm), getAddress(cfg.guard), cfg.nativeChainId, dep.target, meters.maxSunHoursX10]);
  dep.address = d.address;
  dep.deployBlock = Number(d.block);
  saveV2Config(cfg);
  console.log(`deployed ${target} MentariV2 at ${d.address} (block ${d.block}): ${d.tx}`);
}

async function cmdRegister(): Promise<void> {
  const registrar = await account("registrar");
  const producer = await account("producer");
  for (const s of meters.systems) {
    const meter = await account(`meter ${s.label}`);
    const known = await read("system", [s.id]).then(() => true, () => false);
    if (known) {
      console.log(`system ${s.id} already registered`);
      continue;
    }
    const nonce = await read<bigint>("nonce");
    const sys = { id: s.id, meter: meter.evm, producer: producer.evm, capacityW: s.capacityW, firstDay: cfg.firstDay };
    const sig = signMessage(registrar.pqc.secretKey, registerMessage(app.network.evmChainId, contract(), nonce, sys));
    const r = await call("registerSystem", [s.id, getAddress(meter.evm), getAddress(producer.evm), s.capacityW, cfg.firstDay, sig], cfg.gas.register);
    console.log(`register ${s.id}: ${show(r)} ${r.code ? r.log.slice(0, 300) : ""}`);
    if (r.code !== 0) throw new Error("registration failed");
  }
}

async function cmdAttest(): Promise<void> {
  const today = await chainDay();
  for (const s of meters.systems) {
    const meter = await account(`meter ${s.label}`);
    for (let day = cfg.firstDay; day < today; day++) {
      if (await read<boolean>("attested", [s.id, day])) continue;
      const wh = simulatedWh(meters, s, day);
      const sig = signMessage(meter.pqc.secretKey, attestMessage(app.network.evmChainId, contract(), s.id, day, wh));
      const r = await call("attest", [s.id, day, BigInt(wh), sig], cfg.gas.attest);
      console.log(`attest ${s.id}/${day} ${wh} Wh: ${show(r)} ${r.code ? r.log.slice(0, 300) : ""}`);
      if (r.code !== 0) throw new Error("attest failed");
    }
  }
}

type Expect = "accepted" | "refused on the Native lane" | "refused on the EVM lane";
interface Step {
  name: string;
  question: string;
  expect: Expect;
  function: string;
  args: Record<string, string | number>;
  signed_text: string | null;
  cosmos_tx: string;
  stage: string;
  code: number;
  codespace: string;
  log: string;
  height: number | null;
  gas_used: number | null;
  accepted: boolean;
  native_refusal: string | null;
  /** Where the registry's words were read: the transaction's log, or a simulation of the same call. */
  refusal_source: "log" | "simulation" | null;
  evm_refusal: string | null;
  as_expected: boolean;
  state: { name: string; before: string; after: string }[];
}

interface Vin {
  system: number;
  day: number;
  minted: number;
  retired: number;
}

async function vintageOf(system: number, day: number): Promise<Vin> {
  const v = await read<{ minted: bigint; retired: bigint }>("vintage", [system, day]);
  return { system, day, minted: Number(v.minted), retired: Number(v.retired) };
}

async function snapshot(holder: Address, v: { system: number; day: number }): Promise<Record<string, string>> {
  const evmV = await vintageOf(v.system, v.day);
  const out: Record<string, string> = {
    [`balanceOf(${holder})`]: String(await read<bigint>("balanceOf", [holder])),
    "retired()": String(await read<bigint>("retired")),
    "retirementsCount()": String(await read<bigint>("retirementsCount")),
    [`vintage ${v.system}/${v.day} retired (EVM)`]: String(evmV.retired),
  };
  if (target === "registry") {
    const t = await smartQuery<{ retired: number; retirements: number }>(REST, dep.target, { totals: {} });
    out["registry totals.retired"] = String(t.retired);
    out["registry totals.retirements"] = String(t.retirements);
  } else {
    out["receipts book count"] = String((await smartQuery<{ count: number }>(REST, dep.target, { count: {} })).count);
  }
  return out;
}

/** A retire claim for `who`, signed with QoreSign over the contract's own text; the bytes are checked against it. */
async function signedRetire(who: UnifiedAccount, v: { system: number; day: number }, wh: number, signWith?: UnifiedAccount) {
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 900);
  const claim = { holder: getAddress(who.evm), system: v.system, day: v.day, wh: BigInt(wh), deadline };
  const text = await read<string>("retireText", [claim, cfg.proofs.memo]);
  const bytes = await read<Hex>("retireMessage", [claim, cfg.proofs.memo]);
  const by = signWith ?? who;
  return { claim, text, sig: signV2Text(cfg.nativeChainId, signer(by), text, by === who ? bytes : undefined) };
}

async function step(
  name: string,
  question: string,
  expect: Expect,
  holder: Address,
  v: { system: number; day: number },
  send: () => Promise<{ r: Submitted; fn: string; args: Record<string, string | number>; text?: string; simulate?: readonly unknown[] }>,
): Promise<Step> {
  const before = await snapshot(holder, v);
  const { r, fn, args, text, simulate } = await send();
  const after = await snapshot(holder, v);
  const accepted = r.stage === "block" && r.code === 0;
  // A failed MsgCrossVMCall's log says only "EVM contract execution failed" (case J2), so the registry's own words
  // usually come from simulating the same call: BridgeCallFailed carries the bridge's Error(string), which quotes them.
  let native = accepted ? null : registryRefusal(r.log);
  let source: Step["refusal_source"] = native ? "log" : null;
  let evm: string | null = null;
  if (!accepted && simulate) {
    const deployer = await account("funder and deployer");
    const err = await pub
      .simulateContract({ address: contract(), abi, functionName: fn, args: simulate, account: getAddress(deployer.evm) } as never)
      .then(() => undefined, (e: unknown) => e ?? new Error("reverted"));
    if (err === undefined) evm = "would succeed now";
    else {
      if (!native) {
        native = registryRefusal(describeRevert(err) ?? "");
        if (native) source = "simulation";
      }
      evm = native ? null : (revertName(err) ?? "reverted");
    }
  }
  const asExpected = expect === "accepted" ? accepted : expect === "refused on the Native lane" ? !accepted && native !== null : !accepted && native === null;
  console.log(`${name}: ${show(r)} ${accepted ? "" : `| ${native ?? evm ?? r.log.slice(0, 160)}`} | as expected: ${asExpected}`);
  return {
    name,
    question,
    expect,
    function: fn,
    args,
    signed_text: text ?? null,
    cosmos_tx: r.hash,
    stage: r.stage,
    code: r.code,
    codespace: r.codespace,
    log: r.log.length > 600 ? `${r.log.slice(0, 600)}…` : r.log,
    height: r.height,
    gas_used: r.gasUsed,
    accepted,
    native_refusal: native,
    refusal_source: source,
    evm_refusal: evm,
    as_expected: asExpected,
    state: Object.keys(before).map((k) => ({ name: k, before: before[k]!, after: after[k]! })),
  };
}

async function oldestWithRoom(wh: number): Promise<Vin> {
  const today = await chainDay();
  for (let day = cfg.firstDay; day < today; day++) {
    const v = await vintageOf(1, day);
    if (v.minted - v.retired >= wh) return v;
  }
  throw new Error("no vintage of system 1 has room for the proofs; run pnpm v2 attest");
}

async function cmdProve(): Promise<void> {
  const producer = await account("producer");
  const buyer = await account("buyer");
  const holder = getAddress(buyer.evm);
  const steps: Step[] = [];
  const v = await oldestWithRoom(cfg.proofs.retireWh * 2);
  const room = v.minted - v.retired;
  const have = Number(await read<bigint>("balanceOf", [holder]));
  const need = room + 1 + cfg.proofs.retireWh;
  if (have < need) {
    const wh = BigInt(Math.max(cfg.proofs.stockWh, need - have));
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 900);
    const args = [getAddress(producer.evm), holder, wh, deadline] as const;
    const text = await read<string>("transferText", [...args]);
    const sig = signV2Text(cfg.nativeChainId, signer(producer), text, await read<Hex>("transferMessage", [...args]));
    steps.push(
      await step("transfer", "The producer's ML-DSA-87 key signs the transfer in QoreSign's message format; the deployer only relays it.", "accepted", holder, v, async () => ({
        r: await call("transfer", [...args, sig], cfg.gas.transfer),
        fn: "transfer",
        args: { from: producer.evm, to: buyer.evm, wh: Number(wh) },
        text,
      })),
    );
  }

  const where = target === "registry" ? "recorded by Mentari's own Native registry" : "written as a note to the shared qday-receipts book";
  const ok = await signedRetire(buyer, v, cfg.proofs.retireWh);
  steps.push(
    await step("retire", `Retire ${cfg.proofs.retireWh} Wh against vintage ${v.system}/${v.day}: burned on the EVM lane and ${where} in the same transaction.`, "accepted", holder, v, async () => ({
      r: await call("retire", [ok.claim, cfg.proofs.memo, ok.sig], cfg.gas.retire),
      fn: "retire",
      args: { holder, system: v.system, day: v.day, wh: cfg.proofs.retireWh },
      text: ok.text,
    })),
  );

  const now = await vintageOf(v.system, v.day);
  const left = now.minted - now.retired;
  const over = await signedRetire(buyer, v, left + 1);
  const overWho = target === "registry" ? "so only the Native registry can refuse" : "and the book only records, so MentariV2Receipts refuses it on the EVM lane";
  steps.push(
    await step("over-retire", `Retire ${left + 1} Wh against vintage ${v.system}/${v.day}, which has ${left} Wh left. The buyer holds enough certificates, ${overWho}.`, target === "registry" ? "refused on the Native lane" : "refused on the EVM lane", holder, v, async () => ({
      r: await call("retire", [over.claim, cfg.proofs.memo, over.sig], cfg.gas.retire),
      fn: "retire",
      args: { holder, system: v.system, day: v.day, wh: left + 1 },
      text: over.text,
      simulate: [over.claim, cfg.proofs.memo, over.sig],
    })),
  );

  const forged = await signedRetire(buyer, v, 1, producer);
  steps.push(
    await step("forged", "A claim for the buyer's certificates signed with the producer's ML-DSA-87 key: valid ML-DSA-87, wrong key. pqcVerify against the buyer's registered key refuses it.", "refused on the EVM lane", holder, v, async () => ({
      r: await call("retire", [forged.claim, cfg.proofs.memo, forged.sig], cfg.gas.retire),
      fn: "retire",
      args: { holder, system: v.system, day: v.day, wh: 1, signed_by: producer.evm },
      text: forged.text,
      simulate: [forged.claim, cfg.proofs.memo, forged.sig],
    })),
  );

  if (target === "registry") {
    const deployer = await account("funder and deployer");
    const next = Number(await read<bigint>("retirementsCount")) + 1;
    const direct = { retire: { retirement_id: next, system: v.system, day: v.day, wh: 1, holder: holder.toLowerCase() } };
    steps.push(
      await step("direct-write", "The deployer, which instantiated the registry, sends a retirement straight to it with MsgExecuteContract. Only MentariV2 may write.", "refused on the Native lane", holder, v, async () => {
        const msg = {
          typeUrl: "/cosmwasm.wasm.v1.MsgExecuteContract",
          value: MsgExecuteContract.fromPartial({ sender: deployer.cosmos, contract: dep.target, msg: Buffer.from(JSON.stringify(direct)), funds: [] }),
        };
        const env = { chainId: app.network.chainId, rest: REST, gasPrice: 0.15, lane };
        const r = await hybridTx(env, deployer, [msg], { send: true, label: "direct-write", gas: 1_500_000n });
        return { r: r!, fn: "mentari-registry retire (MsgExecuteContract)", args: { sender: deployer.cosmos, system: v.system, day: v.day, wh: 1 } };
      }),
    );
  }

  const file = evidenceFile(target);
  const evidence = {
    _comment: `Mentari v2 (${target}) proof transactions (decision 0047), written by pnpm v2 prove. Each was sent from the Native lane as one hybrid-signed MsgCrossVMCall with no EVM window open; holders sign QoreSign-format messages.`,
    target,
    chainId: app.network.chainId,
    writtenAt: new Date().toISOString(),
    mentariV2: dep.address,
    nativeTarget: dep.target,
    guard: cfg.guard,
    registry: target === "registry" ? cfg.registry : "",
    registryCodeSha256: target === "registry" ? cfg.registryCodeSha256 : "",
    proposals: cfg.proposals,
    vintage: { system: v.system, day: v.day },
    steps,
    all_as_expected: steps.every((s) => s.as_expected),
  };
  writeFileSync(fileURLToPath(new URL(`../evidence/${file}`, import.meta.url)), `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(`wrote evidence/${file}: ${steps.length} steps, all as expected: ${evidence.all_as_expected}`);
  if (!evidence.all_as_expected) process.exitCode = 1;
}

/** Give the demo sender (account 7) certificates for the v2 buttons: one transfer signed by the producer's key. */
async function cmdStockDemo(): Promise<void> {
  const producer = await account("producer");
  const demo = await account("demo sender");
  const to = getAddress(demo.evm);
  const have = Number(await read<bigint>("balanceOf", [to]));
  if (have >= cfg.demo.stockWh) {
    console.log(`demo sender already holds ${have} Wh`);
    return;
  }
  const wh = BigInt(cfg.demo.stockWh - have);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 900);
  const args = [getAddress(producer.evm), to, wh, deadline] as const;
  const text = await read<string>("transferText", [...args]);
  const sig = signV2Text(cfg.nativeChainId, signer(producer), text, await read<Hex>("transferMessage", [...args]));
  const r = await call("transfer", [...args, sig], cfg.gas.transfer);
  console.log(`stock-demo ${wh} Wh to ${to}: ${show(r)} ${r.code ? r.log.slice(0, 300) : ""}`);
  if (r.code !== 0) throw new Error("transfer failed");
}

async function cmdStatus(): Promise<void> {
  console.log(`guard ${cfg.guard || "(not deployed)"}`);
  for (const t of ["registry", "receipts"] as const) {
    const d = cfg.deployments[t];
    if (!d.address) {
      console.log(`${t}: not deployed (target ${d.target})`);
      continue;
    }
    const a = loadArtifact(t === "registry" ? "MentariV2" : "MentariV2Receipts").abi as Abi;
    const [minted, retired, supply] = (await pub.readContract({ address: getAddress(d.address), abi: a, functionName: "totals", args: [] } as never)) as [bigint, bigint, bigint];
    console.log(`${t}: ${d.address} minted ${minted}, retired ${retired}, supply ${supply} → ${d.target}`);
  }
  console.log(`registry config: ${JSON.stringify(await smartQuery(REST, cfg.registry, { config: {} }).catch((e: Error) => e.message))}`);
}

const commands: Record<string, () => Promise<void>> = {
  "deploy-guard": cmdDeployGuard,
  deploy: cmdDeploy,
  register: cmdRegister,
  attest: cmdAttest,
  prove: cmdProve,
  "stock-demo": cmdStockDemo,
  status: cmdStatus,
};

const run = commands[cmd ?? ""];
if (!run) {
  console.error(`usage: pnpm v2 ${Object.keys(commands).join(" | ")} [--target registry|receipts]`);
  process.exitCode = 2;
} else {
  run().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
