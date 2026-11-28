import { getAddress, parseAbi, TransactionNotFoundError, type Address, type Hex, type PublicClient } from "viem";
import type { ClassicKEntry, KState } from "./classic-k.js";
import { keyFingerprint } from "./classic-k.js";
import type { Fetch, Lane } from "./lane.js";
import { fail, pass, type Check } from "./verify.js";

/**
 * What `pnpm verify` checks for case K, from public endpoints and without keys:
 *
 * - each attempt's hash is in a block when the record says it was accepted, and in no block when it says refused;
 * - when every attempt was refused, the record's before and after are equal;
 * - the holder today: the same registered ML-DSA-87 key, the same sequence and EVM nonce (only the holder's own
 *   signatures move them), no live window, and no less uqor or certificates than after the run (anyone can send the
 *   holder more; only the holder can take any out).
 */

/** Read-only reads of the holder and of transactions. A read the node cannot answer throws. */
export interface KReader {
  sequence(cosmos: string): Promise<string>;
  evmNonce(evm: string): Promise<number>;
  balanceUqor(cosmos: string): Promise<string>;
  pqcRegisteredSha256(cosmos: string): Promise<string | null>;
  certificates(evm: string): Promise<string>;
  windowLive(cosmos: string): Promise<boolean>;
  /** True when the Native transaction is in a block, false when the node does not know it. */
  nativeTxInBlock(hash: string): Promise<boolean>;
  /** True when the EVM transaction is in a block, false when the node does not know it. */
  evmTxInBlock(hash: string): Promise<boolean>;
}

const BALANCE_ABI = parseAbi(["function balanceOf(address) view returns (uint256)"]);

/** A `KReader` over the public REST lane, the public EVM client and the deployed Mentari contract. */
export function classicKReader(opts: { lane: Lane; rest: string; pub: PublicClient; mentari: string; fetch?: Fetch }): KReader {
  const f = opts.fetch ?? fetch;
  const base = opts.rest.replace(/\/+$/, "");
  const mentari = getAddress(opts.mentari);
  return {
    sequence: async (a) => String((await opts.lane.account(a))?.sequence ?? 0n),
    evmNonce: (a) => opts.pub.getTransactionCount({ address: getAddress(a) as Address, blockTag: "latest" }),
    balanceUqor: async (a) => String(await opts.lane.balance(a)),
    pqcRegisteredSha256: async (a) => keyFingerprint(await opts.lane.pqcStatus(a)),
    certificates: async (a) =>
      String(await opts.pub.readContract({ address: mentari, abi: BALANCE_ABI, functionName: "balanceOf", args: [getAddress(a)] })),
    windowLive: async (a) => (await opts.lane.window(a)).live,
    async nativeTxInBlock(hash) {
      const res = await f(`${base}/cosmos/tx/v1beta1/txs/${hash}`, { headers: { accept: "application/json" } });
      if (res.status === 200) return true;
      if (res.status === 404) return false;
      throw new Error(`tx ${hash}: HTTP ${res.status}`);
    },
    async evmTxInBlock(hash) {
      try {
        const tx = await opts.pub.getTransaction({ hash: hash as Hex });
        return tx.blockNumber !== null;
      } catch (err) {
        if (err instanceof TransactionNotFoundError) return false;
        throw err;
      }
    },
  };
}

const FIELDS: (keyof KState)[] = [
  "sequence",
  "evmNonce",
  "balanceUqor",
  "pqcRegisteredSha256",
  "certificates",
  "retirementsCount",
  "receiptsBook",
  "windowLive",
];

async function read<T>(r: () => Promise<T>): Promise<T | undefined> {
  try {
    return await r();
  } catch {
    return undefined;
  }
}

const unavailable = (name: string): Check => ({ group: "cases", name, outcome: "unavailable", detail: "the node did not answer" });

/** The checks for every case K in `cases` (entries with `attempts`). Other cases are left alone. */
export async function classicKChecks(r: KReader, cases: readonly unknown[]): Promise<Check[]> {
  const out: Check[] = [];
  for (const k of cases as Partial<ClassicKEntry>[]) {
    if (k.id !== "K" || !Array.isArray(k.attempts) || !k.before || !k.after || !k.account || !k.evm) continue;
    const { before, after, account, evm } = k;

    for (const a of k.attempts) {
      const name = `case K ${a.action} (${a.signed_with}) ${a.accepted ? "is in a block" : "is in no block"}`;
      if (!a.hash) {
        out.push(a.accepted ? fail("cases", name, "accepted, but the record has no hash") : pass("cases", name, `no hash; ${a.stage}`));
        continue;
      }
      const found = await read(() => (a.lane === "evm" ? r.evmTxInBlock(a.hash!) : r.nativeTxInBlock(a.hash!)));
      if (found === undefined) out.push(unavailable(name));
      else out.push(found === a.accepted ? pass("cases", name, a.hash) : fail("cases", name, `${a.hash} ${found ? "found in a block" : "not found"}`));
    }

    if (k.attempts.every((a) => !a.accepted)) {
      const differ = FIELDS.filter((f) => String(before[f]) !== String(after[f]));
      const name = "case K record: before and after are equal, as five refusals require";
      out.push(differ.length === 0 ? pass("cases", name) : fail("cases", name, `differ: ${differ.join(", ")}`));
    }

    const now = async <T>(name: string, get: () => Promise<T>, ok: (v: T) => boolean) => {
      const v = await read(get);
      if (v === undefined) out.push(unavailable(name));
      else out.push(ok(v) ? pass("cases", name, String(v)) : fail("cases", name, `now ${String(v)}`));
    };
    await now("case K holder still has the ML-DSA-87 key it registered", () => r.pqcRegisteredSha256(account), (v) => v === after.pqcRegisteredSha256);
    await now(`case K holder sequence still ${after.sequence}`, () => r.sequence(account), (v) => v === after.sequence);
    await now(`case K holder EVM nonce still ${after.evmNonce}`, () => r.evmNonce(evm), (v) => v === after.evmNonce);
    await now(`case K holder uqor not below ${after.balanceUqor}`, () => r.balanceUqor(account), (v) => BigInt(v) >= BigInt(after.balanceUqor));
    await now(`case K holder certificates not below ${after.certificates} Wh`, () => r.certificates(evm), (v) => BigInt(v) >= BigInt(after.certificates));
    if (!after.windowLive) await now("case K holder has no live EVM window", () => r.windowLive(account), (v) => v === false);
  }
  return out;
}
