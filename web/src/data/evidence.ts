import type { Counts } from "./demo.js";

/** One recorded testnet case, as `scripts/cases` writes it to `evidence/testnet.json`. */
export interface EvidenceCase {
  id: string;
  expect: "success" | "revert";
  evm_tx: string;
  /** Hash of the Native transaction that carried it; the explorer's transaction page takes this one. */
  cosmos_tx: string | null;
  height: number | null;
  receipts: Counts | null;
  retirements: Counts | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const counts = (v: unknown): Counts | null =>
  isObj(v) && typeof v.before === "number" && typeof v.after === "number" ? { before: v.before, after: v.after } : null;

/**
 * Cases J and J2 (decision 0041) are recorded as one Native transaction with a bank send and a retire: no EVM hash,
 * the receipts around the block, and `retirementsCount` in the step's state. Pay and retire falls back to them.
 */
function bankEntry(c: unknown): EvidenceCase | null {
  if (!isObj(c) || typeof c.id !== "string" || !isObj(c.bank) || !Array.isArray(c.steps)) return null;
  const s = c.steps[0];
  if (!isObj(s) || typeof s.cosmos_tx !== "string" || typeof s.accepted !== "boolean") return null;
  const r = Array.isArray(s.state) ? s.state.find((x: unknown) => isObj(x) && x.name === "retirementsCount") : undefined;
  return {
    id: c.id,
    expect: s.accepted ? "success" : "revert",
    evm_tx: "",
    cosmos_tx: s.cosmos_tx,
    height: typeof s.height === "number" ? s.height : null,
    receipts: counts(s.receipts),
    retirements: isObj(r) ? counts({ before: Number(r.before), after: Number(r.after) }) : null,
  };
}

/** Accepts `{ cases: [...] }` or a bare list; skips entries without an id, an expectation and a transaction hash. */
export function parseEvidence(raw: unknown): EvidenceCase[] {
  const list = Array.isArray(raw) ? raw : isObj(raw) && Array.isArray(raw.cases) ? raw.cases : [];
  return list.flatMap((c: unknown) => {
    const bank = bankEntry(c);
    if (bank) return [bank];
    if (!isObj(c) || typeof c.id !== "string" || typeof c.evm_tx !== "string") return [];
    if (c.expect !== "success" && c.expect !== "revert") return [];
    return [
      {
        id: c.id,
        expect: c.expect,
        evm_tx: c.evm_tx,
        cosmos_tx: typeof c.cosmos_tx === "string" && c.cosmos_tx !== "" ? c.cosmos_tx : null,
        height: typeof c.height === "number" ? c.height : null,
        receipts: counts(c.receipts),
        retirements: counts(c.retirements),
      },
    ];
  });
}

export type Recheck = "confirmed" | "differs" | "unreadable" | "sample";

/**
 * Checks a recorded case against the chain again: the transaction must still be found with the status the case
 * expects. In sample mode there is no chain to ask, and the page says so.
 */
export async function recheckCase(
  c: EvidenceCase,
  txStatus: ((hash: string) => Promise<"success" | "reverted" | null>) | null,
): Promise<Recheck> {
  if (!txStatus) return "sample";
  try {
    const status = await txStatus(c.evm_tx);
    if (status === null) return "differs";
    return (status === "success") === (c.expect === "success") ? "confirmed" : "differs";
  } catch {
    return "unreadable";
  }
}
