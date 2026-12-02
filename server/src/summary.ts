import { decodeFunctionData, parseAbi, type Address, type PublicClient } from "viem";
import { json, methodNotAllowed, type Reply } from "./http.js";
import type { ReadingTx } from "./readings.js";

/**
 * `GET /api/summary` (decision 0052): the contract's counters and the newest accepted meter reading, read by this
 * server and kept for `cacheSeconds`. The home page paints these numbers at once, labelled as read by this site, and
 * then checks both ledgers itself as before. The summary never says the ledgers agree; only the browser check does.
 */
export const SUMMARY_MOUNT = "/api/summary";

const summaryAbi = parseAbi([
  "function totals() view returns (uint256 minted_, uint256 retired_, uint256 supply)",
  "function retirementsCount() view returns (uint256)",
  "struct Retirement { address holder; uint64 wh; uint64 receiptId; uint64 timestamp; }",
  "function retirement(uint256 n) view returns (Retirement)",
]);
const attestAbi = parseAbi(["function attest(uint32 id, uint32 day, uint64 wh, bytes sig)"]);

export interface SummaryValue {
  /** Decimal strings: the counters are uint256 on chain. */
  minted: string;
  retired: string;
  supply: string;
  retirementsCount: number;
  latestReceipt: number | null;
  /** The EVM block the counters were read at. */
  block: number;
  /** The newest meter reading the chain accepted from the Native lane, or null when none is listed. */
  reading: { system: number; day: number; wh: string; height: number; cosmosTx: string } | null;
  readAt: string;
}

export interface SummaryChain {
  counters(): Promise<Omit<SummaryValue, "reading" | "readAt">>;
  newestReading(): Promise<ReadingTx | null>;
}

/** The counters from the Mentari contract, all at one block. */
export function contractCounters(pub: PublicClient, contract: string): SummaryChain["counters"] {
  const address = contract as Address;
  return async () => {
    const blockNumber = await pub.getBlockNumber();
    const read = <T>(functionName: string, args: readonly unknown[] = []) =>
      pub.readContract({ address, abi: summaryAbi, functionName, args, blockNumber } as never) as Promise<T>;
    const [[minted, retired, supply], count] = await Promise.all([
      read<readonly [bigint, bigint, bigint]>("totals"),
      read<bigint>("retirementsCount"),
    ]);
    const latest = count > 0n ? await read<{ receiptId: bigint }>("retirement", [count]) : null;
    return {
      minted: minted.toString(),
      retired: retired.toString(),
      supply: supply.toString(),
      retirementsCount: Number(count),
      latestReceipt: latest ? Number(latest.receiptId) : null,
      block: Number(blockNumber),
    };
  };
}

/** System, day and watt-hours of an `attest` call; null when the calldata is not one. */
export function decodeReading(calldata: string): { system: number; day: number; wh: string } | null {
  try {
    const { functionName, args } = decodeFunctionData({ abi: attestAbi, data: calldata as `0x${string}` });
    if (functionName !== "attest") return null;
    const [id, day, wh] = args;
    return { system: Number(id), day: Number(day), wh: wh.toString() };
  } catch {
    return null;
  }
}

export class Summary {
  readonly #chain: SummaryChain;
  readonly #cacheMs: number;
  readonly #now: () => number;
  #cached: { expires: number; value: SummaryValue } | null = null;
  #pending: Promise<SummaryValue> | null = null;

  constructor(cfg: { cacheSeconds: number }, chain: SummaryChain, now: () => number = Date.now) {
    this.#chain = chain;
    this.#cacheMs = cfg.cacheSeconds * 1000;
    this.#now = now;
  }

  async handle(method: string): Promise<Reply> {
    if (method !== "GET" && method !== "HEAD") return methodNotAllowed("GET, HEAD");
    try {
      const value = await this.value();
      return json(200, value, { "cache-control": `public, max-age=${Math.floor(this.#cacheMs / 1000)}` });
    } catch {
      return json(502, { error: "upstream unavailable" });
    }
  }

  /**
   * The cached value. Past `cacheSeconds` the old value is still answered at once while one fresh read runs in the
   * background (its `readAt` says how old it is), so the home page never waits on the chain; only the very first
   * request after start waits. Every request that arrives during a read shares it.
   */
  async value(): Promise<SummaryValue> {
    if (this.#cached && this.#cached.expires > this.#now()) return this.#cached.value;
    this.#pending ??= this.#read().finally(() => {
      this.#pending = null;
    });
    if (this.#cached) {
      this.#pending.catch(() => undefined);
      return this.#cached.value;
    }
    return this.#pending;
  }

  async #read(): Promise<SummaryValue> {
    const [counters, newest] = await Promise.all([this.#chain.counters(), this.#chain.newestReading().catch(() => null)]);
    const decoded = newest ? decodeReading(newest.calldata) : null;
    const value: SummaryValue = {
      ...counters,
      reading: newest && decoded ? { ...decoded, height: newest.height, cosmosTx: newest.cosmosTx } : null,
      readAt: new Date(this.#now()).toISOString(),
    };
    this.#cached = { expires: this.#now() + this.#cacheMs, value };
    return value;
  }
}
