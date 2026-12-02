/**
 * Public QoreChain EVM nodes refuse `eth_getLogs` when `toBlock - fromBlock` exceeds a fixed distance
 * (testnet: 10000). This walks back from the newest block in windows that stay inside that limit, and stops
 * as soon as every wanted retirement is found or the contract's deploy block is reached (decision 0034).
 */
export interface LogWindowOptions {
  /** Blocks per request, both ends included; the request spans `windowBlocks - 1`. */
  windowBlocks: number;
  /** Upper bound on requests for one lookup, so an old retirement cannot cost an unbounded number of calls. */
  maxWindows: number;
  /** First block worth searching (the contract's deploy block). */
  fromBlock: bigint;
  /**
   * Windows asked at once (config/limits.json `evm.logConcurrency`, decision 0053). Native-lane retirements emit no log
   * the node indexes, so a lookup for one of them walks every window back to the deploy block; one at a time that
   * took 80–90 s on a phone. Default 1.
   */
  concurrency?: number | undefined;
  /**
   * Stop starting new batches after this many ms and return what was found (config `evm.logBudgetMs`, decision 0053).
   * A retirement not found in time shows without its EVM link; both ledgers are still read and compared.
   */
  budgetMs?: number | undefined;
  now?: (() => number) | undefined;
}

/** One `Retired` log as the search needs it: the retirement number and the transaction that emitted it. */
export interface FoundLog {
  n: number;
  txHash: string;
}

export type GetLogsWindow = (fromBlock: bigint, toBlock: bigint) => Promise<FoundLog[]>;

export async function findInWindows(
  ns: number[],
  latestBlock: bigint,
  getLogs: GetLogsWindow,
  opts: LogWindowOptions,
): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const wanted = new Set(ns);
  if (wanted.size === 0) return out;
  const span = BigInt(Math.max(1, Math.floor(opts.windowBlocks)));
  const windows: [bigint, bigint][] = [];
  for (let to = latestBlock; windows.length < opts.maxWindows && to >= opts.fromBlock; ) {
    const from = to - span + 1n > opts.fromBlock ? to - span + 1n : opts.fromBlock;
    windows.push([from, to]);
    to = from - 1n;
  }
  const batch = Math.max(1, Math.floor(opts.concurrency ?? 1));
  const now = opts.now ?? Date.now;
  const started = now();
  // Newest first, `batch` windows at a time; stop after the batch in which everything wanted was found.
  for (let i = 0; i < windows.length && out.size < wanted.size; i += batch) {
    if (opts.budgetMs !== undefined && i > 0 && now() - started >= opts.budgetMs) break;
    const found = await Promise.all(windows.slice(i, i + batch).map(([from, to]) => getLogs(from, to)));
    for (const logs of found) {
      for (const log of logs) {
        if (wanted.has(log.n) && !out.has(log.n)) out.set(log.n, log.txHash);
      }
    }
  }
  return out;
}
