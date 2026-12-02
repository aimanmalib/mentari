import { fail, pass, type Check } from "./verify.js";

/**
 * What `pnpm verify` checks for "No EVM window is open" (decision 0050), with no key: every Mentari account in
 * config/app.json `evmWindows` has no live EVM window on the chain today, so a classical key alone cannot send an EVM
 * transaction for it. An account the node cannot answer for is a failure, not a pass.
 */

export interface WindowAnswer {
  found: boolean;
  live: boolean;
  expiry: number;
}

export type WindowReader = (address: string) => Promise<WindowAnswer>;

export function windowReader(rest: string, f: typeof fetch = fetch): WindowReader {
  const base = rest.replace(/\/+$/, "");
  return async (address) => {
    const res = await f(`${base}/qorechain/pqc/v1/evm_window/${encodeURIComponent(address)}`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const b = (await res.json()) as { found?: unknown; live?: unknown; expiry_height?: unknown };
    if (typeof b.found !== "boolean" || typeof b.live !== "boolean") throw new Error("answer has no found/live");
    return { found: b.found, live: b.live, expiry: Number(b.expiry_height ?? 0) };
  };
}

export async function windowChecks(read: WindowReader, accounts: { key: string; address: string }[]): Promise<Check[]> {
  return Promise.all(
    accounts.map(async ({ key, address }) => {
      const name = `${key} ${address} has no open EVM window`;
      try {
        const w = await read(address);
        if (w.live) return fail("windows", name, `open until block ${w.expiry}`);
        return pass("windows", name, w.found ? `last window ended at block ${w.expiry}` : "never opened");
      } catch (e) {
        return fail("windows", name, `could not be read (${e instanceof Error ? e.message : String(e)})`);
      }
    }),
  );
}
