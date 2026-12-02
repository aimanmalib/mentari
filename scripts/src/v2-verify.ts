import { evmToQor } from "@qorechain/sdk";
import type { Check } from "./verify.js";

/**
 * `pnpm verify` checks for Mentari v2 (decision 0047), from public endpoints only: the registry is the published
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
  steps: { name: string; cosmos_tx: string; code: number; accepted: boolean; native_refusal: string | null; refusal_source?: "log" | "simulation" | null }[];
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
    // The Native lane's log of a failed MsgCrossVMCall names no reason, so prove may have read the registry's words
    // from a simulation of the same call; then the chain can only confirm that the transaction failed with that code.
    const fromSimulation = s.refusal_source === "simulation" && t.code !== 0;
    const refusalShown = s.native_refusal === null || t.log.includes(s.native_refusal) || fromSimulation;
    const said = s.native_refusal === null ? `code ${t.code}` : fromSimulation ? `${s.native_refusal} (read from a simulation of the same call)` : s.native_refusal;
    out.push(
      sameCode && refusalShown
        ? ok(`proof "${s.name}" ended as recorded`, s.accepted ? "accepted" : said)
        : bad(`proof "${s.name}" ended as recorded`, `chain code ${t.code}`),
    );
  }
  return out;
}

export interface ReceiptsReader {
  guardOwner(): Promise<string>;
  contractGuard(): Promise<string>;
  nativeTarget(): Promise<string>;
  evmTotals(): Promise<{ minted: bigint; retired: bigint; supply: bigint; count: bigint }>;
  evmRetirement(n: number): Promise<{ holder: string; system: number; day: number; wh: bigint; receiptId: bigint }>;
  bookReceipt(id: number): Promise<{ sender: string; note: string } | null>;
  tx(hash: string): Promise<{ code: number; log: string } | null>;
}

export interface ReceiptsEvidence {
  mentariV2: string;
  nativeTarget: string;
  guard: string;
  steps: { name: string; cosmos_tx: string; code: number; accepted: boolean; evm_refusal?: string | null }[];
}

const rok = (name: string, detail?: string): Check => ({ group: "native", name: `v2 receipts: ${name}`, outcome: "pass", ...(detail ? { detail } : {}) });
const rbad = (name: string, detail: string): Check => ({ group: "native", name: `v2 receipts: ${name}`, outcome: "fail", detail });

/**
 * `pnpm verify` checks for MentariV2Receipts: the guard has no owner and is the one the contract asks, the contract writes
 * to the receipts book, minted minus retired is the supply, every retirement has its receipt in the book written by the
 * contract with the MTR2 note of that retirement, and each recorded proof ended on chain as evidence/v2-receipts.json says.
 */
export async function receiptsChecks(r: ReceiptsReader, ev: ReceiptsEvidence): Promise<Check[]> {
  const out: Check[] = [];
  const owner = (await r.guardOwner()).toLowerCase();
  out.push(owner === "0x0000000000000000000000000000000000000000" ? rok("holder guard has no owner, so nobody can be exempted") : rbad("holder guard has no owner", `owner ${owner}`));
  const g = (await r.contractGuard()).toLowerCase();
  out.push(g === ev.guard.toLowerCase() ? rok("contract asks that guard") : rbad("contract asks that guard", g));
  const t = await r.nativeTarget();
  out.push(t === ev.nativeTarget ? rok("contract writes to the receipts book", t) : rbad("contract writes to the receipts book", t));
  const tot = await r.evmTotals();
  out.push(tot.minted - tot.retired === tot.supply ? rok("minted minus retired equals supply", String(tot.supply)) : rbad("minted minus retired equals supply", `${tot.minted} - ${tot.retired} ≠ ${tot.supply}`));
  const sender = evmToQor(ev.mentariV2);
  for (let n = 1; n <= Number(tot.count); n++) {
    const e = await r.evmRetirement(n);
    const rc = await r.bookReceipt(Number(e.receiptId));
    const head = `MTR2 n=${n} v=${e.system}/${e.day} wh=${e.wh} by=${e.holder.toLowerCase()} m=`;
    const match = rc !== null && rc.sender === sender && rc.note.startsWith(head);
    out.push(match ? rok(`retirement ${n} has receipt ${e.receiptId} in the book`) : rbad(`retirement ${n} has its receipt in the book`, JSON.stringify(rc)));
  }
  for (const s of ev.steps) {
    const tx = await r.tx(s.cosmos_tx);
    if (!tx) {
      out.push({ group: "native", name: `v2 receipts: proof "${s.name}" is on chain`, outcome: "unavailable", detail: s.cosmos_tx });
      continue;
    }
    out.push(tx.code === s.code ? rok(`proof "${s.name}" ended as recorded`, s.accepted ? "accepted" : (s.evm_refusal ?? `code ${tx.code}`)) : rbad(`proof "${s.name}" ended as recorded`, `chain code ${tx.code}`));
  }
  return out;
}
