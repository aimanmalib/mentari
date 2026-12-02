import { evmToQor } from "@qorechain/sdk";
import type { Check } from "./verify.js";

/**
 * `pnpm verify` checks for Mentari v2 (decision 0046), from public endpoints only: the registry is the published
 * build with no admin, bound to MentariV2 and on the bridge allowlist; both lanes hold the same totals and the same
 * retirements; and each recorded proof transaction ended on chain the way evidence/v2.json says.
 */

export interface V2Reader {
  contract(address: string): Promise<{ code_id: string; admin: string; creator: string } | null>;
  codeHash(codeId: string): Promise<string>;
  allowlist(): Promise<string[]>;
  registry<T>(query: unknown): Promise<T>;
  evmTotals(): Promise<{ minted: bigint; retired: bigint; count: bigint }>;
  evmRetirement(n: number): Promise<{ holder: string; system: number; day: number; wh: bigint; receiptId: bigint }>;
  /** Code and log of a Native transaction, or null when the node does not know it. */
  tx(hash: string): Promise<{ code: number; log: string } | null>;
}

export interface V2Evidence {
  mentariV2: string;
  registry: string;
  registryCodeSha256: string;
  steps: { name: string; cosmos_tx: string; code: number; accepted: boolean; native_refusal: string | null }[];
}

const ok = (name: string, detail?: string): Check => ({ group: "native", name, outcome: "pass", ...(detail ? { detail } : {}) });
const bad = (name: string, detail: string): Check => ({ group: "native", name, outcome: "fail", detail });

export async function v2Checks(r: V2Reader, ev: V2Evidence): Promise<Check[]> {
  const out: Check[] = [];
  const info = await r.contract(ev.registry);
  if (!info) return [bad("registry exists", `no contract at ${ev.registry}`)];
  out.push(info.admin === "" ? ok("registry has no admin (never migratable)") : bad("registry has no admin", `admin ${info.admin}`));
  const hash = (await r.codeHash(info.code_id)).toLowerCase();
  out.push(
    hash === ev.registryCodeSha256
      ? ok("registry code is the published reproducible build", `code ${info.code_id}, sha256 ${hash.slice(0, 12)}…`)
      : bad("registry code is the published build", `code ${info.code_id} has sha256 ${hash}`),
  );
  const config = await r.registry<{ controller: string | null }>({ config: {} });
  const want = evmToQor(ev.mentariV2);
  out.push(config.controller === want ? ok("registry controller is MentariV2", want) : bad("registry controller is MentariV2", `controller ${config.controller}`));
  const listed = (await r.allowlist()).includes(`cosmwasm:${ev.registry}`);
  out.push(listed ? ok("bridge allowlist lists the registry") : bad("bridge allowlist lists the registry", "not listed"));

  const nat = await r.registry<{ minted: number; retired: number; retirements: number }>({ totals: {} });
  const evm = await r.evmTotals();
  const same = (label: string, a: bigint, b: number) =>
    out.push(a === BigInt(b) ? ok(`${label} agree across lanes`, String(b)) : bad(`${label} agree across lanes`, `EVM ${a}, Native ${b}`));
  same("minted watt-hours", evm.minted, nat.minted);
  same("retired watt-hours", evm.retired, nat.retired);
  same("retirement counts", evm.count, nat.retirements);

  for (let n = 1; n <= Number(evm.count); n++) {
    const e = await r.evmRetirement(n);
    const x = await r.registry<{ id: number; system: number; day: number; wh: number; holder: string }>({ retirement: { id: n } });
    const match =
      x.id === n && Number(e.receiptId) === n && x.system === e.system && x.day === e.day && BigInt(x.wh) === e.wh && x.holder === e.holder.toLowerCase();
    out.push(match ? ok(`retirement ${n} is the same on both lanes`) : bad(`retirement ${n} is the same on both lanes`, JSON.stringify(x)));
  }

  for (const s of ev.steps) {
    const t = await r.tx(s.cosmos_tx);
    if (!t) {
      out.push({ group: "native", name: `proof "${s.name}" is on chain`, outcome: "unavailable", detail: s.cosmos_tx });
      continue;
    }
    const sameCode = t.code === s.code;
    const refusalShown = s.native_refusal === null || t.log.includes(s.native_refusal);
    out.push(
      sameCode && refusalShown
        ? ok(`proof "${s.name}" ended as recorded`, s.accepted ? "accepted" : (s.native_refusal ?? `code ${t.code}`))
        : bad(`proof "${s.name}" ended as recorded`, `chain code ${t.code}`),
    );
  }
  return out;
}
