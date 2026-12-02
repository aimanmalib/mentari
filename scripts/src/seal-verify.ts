import { envelopeFromText } from "@qorechain/qoreseal";
import { fetchKemKey } from "@qorechain/qoreseal/network";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { addressedTo, anchorMemo, parseAnchorMemo, sha256Hex, type EnvelopeRecord } from "./seal.js";
import { fail, pass, type Check } from "./verify.js";

/**
 * What `pnpm verify` checks for the sealed site details (decision 0046), with no key: the registrar's ML-KEM-1024
 * key on chain is the one recorded; each envelope file is the recorded bytes and is addressed to that key; the anchor
 * transaction is in a block, hybrid-signed by the registrar, and its memo is the SHA-256 of the envelope list.
 */

export interface SealRecord {
  registrar: { cosmos: string; kemSha256: string; registerTx: string | null };
  envelopes: EnvelopeRecord[];
  manifestSha256: string;
  anchor: { tx: string; height: number; memo: string };
}

export interface AnchorTx {
  code: number;
  height: number;
  memo: string;
  /** `from_address` of each message. */
  senders: string[];
  /** Whether the tx carries the post-quantum hybrid signature extension. */
  hybrid: boolean;
}

export interface SealReader {
  kemKey(address: string): Promise<Uint8Array | null>;
  tx(hash: string): Promise<AnchorTx | null>;
  file(path: string): string;
}

const HYBRID = "/qorechain.pqc.v1.PQCHybridSignature";

export function sealReader(rest: string, repoRoot: string, f: typeof fetch = fetch): SealReader {
  const base = rest.replace(/\/+$/, "");
  return {
    kemKey: async (address) => {
      const k = await fetchKemKey({ rest: base, address, fetch: f });
      return k.registered && k.publicKey ? k.publicKey : null;
    },
    tx: async (hash) => {
      const res = await f(`${base}/cosmos/tx/v1beta1/txs/${hash}`, { headers: { accept: "application/json" } });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`tx ${hash}: HTTP ${res.status}`);
      const d = (await res.json()) as {
        tx: { body: { memo: string; messages: { from_address?: string }[]; extension_options?: { "@type"?: string }[]; non_critical_extension_options?: { "@type"?: string }[] } };
        tx_response: { code: number; height: string };
      };
      const ext = [...(d.tx.body.extension_options ?? []), ...(d.tx.body.non_critical_extension_options ?? [])];
      return {
        code: d.tx_response.code,
        height: Number(d.tx_response.height),
        memo: d.tx.body.memo,
        senders: d.tx.body.messages.map((m) => m.from_address ?? ""),
        hybrid: ext.some((e) => e["@type"] === HYBRID),
      };
    },
    file: (path) => readFileSync(join(repoRoot, path), "utf8").trim(),
  };
}

export async function sealChecks(r: SealReader, rec: SealRecord, memoPrefix: string): Promise<Check[]> {
  const g = "seal" as const;
  const out: Check[] = [];
  const key = await r.kemKey(rec.registrar.cosmos);
  const keyOk = key !== null && sha256Hex(key) === rec.registrar.kemSha256;
  out.push(
    keyOk
      ? pass(g, `registrar ${rec.registrar.cosmos} has the recorded ML-KEM-1024 key registered`, `sha256 ${rec.registrar.kemSha256.slice(0, 16)}…`)
      : fail(g, "registrar ML-KEM-1024 key", key ? `sha256 ${sha256Hex(key)} is not the recorded one` : "no KEM key registered"),
  );
  for (const e of rec.envelopes) {
    let bytes: Uint8Array;
    try {
      bytes = envelopeFromText(r.file(e.file));
    } catch (err) {
      out.push(fail(g, `envelope ${e.label}`, `${e.file}: ${err instanceof Error ? err.message : String(err)}`));
      continue;
    }
    const sameBytes = sha256Hex(bytes) === e.sha256 && bytes.length === e.bytes;
    const toRegistrar = key !== null && addressedTo(bytes, key);
    out.push(
      sameBytes && toRegistrar
        ? pass(g, `envelope ${e.label} is the recorded ${e.bytes} bytes and is sealed to the registrar's key`)
        : fail(g, `envelope ${e.label}`, !sameBytes ? `${e.file} is not the recorded bytes` : "not addressed to the registrar's registered key"),
    );
  }
  const memo = anchorMemo(memoPrefix, rec.envelopes);
  const tx = await r.tx(rec.anchor.tx);
  if (!tx) out.push(fail(g, "anchor transaction", `${rec.anchor.tx} is in no block`));
  else {
    const ok = tx.code === 0 && tx.hybrid && tx.senders.length > 0 && tx.senders.every((s) => s === rec.registrar.cosmos);
    out.push(
      ok
        ? pass(g, `anchor ${rec.anchor.tx.slice(0, 8)}… at block ${tx.height} is hybrid-signed by the registrar`)
        : fail(g, "anchor transaction", `code ${tx.code}, hybrid ${tx.hybrid}, senders ${tx.senders.join(",")}`),
    );
    const hash = parseAnchorMemo(memoPrefix, tx.memo);
    out.push(
      hash !== null && tx.memo === memo && hash === rec.manifestSha256
        ? pass(g, "anchor memo is the SHA-256 of the envelope list", hash)
        : fail(g, "anchor memo", `memo "${tx.memo}" is not ${memo}`),
    );
  }
  return out;
}
