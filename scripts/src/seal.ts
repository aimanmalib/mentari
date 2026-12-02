import { envelopeToText, open, parseEnvelope, recipientHint, seal, type SealKeyPair, type SealRecipient } from "@qorechain/qoreseal";
import { createHash } from "node:crypto";

/**
 * QoreSeal for site details (decision 0046). A real renewable-energy registry holds the address and owner of every
 * generating site, which is personal data. Mentari keeps those details off chain and out of the clear: each system's
 * details are sealed with ML-KEM-1024 to the key the registrar published in the chain's KEM key registry
 * (`MsgRegisterKEMKey`), and only a SHA-256 of the sealed envelopes goes on chain, in the memo of one hybrid-signed
 * Native transaction from the registrar. Anyone can check that an envelope is the one anchored and that it is addressed
 * to the registrar's registered key; only the registrar can open it.
 */

/** The `seal` block of config/seal.json. */
export interface SealConfig {
  /** The role whose KEM key the details are sealed to. */
  role: string;
  /** QoreSeal purpose string, bound into every key-encryption key. */
  purpose: string;
  /** Index for `deriveSealKeys` from the shared phrase (the role's account index, so each role has its own). */
  sealIndex: number;
  /** Prefix of the anchor memo; the manifest hash follows it. */
  memoPrefix: string;
  /** Gas limits of the KEM key registration and of the anchor transaction (a 1 uqor send to self with the memo). */
  gas: { registerKem: number; anchor: number };
  /** A key whose seed is published on purpose, so anyone can open the sample envelope and see the open path work. */
  sampleReader: { label: string; seedHex: string };
}

/** One site's details, as the registrar's private file holds them. Never written to the repository. */
export interface SiteDetails {
  system: number;
  label: string;
  owner: string;
  address: string;
  postcode: string;
  /** Says the details are invented: the meters are simulated (config/meter.json `simulated`). */
  note: string;
}

/** One sealed envelope as evidence/seal.json lists it. */
export interface EnvelopeRecord {
  /** System id, or 0 for the sample envelope. */
  system: number;
  label: string;
  file: string;
  bytes: number;
  sha256: string;
  /** Who can open it, by role or by the sample reader's label. */
  recipients: string[];
}

/** Additional data authenticated with each envelope: binds it to this chain, this contract and this site. */
export function siteAad(chainId: string, contract: string, label: string): Uint8Array {
  return new TextEncoder().encode(`mentari|${chainId}|${contract.toLowerCase()}|site:${label}`);
}

export function sha256Hex(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The manifest the anchor commits to: one `label:sha256` line per envelope, in the order listed. */
export function manifestText(envelopes: readonly Pick<EnvelopeRecord, "label" | "sha256">[]): string {
  return envelopes.map((e) => `${e.label}:${e.sha256}`).join("\n");
}

export function anchorMemo(prefix: string, envelopes: readonly Pick<EnvelopeRecord, "label" | "sha256">[]): string {
  return `${prefix}${sha256Hex(manifestText(envelopes))}`;
}

/** The manifest hash in an anchor memo, or null when the memo is not one. */
export function parseAnchorMemo(prefix: string, memo: string): string | null {
  if (!memo.startsWith(prefix)) return null;
  const hash = memo.slice(prefix.length);
  return /^[0-9a-f]{64}$/.test(hash) ? hash : null;
}

/** Whether entry `i` of an envelope is addressed to `mlkemPublicKey` (QoreSeal recipient hint). */
export function addressedTo(envelope: Uint8Array, mlkemPublicKey: Uint8Array): boolean {
  const parsed = parseEnvelope(envelope);
  const hint = recipientHint(parsed.salt, mlkemPublicKey);
  return parsed.entries.some((e) => e.hint.length === hint.length && e.hint.every((b, i) => b === hint[i]));
}

export interface SealedSite {
  record: EnvelopeRecord;
  text: string;
}

/**
 * Seal one site's details (ML-KEM-1024 only: the registrar has no X25519 recipient card) and check the result opens
 * with the registrar's keys before it is written anywhere.
 */
export function sealSite(args: {
  chainId: string;
  contract: string;
  purpose: string;
  site: Pick<SiteDetails, "system" | "label">;
  plaintext: Uint8Array;
  recipients: { name: string; key: SealRecipient }[];
  check: SealKeyPair;
  file: string;
}): SealedSite {
  const aad = siteAad(args.chainId, args.contract, args.site.label);
  const envelope = seal({
    chainId: args.chainId,
    purpose: args.purpose,
    recipients: args.recipients.map((r) => r.key),
    plaintext: args.plaintext,
    aad,
    mode: "mlkem",
  });
  const back = open({ chainId: args.chainId, purpose: args.purpose, envelope, keys: args.check, aad });
  if (Buffer.compare(Buffer.from(back), Buffer.from(args.plaintext)) !== 0) throw new Error("sealed envelope did not open");
  const text = envelopeToText(envelope);
  return {
    text,
    record: {
      system: args.site.system,
      label: args.site.label,
      file: args.file,
      bytes: envelope.length,
      sha256: sha256Hex(envelope),
      recipients: args.recipients.map((r) => r.name),
    },
  };
}

/** Invented details for the three simulated systems, used when the registrar's private file does not exist yet. */
export function sampleSites(systems: readonly { id: number; label: string }[]): SiteDetails[] {
  const streets = ["Jalan Mentari 3", "Lorong Suria 12", "Persiaran Cahaya 7"];
  return systems.map((s, i) => ({
    system: s.id,
    label: s.label,
    owner: `Simulated owner ${s.label}`,
    address: `${streets[i % streets.length]}, Shah Alam, Selangor`,
    postcode: `40${String(100 + i * 50)}`,
    note: "Invented details for a simulated meter (config/meter.json).",
  }));
}
