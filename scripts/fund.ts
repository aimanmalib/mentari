import { fileURLToPath } from "node:url";
import { accountsPath, readAccountsFile } from "./src/accounts.js";
import { loadAppConfig, type AppConfig } from "./src/config.js";
import { fundAccounts, type NativeSettings } from "./src/native.js";
import { nativeSession } from "./src/session.js";

/**
 * Tops the accounts the live demo spends from up to `funding.targetsQor`, in one hybrid-signed MsgSend from the funder
 * (`pnpm fund`). Only the roles in `funding.demoRoles`; the funder keeps `funding.keepOnFunderQor` or nothing is sent.
 * Run before the judging (decision 0049); prints the tx hash, or that every account is at its target.
 */
const repoRoot = fileURLToPath(new URL("..", import.meta.url));

async function main(): Promise<void> {
  const app = loadAppConfig() as AppConfig & NativeSettings & { funding: { demoRoles: string[] } };
  const { mnemonic } = readAccountsFile(accountsPath(process.env, repoRoot));
  const roles = [app.funding.funder, ...app.funding.demoRoles];
  const session = await nativeSession(app, mnemonic, roles);
  await fundAccounts(session.ctx, session.byRole(app.funding.funder), app.funding.demoRoles.map((r) => session.byRole(r)));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
