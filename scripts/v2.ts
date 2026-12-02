/**
 * Mentari v2 on the testnet (decision 0047): deploy MentariV2, register the systems, attest their days and record the
 * proof transactions in evidence/v2.json. Every call after the deploy is one hybrid-signed Native-lane MsgCrossVMCall
 * from the deployer, with no EVM window; the signatures inside (registrar, meter, producer, buyer) are ML-DSA-87.
 *
 *   pnpm v2 deploy      needs the deployer's EVM window open (pnpm native window deploy); close it right after
 *   pnpm v2 register    register systems A to C, first day config/v2.json firstDay
 *   pnpm v2 attest      attest every finished day since firstDay that v2 has not seen
 *   pnpm v2 prove       transfer to the buyer, retire, over-retire a vintage (Native refusal), over-spend (EVM refusal)
 *   pnpm v2 stock-demo  give the demo sender config/v2.json demo.stockWh for the Try it buttons
 *   pnpm v2 status
 *
 * Accounts come from MENTARI_ACCOUNTS by the roles in config/app.json. Prints public data only.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { deriveUnifiedAccount, resolveSignBytesVersion, type UnifiedAccount } from "@qorechain/sdk";
import { createPublicClient, createWalletClient, defineChain, getAddress, http, type Abi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { accountsPath, readAccountsFile } from "./src/accounts.js";
import { deploy, loadArtifact } from "./src/chain.js";
import { loadAppConfig } from "./src/config.js";
import { MsgExecuteContract } from "cosmjs-types/cosmwasm/wasm/v1/tx";
import { hybridTx } from "./src/hybrid-tx.js";
import { restLane, type Submitted } from "./src/lane.js";
import { attestMessage, loadMeterConfig, registerMessage, signMessage, simulatedWh } from "./src/meter.js";
import { crossVmCallMsg } from "./src/native-entry.js";
import { actorFrom, feeForGas, type Actor } from "./src/native.js";
import { indexOf } from "./src/session.js";
import { loadV2Config, pickVintage, registryRefusal, registryTotals, saveV2Config, smartQuery, vintage, type VintageState } from "./src/v2.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const EVIDENCE = fileURLToPath(new URL("../evidence/v2.json", import.meta.url));
const app = loadAppConfig();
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
const art = loadArtifact("MentariV2");
const abi = art.abi as Abi;

const { mnemonic } = readAccountsFile(accountsPath(process.env, ROOT));
const account = (role: string): Promise<UnifiedAccount> => deriveUnifiedAccount(mnemonic, indexOf(app, role));

const read = <T>(functionName: string, args: readonly unknown[] = []): Promise<T> =>
  pub.readContract({ address: getAddress(cfg.mentariV2), abi, functionName, args } as never) as Promise<T>;

let relayer: Actor | undefined;
async function relay(): Promise<Actor> {
  if (!relayer) {
    const version = await resolveSignBytesVersion({ chainId: app.network.chainId, rest: REST });
    relayer = actorFrom("funder and deployer", await account("funder and deployer"), app.network.chainId, version);
  }
  return relayer;
}

/** One MsgCrossVMCall into MentariV2 from the deployer, hybrid-signed. Returns the chain's verdict. */
async function call(functionName: string, args: readonly unknown[], gas: number): Promise<Submitted> {
  const actor = await relay();
  if ((await lane.window(actor.cosmos)).live) throw new Error("the deployer has a live EVM window; close it first");
  const acct = await lane.account(actor.cosmos);
  if (!acct) throw new Error("deployer has no account");
  const msg = crossVmCallMsg(actor.cosmos, getAddress(cfg.mentariV2), abi, functionName, args);
  const fee = feeForGas({ denom: "uqor", gasPriceUqor: "0.15" }, BigInt(gas));
  return lane.submit(actor.sign({ messages: [msg], fee, ...acct, classical: false }));
}

const show = (r: Submitted) =>
  `tx ${r.hash} ${r.stage} code ${r.code}${r.codespace ? `/${r.codespace}` : ""} height ${r.height} gas ${r.gasUsed}`;

async function chainDay(): Promise<number> {
  const b = await pub.getBlock();
  return Math.floor(Number(b.timestamp) / 86_400);
}

async function cmdDeploy(): Promise<void> {
  if (cfg.mentariV2) throw new Error(`config/v2.json already has MentariV2 at ${cfg.mentariV2}`);
  const deployer = await account("funder and deployer");
  const registrar = await account("registrar");
  if (!(await lane.window(deployer.cosmos)).live) throw new Error("open the deployer's window first: pnpm native window deploy");
  const wallet = createWalletClient({ chain, transport: http(), account: privateKeyToAccount(deployer.privateKey as Hex) });
  const d = await deploy(pub, wallet, art, [getAddress(registrar.evm), cfg.registry, meters.maxSunHoursX10]);
  cfg.mentariV2 = d.address;
  cfg.deployBlock = Number(d.block);
  saveV2Config(cfg);
  console.log(`deployed MentariV2 at ${d.address} (block ${d.block}): ${d.tx}`);
  console.log("now close the window: pnpm native close 'funder and deployer'");
}

async function cmdRegister(): Promise<void> {
  const registrar = await account("registrar");
  const producer = await account("producer");
  for (const s of meters.systems) {
    const meter = await account(`meter ${s.label}`);
    try {
      await read("system", [s.id]);
      console.log(`system ${s.id} already registered`);
      continue;
    } catch {
      /* not registered yet */
    }
    const nonce = await read<bigint>("nonce");
    const sys = { id: s.id, meter: meter.evm, producer: producer.evm, capacityW: s.capacityW, firstDay: cfg.firstDay };
    const sig = signMessage(registrar.pqc.secretKey, registerMessage(app.network.evmChainId, cfg.mentariV2, nonce, sys));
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
      const sig = signMessage(meter.pqc.secretKey, attestMessage(app.network.evmChainId, cfg.mentariV2, s.id, day, wh));
      const r = await call("attest", [s.id, day, BigInt(wh), sig], cfg.gas.attest);
      console.log(`attest ${s.id}/${day} ${wh} Wh: ${show(r)} ${r.code ? r.log.slice(0, 300) : ""}`);
      if (r.code !== 0) throw new Error("attest failed");
    }
  }
}

interface Step {
  name: string;
  question: string;
  expect: "accepted" | "refused on the Native lane" | "refused on the EVM lane";
  function: string;
  args: Record<string, string | number>;
  cosmos_tx: string;
  stage: string;
  code: number;
  codespace: string;
  log: string;
  height: number | null;
  gas_used: number | null;
  accepted: boolean;
  native_refusal: string | null;
  as_expected: boolean;
  state: { name: string; before: string; after: string }[];
}

async function snapshot(holder: Address, v: { system: number; day: number }) {
  const t = await registryTotals(REST, cfg.registry);
  const vin = await vintage(REST, cfg.registry, v.system, v.day);
  return {
    [`MentariV2.balanceOf(${holder})`]: String(await read<bigint>("balanceOf", [holder])),
    "MentariV2.retired()": String(await read<bigint>("retired")),
    "MentariV2.retirementsCount()": String(await read<bigint>("retirementsCount")),
    [`registry vintage ${v.system}/${v.day} retired`]: String(vin.retired),
    "registry totals.retired": String(t.retired),
    "registry totals.retirements": String(t.retirements),
  };
}

async function signedRetire(buyer: UnifiedAccount, v: { system: number; day: number }, wh: number) {
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 900);
  const claim = { holder: getAddress(buyer.evm), system: v.system, day: v.day, wh: BigInt(wh), deadline };
  const message = await read<Hex>("retireMessage", [claim, cfg.proofs.memo]);
  const sig = signMessage(buyer.pqc.secretKey, Buffer.from(message.slice(2), "hex"));
  return { claim, sig };
}

async function step(
  name: string,
  question: string,
  expect: Step["expect"],
  holder: Address,
  v: { system: number; day: number },
  send: () => Promise<{ r: Submitted; fn: string; args: Record<string, string | number> }>,
): Promise<Step> {
  const before = await snapshot(holder, v);
  const { r, fn, args } = await send();
  const after = await snapshot(holder, v);
  const accepted = r.stage === "block" && r.code === 0;
  const refusal = accepted ? null : registryRefusal(r.log);
  const asExpected =
    expect === "accepted" ? accepted : expect === "refused on the Native lane" ? !accepted && refusal !== null : !accepted && refusal === null;
  console.log(`${name}: ${show(r)} ${accepted ? "" : `| ${refusal ?? r.log.slice(0, 200)}`} | as expected: ${asExpected}`);
  return {
    name,
    question,
    expect,
    function: fn,
    args,
    cosmos_tx: r.hash,
    stage: r.stage,
    code: r.code,
    codespace: r.codespace,
    log: r.log.length > 600 ? `${r.log.slice(0, 600)}…` : r.log,
    height: r.height,
    gas_used: r.gasUsed,
    accepted,
    native_refusal: refusal,
    as_expected: asExpected,
    state: Object.keys(before).map((k) => ({ name: k, before: before[k]!, after: after[k]! })),
  };
}

async function cmdProve(): Promise<void> {
  const producer = await account("producer");
  const buyer = await account("buyer");
  const holder = getAddress(buyer.evm);
  const steps: Step[] = [];
  const { vintages } = await smartQuery<{ vintages: VintageState[] }>(REST, cfg.registry, { vintages: { system: 1, limit: 30 } });
  const v = pickVintage(vintages, cfg.proofs.retireWh * 2);
  if (!v) throw new Error("no vintage of system 1 has room for the proofs; run pnpm v2 attest");

  const have = Number(await read<bigint>("balanceOf", [holder]));
  const need = v.remaining + 1 + cfg.proofs.retireWh;
  if (have < need) {
    const wh = BigInt(Math.max(cfg.proofs.stockWh, need - have));
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 900);
    const message = await read<Hex>("transferMessage", [getAddress(producer.evm), holder, wh, deadline]);
    const sig = signMessage(producer.pqc.secretKey, Buffer.from(message.slice(2), "hex"));
    steps.push(
      await step("transfer", "The producer's ML-DSA-87 signature moves certificates to the buyer; the deployer only relays it.", "accepted", holder, v, async () => ({
        r: await call("transfer", [getAddress(producer.evm), holder, wh, deadline, sig], cfg.gas.transfer),
        fn: "transfer",
        args: { from: producer.evm, to: buyer.evm, wh: Number(wh) },
      })),
    );
  }

  const ok = await signedRetire(buyer, v, cfg.proofs.retireWh);
  steps.push(
    await step("retire", `Retire ${cfg.proofs.retireWh} Wh against vintage ${v.system}/${v.day}: burned on the EVM lane, recorded by the Native registry in the same transaction.`, "accepted", holder, v, async () => ({
      r: await call("retire", [ok.claim, cfg.proofs.memo, ok.sig], cfg.gas.retire),
      fn: "retire",
      args: { holder, system: v.system, day: v.day, wh: cfg.proofs.retireWh },
    })),
  );

  const left = (await vintage(REST, cfg.registry, v.system, v.day)).remaining;
  const over = await signedRetire(buyer, v, left + 1);
  steps.push(
    await step("over-retire", `Retire ${left + 1} Wh against vintage ${v.system}/${v.day}, which has ${left} Wh left. The buyer holds enough certificates, so only the Native registry can refuse.`, "refused on the Native lane", holder, v, async () => ({
      r: await call("retire", [over.claim, cfg.proofs.memo, over.sig], cfg.gas.retire),
      fn: "retire",
      args: { holder, system: v.system, day: v.day, wh: left + 1 },
    })),
  );

  const bal = Number(await read<bigint>("balanceOf", [holder]));
  const spend = await signedRetire(buyer, v, bal + 1);
  steps.push(
    await step("over-spend", `Retire ${bal + 1} Wh while the buyer holds ${bal}: refused by MentariV2 before the bridge call.`, "refused on the EVM lane", holder, v, async () => ({
      r: await call("retire", [spend.claim, cfg.proofs.memo, spend.sig], cfg.gas.retire),
      fn: "retire",
      args: { holder, system: v.system, day: v.day, wh: bal + 1 },
    })),
  );

  const deployer = await account("funder and deployer");
  const next = Number(await read<bigint>("retirementsCount")) + 1;
  const direct = { retire: { retirement_id: next, system: v.system, day: v.day, wh: 1, holder: holder.toLowerCase() } };
  steps.push(
    await step("direct-write", "The deployer, which instantiated the registry, sends a retirement straight to it with MsgExecuteContract. Only MentariV2 may write.", "refused on the Native lane", holder, v, async () => {
      const msg = {
        typeUrl: "/cosmwasm.wasm.v1.MsgExecuteContract",
        value: MsgExecuteContract.fromPartial({ sender: deployer.cosmos, contract: cfg.registry, msg: Buffer.from(JSON.stringify(direct)), funds: [] }),
      };
      const env = { chainId: app.network.chainId, rest: REST, gasPrice: 0.15, lane };
      const r = await hybridTx(env, deployer, [msg], { send: true, label: "direct-write", gas: 400_000n });
      return { r: r!, fn: "mentari-registry retire (MsgExecuteContract)", args: { sender: deployer.cosmos, system: v.system, day: v.day, wh: 1 } };
    }),
  );

  const evidence = {
    _comment: "Mentari v2 proof transactions (decision 0047), written by pnpm v2 prove. Each was sent from the Native lane as one hybrid-signed MsgCrossVMCall with no EVM window open.",
    chainId: app.network.chainId,
    writtenAt: new Date().toISOString(),
    mentariV2: cfg.mentariV2,
    registry: cfg.registry,
    registryCodeSha256: cfg.registryCodeSha256,
    proposals: cfg.proposals,
    vintage: { system: v.system, day: v.day },
    steps,
    all_as_expected: steps.every((s) => s.as_expected),
  };
  writeFileSync(EVIDENCE, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(`wrote evidence/v2.json: ${steps.length} steps, all as expected: ${evidence.all_as_expected}`);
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
  const message = await read<Hex>("transferMessage", [getAddress(producer.evm), to, wh, deadline]);
  const sig = signMessage(producer.pqc.secretKey, Buffer.from(message.slice(2), "hex"));
  const r = await call("transfer", [getAddress(producer.evm), to, wh, deadline, sig], cfg.gas.transfer);
  console.log(`stock-demo ${wh} Wh to ${to}: ${show(r)} ${r.code ? r.log.slice(0, 300) : ""}`);
  if (r.code !== 0) throw new Error("transfer failed");
}

async function cmdStatus(): Promise<void> {
  console.log(`MentariV2 ${cfg.mentariV2 || "(not deployed)"}  registry ${cfg.registry}`);
  if (cfg.mentariV2) {
    const [minted, retired, supply] = await read<[bigint, bigint, bigint]>("totals");
    console.log(`v2 totals: minted ${minted}, retired ${retired}, supply ${supply}, retirements ${await read<bigint>("retirementsCount")}`);
  }
  console.log(`registry totals: ${JSON.stringify(await registryTotals(REST, cfg.registry).catch((e: Error) => e.message))}`);
  console.log(`registry config: ${JSON.stringify(await smartQuery(REST, cfg.registry, { config: {} }).catch((e: Error) => e.message))}`);
}

const commands: Record<string, () => Promise<void>> = {
  deploy: cmdDeploy,
  register: cmdRegister,
  attest: cmdAttest,
  prove: cmdProve,
  "stock-demo": cmdStockDemo,
  status: cmdStatus,
};

const run = commands[process.argv[2] ?? ""];
if (!run) {
  console.error(`usage: pnpm v2 ${Object.keys(commands).join(" | ")}`);
  process.exitCode = 2;
} else {
  run().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
