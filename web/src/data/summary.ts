import type { Totals } from "./types.js";

/**
 * `/api/summary` (decision 0052): the counters and the newest meter reading as this site's server last read them.
 * The home page shows them at once, labelled as the site's reading, while the browser checks both ledgers itself.
 */
export interface SiteSummary {
  totals: Totals;
  retirementsCount: number;
  latestReceipt: number | null;
  block: number;
  reading: { system: number; day: number; wh: bigint; height: number; cosmosTx: string } | null;
  readAt: number;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const big = (v: unknown) => (typeof v === "string" && /^\d+$/.test(v) ? BigInt(v) : null);

/** Parses the answer; anything malformed is null, and the page then simply waits for its own check. */
export function parseSummary(body: unknown): SiteSummary | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const minted = big(b.minted), retired = big(b.retired), supply = big(b.supply);
  const count = num(b.retirementsCount), block = num(b.block), readAt = typeof b.readAt === "string" ? Date.parse(b.readAt) : NaN;
  if (minted === null || retired === null || supply === null || count === null || block === null || !Number.isFinite(readAt)) return null;
  const r = b.reading as Record<string, unknown> | null | undefined;
  const wh = r ? big(r.wh) : null;
  const reading =
    r && wh !== null && num(r.system) !== null && num(r.day) !== null && num(r.height) !== null && typeof r.cosmosTx === "string" && /^[0-9A-F]{64}$/.test(r.cosmosTx)
      ? { system: r.system as number, day: r.day as number, wh, height: r.height as number, cosmosTx: r.cosmosTx }
      : null;
  return { totals: { minted, retired, supply }, retirementsCount: count, latestReceipt: num(b.latestReceipt), block, reading, readAt };
}

export async function fetchSummary(api: string, get: typeof fetch = fetch): Promise<SiteSummary | null> {
  try {
    const res = await get(api, { headers: { accept: "application/json" } });
    return res.ok ? parseSummary(await res.json()) : null;
  } catch {
    return null;
  }
}
