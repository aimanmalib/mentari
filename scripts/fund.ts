import { fileURLToPath } from "node:url";
import { getAddress, type Address } from "viem";
import { accountsPath, readAccountsFile } from "./src/accounts.js";
import { loadArtifact } from "./src/chain.js";
import { loadAppConfig, type AppConfig } from "./src/config.js";
import { feeForGas, fundAccounts, type NativeSettings } from "./src/native.js";
import { crossVmCallMsg } from "./src/native-entry.js";
import { evmClients } from "./src/rpc.js";
import { nativeSession } from "./src/session.js";

/**
 * Tops the accounts the live demo spends from up to their targets before the judging (`pnpm fund`, decisions 0049, 0051):
 *  - QOR: the roles in `funding.demoRoles` up to `funding.targetsQor`, in one hybrid-signed MsgSend from the funder,
 *    which keeps `funding.keepOnFunderQor` or nothing is sent;
 *  - certificates: the demo sender up to `funding.certificates.targetWh`, moved from `funding.certificates.from` with
 *    one hybrid-signed MsgCrossVMCall into `Mentari.transfer` (no EVM window).
 * Prints each transaction hash, or that the account is at its target. Public data only.
 */
const repoRoot = fileURLToPath(new URL("..", import.meta.url));

type App = AppConfig &
  NativeSettings & {
    contracts: { mentari: string };
    nativeRoute: { grantGas: number };
    funding: { demoRoles: string[]; certificates: { from: string; to: string; targetWh: number } };
  };

async function main(): Promise<void> {
  const app = loadAppConfig() as App;
  const cert = app.funding.certificates;
  const { mnemonic } = readAccountsFile(accountsPath(process.env, repoRoot));
  const roles = [...new Set([app.funding.funder, ...app.funding.demoRoles, cert.from, cert.to])];
  const session = await nativeSession(app, mnemonic, roles);
  await fundAccounts(session.ctx, session.byRole(app.funding.funder), app.funding.demoRoles.map((r) => session.byRole(r)));

  const mentari = { address: getAddress(app.contracts.mentari), abi: loadArtifact("Mentari").abi };
  const { pub, wallet } = evmClients(app.network.evmRpc, app.network.evmChainId, session.accounts[cert.to]!.privateKey as `0x${string}`);
  const toEvm = getAddress(wallet.account.address) as Address;
  const held = (await pub.readContract({ ...mentari, functionName: "balanceOf", args: [toEvm] } as never)) as bigint;
  const short = BigInt(cert.targetWh) - held;
  if (short <= 0n) return console.log(`${cert.to} holds ${held} Wh of certificates, at its target`);
  const from = session.byRole(cert.from);
  const acct = await session.ctx.lane.account(from.cosmos);
  if (!acct) throw new Error(`${cert.from} has no funds`);
  const msg = crossVmCallMsg(from.cosmos, mentari.address, mentari.abi, "transfer", [toEvm, short]);
  const r = await session.submitter.submit(from.sign({ messages: [msg], fee: feeForGas(app.nativeLane, BigInt(app.nativeRoute.grantGas)), ...acct, classical: false }));
  if (r.stage !== "block" || r.code !== 0) throw new Error(`certificate transfer ${r.hash} failed: code ${r.code} ${r.log}`);
  console.log(`${cert.from} -> ${cert.to}: ${short} Wh of certificates (${held} -> ${cert.targetWh}), Native lane: ${r.hash}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
