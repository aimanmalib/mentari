/**
 * pq-status: for every Native transaction the public Try it page sent in evidence/live.json, ask QoreChain's own
 * `qore pq status <hash>` (`@qorechain/qore-cli`) how the chain signed it. Read only: the CLI signs and sends nothing.
 * A press passes when the CLI reports the hybrid tier (secp256k1 + ML-DSA-87), exactly one PQC layer, and a verified
 * signature. The failure buttons count too: their transactions fail on the Native side (code 14) after the chain
 * checked the signature.
 */

export interface LivePress {
  n: number;
  action: string;
  cosmosTx?: string;
  txStatus?: string;
}

/** The presses that were Native transactions: a 64-hex Cosmos hash. The early EVM presses (0x hashes) are left out. */
export function nativePresses(runs: LivePress[]): { n: number; action: string; hash: string; txStatus: string }[] {
  return runs
    .filter((r) => typeof r.cosmosTx === "string" && /^[0-9A-F]{64}$/i.test(r.cosmosTx))
    .map((r) => ({ n: r.n, action: r.action, hash: r.cosmosTx!.toUpperCase(), txStatus: r.txStatus ?? "unknown" }));
}

export interface PqStatus {
  tier: string | null;
  layers: number | null;
  verified: boolean;
  signer: string | null;
  reason: string | null;
}

/** Reads the parts of `qore pq status --json` this check needs. Anything missing reads as not verified. */
export function parsePqStatus(out: unknown): PqStatus {
  const t = (out as { transaction_status?: Record<string, unknown> } | null)?.transaction_status;
  const v = t?.verification as { checked?: unknown; verified?: unknown; reason?: unknown } | undefined;
  return {
    tier: typeof t?.tier === "string" ? t.tier : null,
    layers: typeof t?.pqc_layer_count === "number" ? t.pqc_layer_count : null,
    verified: v?.checked === true && v?.verified === true,
    signer: typeof t?.signer === "string" ? t.signer : null,
    reason: typeof v?.reason === "string" ? v.reason : null,
  };
}

export const hybridOk = (s: PqStatus) => s.tier === "pqc" && s.layers === 1 && s.verified;

export type PqRow = ReturnType<typeof nativePresses>[number] & { status: PqStatus | null; error: string | null };

/** Runs the CLI for each press, a few at a time; a CLI error is kept on its row, not thrown. */
export async function readPqStatus(
  presses: ReturnType<typeof nativePresses>,
  ask: (hash: string) => Promise<unknown>,
  concurrency = 3,
): Promise<PqRow[]> {
  const rows: PqRow[] = new Array(presses.length);
  let next = 0;
  const worker = async () => {
    while (next < presses.length) {
      const i = next++;
      const p = presses[i]!;
      try {
        rows[i] = { ...p, status: parsePqStatus(await ask(p.hash)), error: null };
      } catch (e) {
        rows[i] = { ...p, status: null, error: e instanceof Error ? e.message.split("\n")[0]! : String(e) };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, presses.length) }, worker));
  return rows;
}

export function formatPqStatus(rows: PqRow[]): { lines: string[]; ok: boolean } {
  const lines = rows.map((r) => {
    const head = `press ${r.n} ${r.action} ${r.hash.slice(0, 8)}… (${r.txStatus})`;
    if (!r.status) return `FAIL ${head}: qore pq status failed: ${r.error}`;
    const s = r.status;
    const what = `tier ${s.tier}, ${s.layers} PQC layer, signature ${s.verified ? "verified" : `not verified${s.reason ? ` (${s.reason})` : ""}`}`;
    return `${hybridOk(s) ? "ok  " : "FAIL"} ${head}: ${what}`;
  });
  const passed = rows.filter((r) => r.status && hybridOk(r.status)).length;
  lines.push(`qore pq status: ${passed} of ${rows.length} recorded Native presses hybrid-signed (secp256k1 + ML-DSA-87) and verified`);
  return { lines, ok: rows.length > 0 && passed === rows.length };
}
