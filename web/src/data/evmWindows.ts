/**
 * "No EVM window is open" (decision 0050). QoreChain refuses an EVM transaction from an account that has registered an
 * ML-DSA-87 key unless the account holds a live EVM window, and only a post-quantum-signed MsgOpenEVMWindow opens one.
 * So a Mentari account with no live window gives a stolen secp256k1 key nothing to sign with. This reads each account's
 * window from the chain's `/qorechain/pqc/v1/evm_window/{address}` through this site's read-only proxy.
 */

export type Fetch = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface WindowAccount {
  key: string;
  address: string;
}

export interface WindowState extends WindowAccount {
  /** The chain has a window record for the account (open or ended). */
  found: boolean;
  live: boolean;
  /** The block the window ended (or ends) at; 0 when there is none. */
  expiry: number;
}

/** One account's window, from the chain's answer. Throws on an answer that does not have the documented shape. */
export function parseWindow(account: WindowAccount, body: unknown): WindowState {
  const b = body as { found?: unknown; live?: unknown; expiry_height?: unknown };
  if (typeof b !== "object" || b === null || typeof b.found !== "boolean" || typeof b.live !== "boolean")
    throw new Error(`evm_window for ${account.address} has no found/live`);
  const expiry = Number(b.expiry_height ?? 0);
  if (!Number.isSafeInteger(expiry) || expiry < 0) throw new Error(`evm_window for ${account.address} has a bad expiry_height`);
  return { ...account, found: b.found, live: b.live, expiry };
}

export async function readWindows(fetchFn: Fetch, lcdBase: string, accounts: WindowAccount[]): Promise<WindowState[]> {
  return Promise.all(
    accounts.map(async (a) => {
      const res = await fetchFn(`${lcdBase}/qorechain/pqc/v1/evm_window/${encodeURIComponent(a.address)}`);
      if (!res.ok) throw new Error(`evm_window for ${a.address}: HTTP ${res.status}`);
      return parseWindow(a, await res.json());
    }),
  );
}
