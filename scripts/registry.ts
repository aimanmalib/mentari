/**
 * Mentari v2 Native registry: address, governance proposals, instantiation and binding (decision 0046).
 *
 *   pnpm registry predict                      checksum of native/artifacts/mentari_registry.wasm and the address
 *   pnpm registry propose-store [--send]       the store proposal (expedited); without --send: simulate only
 *   pnpm registry propose-allowlist <store#> [--send]
 *   pnpm registry instantiate                  once the code is on chain: instantiate2, no admin, unbound
 *   pnpm registry bind <0xMentariV2>           bind the controller, once
 *   pnpm registry status [store#] [allow#]
 *   pnpm registry watch <store#> <allow#>      poll; instantiate as soon as the code is stored
 *   pnpm registry take-funds <QOR> <file> [--send]   from the coordinator's testnet funding account to the deployer
 *
 * Signs with the deployer (account 0) from MENTARI_ACCOUNTS, hybrid (secp256k1 + ML-DSA-87). Prints no key material.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  EthNativeSigner,
  deriveUnifiedAccount,
  qorechainRegistry,
  qorechainTypes,
  resolveSignBytesVersion,
  type UnifiedAccount,
} from "@qorechain/sdk";
import { MsgCancelProposal, MsgSubmitProposal } from "cosmjs-types/cosmos/gov/v1/tx";
import { MsgExecuteContract, MsgInstantiateContract2 } from "cosmjs-types/cosmwasm/wasm/v1/tx";
import { accountsPath, readAccountsFile } from "./src/accounts.js";
import { loadAppConfig } from "./src/config.js";
import { restLane, type Submitted } from "./src/lane.js";
import {
  ALLOWLIST_TITLE,
  LABEL,
  SALT,
  STORE_TITLE,
  allowlistSummary,
  allowlistUpdate,
  evmToNative,
  instantiate2Address,
  paramsDiff,
  sha256,
  storeMessages,
  storeSummary,
  type LiveCrossVmParams,
} from "./src/registry.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const WASM = fileURLToPath(new URL("../native/artifacts/mentari_registry.wasm", import.meta.url));
const REPO = "https://github.com/aimanmalib/mentari";
const IMAGE = "cosmwasm/optimizer:0.16.1";
const GAS_PRICE = 0.15;

const app = loadAppConfig() as ReturnType<typeof loadAppConfig> & { nativeLane: { waitSeconds: number; pollSeconds: number } };
const REST = app.network.rest;
const lane = restLane({ rest: REST, denom: "uqor", waitMs: 120_000, pollMs: 2_000 });

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${REST}${path}`);
  const body = (await res.json()) as T & { message?: string };
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${body.message ?? ""}`);
  return body;
}

const registry = () =>
  qorechainRegistry([
    ["/cosmos.gov.v1.MsgSubmitProposal", MsgSubmitProposal],
    ["/cosmos.gov.v1.MsgCancelProposal", MsgCancelProposal],
    ["/cosmwasm.wasm.v1.MsgInstantiateContract2", MsgInstantiateContract2],
    ["/cosmwasm.wasm.v1.MsgExecuteContract", MsgExecuteContract],
  ] as never);

async function deployer(): Promise<UnifiedAccount> {
  const file = readAccountsFile(accountsPath(process.env, ROOT));
  return deriveUnifiedAccount(file.mnemonic, 0);
}

type Msg = { typeUrl: string; value: unknown };

/** Sign hybrid with the account's keys; simulate for gas, then (with send) broadcast and wait for the block. */
async function sendTx(acc: UnifiedAccount, messages: Msg[], send: boolean, label: string): Promise<Submitted | undefined> {
  const version = await resolveSignBytesVersion({ chainId: app.network.chainId, rest: REST });
  const signer = new EthNativeSigner(acc, { signMode: "hybrid", signBytesVersion: version, registry: registry() } as never);
  const seq = await lane.account(acc.cosmos);
  if (!seq) throw new Error(`${acc.cosmos} has no account on chain`);
  const sign = (gas: bigint) =>
    signer.sign({
      chainId: app.network.chainId,
      messages: messages as never,
      fee: { amount: [{ denom: "uqor", amount: String(Math.ceil(Number(gas) * GAS_PRICE)) }], gas: gas.toString() },
      accountNumber: seq.accountNumber,
      sequence: seq.sequence,
    }).txRawBytes;
  const sim = await fetch(`${REST}/cosmos/tx/v1beta1/simulate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ tx_bytes: Buffer.from(sign(30_000_000n)).toString("base64") }),
  });
  const simBody = (await sim.json()) as { gas_info?: { gas_used: string }; message?: string };
  if (!simBody.gas_info) throw new Error(`${label}: simulation refused: ${simBody.message ?? JSON.stringify(simBody)}`);
  const used = BigInt(simBody.gas_info.gas_used);
  const gas = (used * 14n) / 10n + 50_000n;
  console.log(`${label}: simulated ${used} gas, limit ${gas}, fee ${Math.ceil(Number(gas) * GAS_PRICE)} uqor`);
  if (!send) return undefined;
  const res = await lane.submit(sign(gas));
  console.log(`${label}: tx ${res.hash} stage ${res.stage} code ${res.code} height ${res.height} ${res.code ? res.log : ""}`);
  if (res.code !== 0) throw new Error(`${label} failed: ${res.log}`);
  return res;
}

async function govAuthority(): Promise<string> {
  const gov = await get<{ account: { base_account?: { address: string }; address?: string } }>(
    "/cosmos/auth/v1beta1/module_accounts/gov",
  );
  const a = gov.account.base_account?.address ?? gov.account.address;
  if (!a) throw new Error("no gov module address");
  return a;
}

function wasmInfo() {
  const wasm = new Uint8Array(readFileSync(WASM));
  const sum = sha256(wasm);
  return { wasm, sum, hex: Buffer.from(sum).toString("hex") };
}

async function predict(creator: string) {
  const { hex, sum, wasm } = wasmInfo();
  const local = instantiate2Address(sum, creator, SALT);
  const q = new URLSearchParams({
    code_hash: hex,
    creator_address: creator,
    salt: Buffer.from(SALT, "utf8").toString("hex"),
  });
  const chain = await get<{ address: string }>(`/cosmwasm/wasm/v1/contract/build_address?${q}`).catch(
    (e: Error) => ({ address: `(chain did not answer: ${e.message})` }),
  );
  return { hex, bytes: wasm.length, local, chain: chain.address };
}

async function codeIdFor(hex: string): Promise<string | undefined> {
  const res = await get<{ code_infos: { code_id: string; data_hash: string }[] }>(
    "/cosmwasm/wasm/v1/code?pagination.reverse=true&pagination.limit=50",
  );
  return res.code_infos.find((c) => c.data_hash.toLowerCase() === hex)?.code_id;
}

async function contractExists(addr: string): Promise<{ code_id: string; admin: string; creator: string } | undefined> {
  const res = await fetch(`${REST}/cosmwasm/wasm/v1/contract/${addr}`);
  if (!res.ok) return undefined;
  return ((await res.json()) as { contract_info: { code_id: string; admin: string; creator: string } }).contract_info;
}

async function proposal(id: string) {
  const p = await get<{ proposal: { status: string; voting_end_time: string; final_tally_result: Record<string, string>; failed_reason?: string; expedited: boolean } }>(
    `/cosmos/gov/v1/proposals/${id}`,
  );
  return p.proposal;
}

async function main(): Promise<void> {
  const [cmd, ...args] = process.argv.slice(2);
  const send = args.includes("--send");
  const expedited = !args.includes("--regular");
  const pos = args.filter((a) => !a.startsWith("--"));
  const acc = await deployer();
  const head = (await import("node:child_process")).execSync("git rev-parse HEAD", { cwd: ROOT }).toString().trim();

  if (cmd === "predict") {
    const p = await predict(acc.cosmos);
    console.log(`wasm      ${p.bytes} bytes, sha256 ${p.hex}`);
    console.log(`creator   ${acc.cosmos}`);
    console.log(`salt      ${SALT}`);
    console.log(`address   ${p.local} (local)`);
    console.log(`address   ${p.chain} (chain build_address)`);
    if (p.local !== p.chain) process.exitCode = 1;
    return;
  }
  if (cmd === "propose-store") {
    const { wasm, hex } = wasmInfo();
    const authority = await govAuthority();
    const params = await get<{ params: { expedited_min_deposit: { denom: string; amount: string }[]; min_deposit: { denom: string; amount: string }[] } }>("/cosmos/gov/v1/params/deposit");
    const deposit = expedited ? params.params.expedited_min_deposit : params.params.min_deposit;
    const summary = storeSummary({ sha256: hex, bytes: wasm.length, repo: REPO, commit: head, image: IMAGE });
    const msg = {
      typeUrl: "/cosmos.gov.v1.MsgSubmitProposal",
      value: MsgSubmitProposal.fromPartial({
        messages: storeMessages(authority, wasm),
        initialDeposit: deposit,
        proposer: acc.cosmos,
        metadata: "",
        title: STORE_TITLE,
        summary,
        expedited,
      }),
    };
    console.log(`title:   ${STORE_TITLE}\nsummary: ${summary}\ndeposit: ${JSON.stringify(deposit)} expedited=${expedited}`);
    await sendTx(acc, [msg], send, "propose-store");
    return;
  }
  if (cmd === "propose-allowlist") {
    const storeId = pos[0];
    if (!storeId) throw new Error("usage: propose-allowlist <store proposal id> [--send]");
    const { hex } = wasmInfo();
    const target = instantiate2Address(sha256(readFileSync(WASM)), acc.cosmos, SALT);
    const authority = await govAuthority();
    const raw = await get<LiveCrossVmParams & { params?: LiveCrossVmParams }>("/qorechain/crossvm/v1/params");
    const live = raw.params ?? raw;
    const update = allowlistUpdate(authority, live, target);
    const diff = paramsDiff(live, update);
    console.log(`code sha256 ${hex}\ntarget cosmwasm:${target}\ndiff:\n  ${diff.join("\n  ")}`);
    if (diff.length !== 1 || !diff[0]!.startsWith("bridge_allowed_targets: added ")) throw new Error("the update changes more than one target");
    const { MsgUpdateParams } = qorechainTypes.crossvm as unknown as { MsgUpdateParams: { fromPartial(x: unknown): unknown; encode(x: unknown): { finish(): Uint8Array } } };
    const value = MsgUpdateParams.encode(MsgUpdateParams.fromPartial(update)).finish();
    const params = await get<{ params: { expedited_min_deposit: { denom: string; amount: string }[] } }>("/cosmos/gov/v1/params/deposit");
    const summary = allowlistSummary(target, storeId);
    const msg = {
      typeUrl: "/cosmos.gov.v1.MsgSubmitProposal",
      value: MsgSubmitProposal.fromPartial({
        messages: [{ typeUrl: "/qorechain.crossvm.v1.MsgUpdateParams", value }],
        initialDeposit: params.params.expedited_min_deposit,
        proposer: acc.cosmos,
        metadata: "",
        title: ALLOWLIST_TITLE,
        summary,
        expedited: true,
      }),
    };
    console.log(`title:   ${ALLOWLIST_TITLE}\nsummary: ${summary}`);
    await sendTx(acc, [msg], send, "propose-allowlist");
    return;
  }
  if (cmd === "instantiate" || cmd === "watch") {
    const { hex, sum } = wasmInfo();
    const target = instantiate2Address(sum, acc.cosmos, SALT);
    for (;;) {
      const existing = await contractExists(target);
      if (existing) {
        console.log(`${new Date().toISOString()} registry ${target} exists: code ${existing.code_id}, admin "${existing.admin}", creator ${existing.creator}`);
        return;
      }
      const codeId = await codeIdFor(hex);
      if (codeId) {
        console.log(`${new Date().toISOString()} code ${codeId} has our checksum; instantiating ${target}`);
        const msg = {
          typeUrl: "/cosmwasm.wasm.v1.MsgInstantiateContract2",
          value: MsgInstantiateContract2.fromPartial({
            sender: acc.cosmos,
            admin: "",
            codeId: BigInt(codeId),
            label: LABEL,
            msg: Buffer.from(JSON.stringify({ controller: null })),
            funds: [],
            salt: Buffer.from(SALT, "utf8"),
            fixMsg: false,
          }),
        };
        await sendTx(acc, [msg], true, "instantiate");
        continue;
      }
      if (cmd === "instantiate") throw new Error(`no stored code with checksum ${hex} yet`);
      const [s, a] = pos;
      const st = s ? await proposal(s) : undefined;
      const al = a ? await proposal(a) : undefined;
      console.log(`${new Date().toISOString()} waiting: store #${s} ${st?.status ?? "?"} (ends ${st?.voting_end_time}), allowlist #${a} ${al?.status ?? "?"} (ends ${al?.voting_end_time})`);
      if (st && /REJECTED|FAILED/.test(st.status)) throw new Error(`store proposal #${s} ${st.status}: ${st.failed_reason ?? ""}`);
      await new Promise((r) => setTimeout(r, 15_000));
    }
  }
  if (cmd === "bind") {
    const evm = pos[0];
    if (!evm) throw new Error("usage: bind <0xMentariV2>");
    const target = instantiate2Address(wasmInfo().sum, acc.cosmos, SALT);
    const msg = {
      typeUrl: "/cosmwasm.wasm.v1.MsgExecuteContract",
      value: MsgExecuteContract.fromPartial({
        sender: acc.cosmos,
        contract: target,
        msg: Buffer.from(JSON.stringify({ bind: { controller: evmToNative(evm) } })),
        funds: [],
      }),
    };
    await sendTx(acc, [msg], send, "bind");
    return;
  }
  if (cmd === "cancel") {
    const id = pos[0];
    if (!id) throw new Error("usage: cancel <proposal id> [--send]");
    const msg = { typeUrl: "/cosmos.gov.v1.MsgCancelProposal", value: MsgCancelProposal.fromPartial({ proposalId: BigInt(id), proposer: acc.cosmos }) };
    await sendTx(acc, [msg], send, `cancel #${id}`);
    return;
  }
  if (cmd === "status") {
    const p = await predict(acc.cosmos);
    console.log(`registry  ${p.local} (chain says ${p.chain})`);
    console.log(`code      ${(await codeIdFor(p.hex)) ?? "not stored"} (sha256 ${p.hex})`);
    console.log(`contract  ${JSON.stringify(await contractExists(p.local)) ?? "not instantiated"}`);
    const live = await get<LiveCrossVmParams>("/qorechain/crossvm/v1/params");
    console.log(`allowlist ${live.bridge_allowed_targets.includes(`cosmwasm:${p.local}`) ? "listed" : "not listed"}`);
    for (const id of pos) {
      const pr = await proposal(id);
      console.log(`#${id} ${pr.status} expedited=${pr.expedited} ends ${pr.voting_end_time} tally ${JSON.stringify(pr.final_tally_result)} ${pr.failed_reason ?? ""}`);
    }
    console.log(`balance   ${(await lane.balance(acc.cosmos)) / 1_000_000n} QOR on ${acc.cosmos}`);
    return;
  }
  if (cmd === "take-funds") {
    const [qor, file] = pos;
    if (!qor || !file) throw new Error("usage: take-funds <QOR> <funding accounts file> [--send]");
    const fund = await deriveUnifiedAccount((JSON.parse(readFileSync(file, "utf8")) as { mnemonic: string }).mnemonic, 0);
    const amount = [{ denom: "uqor", amount: String(BigInt(qor) * 1_000_000n) }];
    console.log(`from ${fund.cosmos} to ${acc.cosmos}: ${qor} QOR`);
    await sendTx(fund, [{ typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: fund.cosmos, toAddress: acc.cosmos, amount } }], send, "take-funds");
    return;
  }
  throw new Error("usage: registry predict | propose-store | propose-allowlist | instantiate | bind | status | watch | take-funds");
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
