import { envelopeFromText, fromHex, open, parseEnvelope, recipientHint, sealKeysFromSeed } from "@qorechain/qoreseal";
import { sha256 } from "viem";
import sealConfig from "../../../config/seal.json";

/**
 * Sealed site details on Verify (decision 0046). The browser checks, from the public REST endpoint through this
 * site's read-only proxy: the registrar's ML-KEM-1024 key on chain is the recorded one; each envelope bundled with the
 * site is the recorded bytes and is addressed to that key; the anchor transaction is in a block, hybrid-signed by
 * the registrar, and its memo is the SHA-256 of the envelope list. It can open the sample envelope with the published
 * sample reader key, and the real ones with the registrar's QoreSeal seed, which stays in the browser.
 */

export interface SealEnvelope {
  system: number;
  label: string;
  file: string;
  bytes: number;
  sha256: string;
  recipients: string[];
}

export interface SealRecord {
  chainId: string;
  contract: string;
  purpose: string;
  registrar: { role: string; cosmos: string; kemSha256: string; registerTx: string | null };
  sampleReader: { label: string; mlkemSha256: string };
  envelopes: SealEnvelope[];
  manifestSha256: string;
  anchor: { tx: string; height: number; memo: string };
}

const records = import.meta.glob("../../../evidence/seal.json", { eager: true, import: "default" });
const texts = import.meta.glob("../../../evidence/seal/*.qseal", { eager: true, query: "?raw", import: "default" });

export const seal = sealConfig.seal;
export const sealRecord: SealRecord | null = (Object.values(records)[0] as SealRecord | undefined) ?? null;

/** The bundled text of an envelope by its repository path, or null when it is not in the build. */
export function envelopeText(file: string): string | null {
  const hit = Object.entries(texts).find(([path]) => path.endsWith(`/${file}`));
  return hit ? String(hit[1]).trim() : null;
}

const enc = new TextEncoder();
export const hex = (b: Uint8Array | string) => sha256(typeof b === "string" ? enc.encode(b) : b).slice(2);

export function siteAad(chainId: string, contract: string, label: string): Uint8Array {
  return enc.encode(`mentari|${chainId}|${contract.toLowerCase()}|site:${label}`);
}

export function manifestHash(envelopes: readonly Pick<SealEnvelope, "label" | "sha256">[]): string {
  return hex(envelopes.map((e) => `${e.label}:${e.sha256}`).join("\n"));
}

function hintMatches(envelope: Uint8Array, key: Uint8Array): boolean {
  const p = parseEnvelope(envelope);
  const h = recipientHint(p.salt, key);
  return p.entries.some((e) => e.hint.every((b, i) => b === h[i]));
}

export type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface EnvelopeCheck {
  label: string;
  system: number;
  bytes: number;
  /** The bundled file hashes to the recorded SHA-256. */
  sameBytes: boolean;
  /** Its recipient hint names the registrar's key as read from the chain. */
  toRegistrar: boolean;
}

export interface SealReport {
  keyOnChain: boolean;
  keyHeight: number | null;
  envelopes: EnvelopeCheck[];
  anchor: { inBlock: boolean; height: number | null; hybrid: boolean; byRegistrar: boolean; memoMatches: boolean };
}

const HYBRID = "/qorechain.pqc.v1.PQCHybridSignature";
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" ? (x as Record<string, unknown>) : {});
const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function checkSeal(get: Fetcher, lcdBase: string, rec: SealRecord, prefix: string): Promise<SealReport> {
  const kemRes = await get(`${lcdBase}/qorechain/pqc/v1/kem/${rec.registrar.cosmos}`);
  if (!kemRes.ok) throw new Error(`kem: HTTP ${kemRes.status}`);
  const kem = obj(await kemRes.json());
  const k = obj(kem.key);
  const key = kem.found === true && typeof k.public_key === "string" ? b64(k.public_key) : null;
  const keyOnChain = key !== null && hex(key) === rec.registrar.kemSha256;

  const envelopes = rec.envelopes.map((e): EnvelopeCheck => {
    const text = envelopeText(e.file);
    let bytes: Uint8Array | null = null;
    try {
      bytes = text ? envelopeFromText(text) : null;
    } catch {
      bytes = null;
    }
    return {
      label: e.label,
      system: e.system,
      bytes: e.bytes,
      sameBytes: bytes !== null && bytes.length === e.bytes && hex(bytes) === e.sha256,
      toRegistrar: bytes !== null && key !== null && hintMatches(bytes, key),
    };
  });

  const txRes = await get(`${lcdBase}/cosmos/tx/v1beta1/txs/${rec.anchor.tx}`);
  const anchor = { inBlock: false, height: null as number | null, hybrid: false, byRegistrar: false, memoMatches: false };
  if (txRes.ok) {
    const d = obj(await txRes.json());
    const body = obj(obj(d.tx).body);
    const resp = obj(d.tx_response);
    const ext = [...((body.extension_options as unknown[]) ?? []), ...((body.non_critical_extension_options as unknown[]) ?? [])];
    const senders = ((body.messages as unknown[]) ?? []).map((m) => obj(m).from_address);
    anchor.inBlock = resp.code === 0;
    anchor.height = Number(resp.height) || null;
    anchor.hybrid = ext.some((x) => obj(x)["@type"] === HYBRID);
    anchor.byRegistrar = senders.length > 0 && senders.every((s) => s === rec.registrar.cosmos);
    anchor.memoMatches = body.memo === `${prefix}${manifestHash(rec.envelopes)}` && body.memo === rec.anchor.memo;
  } else if (txRes.status !== 404) throw new Error(`tx: HTTP ${txRes.status}`);
  return { keyOnChain, keyHeight: key ? Number(k.registered_height) || null : null, envelopes, anchor };
}

export type Opened = { label: string; fields: Record<string, string> };

/** Open envelopes with a QoreSeal seed (64 hex characters). Throws "not-hex" or "decrypt" for the page to word. */
export function openWithSeed(seedHex: string, rec: SealRecord, which: readonly SealEnvelope[]): Opened[] {
  const clean = seedHex.trim().toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{64}$/.test(clean)) throw new Error("not-hex");
  const keys = sealKeysFromSeed(fromHex(clean));
  return which.map((e) => {
    const text = envelopeText(e.file);
    if (!text) throw new Error("decrypt");
    let plain: Uint8Array;
    try {
      plain = open({ chainId: rec.chainId, purpose: rec.purpose, envelope: envelopeFromText(text), keys, aad: siteAad(rec.chainId, rec.contract, e.label) });
    } catch {
      throw new Error("decrypt");
    }
    const parsed = obj(JSON.parse(new TextDecoder().decode(plain)));
    return { label: e.label, fields: Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, String(v)])) };
  });
}

/** Whether a seed is the registrar's: its ML-KEM-1024 public key hashes to the recorded key. */
export function isRegistrarSeed(seedHex: string, rec: SealRecord): boolean {
  const clean = seedHex.trim().toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{64}$/.test(clean)) return false;
  return hex(sealKeysFromSeed(fromHex(clean)).mlkemPublicKey) === rec.registrar.kemSha256;
}
