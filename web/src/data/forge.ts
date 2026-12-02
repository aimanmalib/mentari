import { precompiles } from "@qorechain/evm";
import { createPublicClient, decodeErrorResult, encodeFunctionData, http, parseAbi, sha256, type Address, type Hex } from "viem";
import { attestMessage, bytes, decodeReading, type Reading, type ReadingTx } from "./readings.js";

/**
 * "Forge a meter reading" (decision 0045). The browser makes its own ML-DSA-87 key, signs the contract's own attest
 * message for the newest accepted reading's system and day, asks the chain's `pqcVerify` precompile whether that
 * signature is valid for the forger's key (it is), and then runs `Mentari.attest` with it as an `eth_call`: no
 * transaction, nothing signed by a wallet, nothing sent.
 *
 * Every past day is already attested, so on the latest block `attest` would stop at `AlreadyAttested` before it
 * reached the signature. The call therefore runs on the chain as it stood one block before the real reading was
 * accepted: the day was still open, and the only check left between the forgery and a mint is the signature.
 */

const forgeAbi = parseAbi([
  "struct System { address meter; address producer; uint32 capacityW; uint32 firstDay; }",
  "function system(uint32 id) view returns (System)",
  "function maxWh(uint32 capacityW) view returns (uint64)",
  "function attestMessage(uint32 id, uint32 day, uint64 wh) view returns (bytes)",
  "function attested(uint32 id, uint32 day) view returns (bool)",
  "function attest(uint32 id, uint32 day, uint64 wh, bytes sig)",
  "function pqcKeyStatus(address account) view returns (bool registered, uint8 algorithmId, bytes pubkey, bool possessionProven)",
  "error AlreadyAttested(uint32 id, uint32 day)",
  "error BadSignature(address signer)",
  "error BadSignatureLength(uint256 length)",
  "error DayOutOfRange(uint32 day, uint32 firstDay, uint32 today)",
  "error KeyNotProven(address account)",
  "error KeyNotRegistered(address account)",
  "error NotQuantumReady(address account)",
  "error PqcUnavailable()",
  "error UnknownSystem(uint32 id)",
  "error WhOutOfRange(uint64 wh, uint64 max)",
]);

/** What the forgery reads from the chain. `block` pins a read to one height; without it the read is on the latest block. */
export interface ForgeChain {
  system(id: number, block: bigint): Promise<{ meter: string; capacityW: number }>;
  maxWh(capacityW: number, block: bigint): Promise<bigint>;
  /** `Mentari.attestMessage`: the bytes the contract itself will check the signature against. */
  attestMessage(id: number, day: number, wh: bigint, block: bigint): Promise<Hex>;
  attested(id: number, day: number, block: bigint): Promise<boolean>;
  /** The meter's registered ML-DSA-87 public key at `block`, or null. */
  keyOf(account: string, block: bigint): Promise<Hex | null>;
  /** The chain's ML-DSA-87 precompile on the latest block. */
  pqcVerify(pub: Hex, sig: Hex, msg: Hex): Promise<boolean>;
  /** `Mentari.attest` as an `eth_call` at `block`: null when it would succeed, else the revert's error name and arguments. */
  callAttest(id: number, day: number, wh: bigint, sig: Hex, block: bigint): Promise<{ error: string; args: readonly unknown[] } | null>;
}

/** Makes a key pair and signs; the browser's `@qorechain/pqc`, or a stand-in in tests. */
export interface ForgeSigner {
  keygen(): { publicKey: Uint8Array; secretKey: Uint8Array };
  sign(msg: Uint8Array, secretKey: Uint8Array): Uint8Array;
}

export interface ForgeRun {
  /** The newest reading the chain accepted, the one the forgery copies the system and day of. */
  real: Reading;
  /** The block the forged `attest` ran on: one before the real reading's. */
  block: number;
  meter: string;
  meterKeySha256: string | null;
  forgerKeySha256: string;
  /** What the forgery claims: the most this system may report for one day. */
  wh: bigint;
  /** The contract's own message equals the one this page builds. */
  messageMatches: boolean;
  /** The day was still open at `block`, so `attest` could only stop at the signature. */
  dayOpen: boolean;
  /** The chain's `pqcVerify` on the forger's key, message and signature. */
  pqcValid: boolean;
  /** The contract's answer: null = it would have minted. */
  refusal: { error: string; args: readonly unknown[] } | null;
}

const hex = (b: Uint8Array): Hex => `0x${Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")}`;
const fingerprint = (h: Hex) => sha256(h).slice(2);

export { refusedAtSignature } from "./forgeVerdict.js";

/** The forgery, start to end. Throws when there is no accepted reading to copy, or the chain cannot be read. */
export async function forgeReading(
  readings: ReadingTx[],
  chain: ForgeChain,
  signer: ForgeSigner,
  opts: { chainId: number; contract: string },
): Promise<ForgeRun> {
  const real = readings
    .map(decodeReading)
    .filter((r): r is Reading => r !== null)
    .sort((a, b) => b.height - a.height)[0];
  if (!real) throw new Error("no accepted reading to copy");
  const block = BigInt(real.height - 1);
  const s = await chain.system(real.id, block);
  const [wh, meterKey, dayOpen] = await Promise.all([chain.maxWh(s.capacityW, block), chain.keyOf(s.meter, block), chain.attested(real.id, real.day, block).then((a) => !a)]);
  const message = await chain.attestMessage(real.id, real.day, wh, block);
  const forger = signer.keygen();
  const sig = hex(signer.sign(bytes(message), forger.secretKey));
  const forgerPub = hex(forger.publicKey);
  const [pqcValid, refusal] = await Promise.all([chain.pqcVerify(forgerPub, sig, message), chain.callAttest(real.id, real.day, wh, sig, block)]);
  return {
    real,
    block: Number(block),
    meter: s.meter,
    meterKeySha256: meterKey ? fingerprint(meterKey) : null,
    forgerKeySha256: fingerprint(forgerPub),
    wh,
    messageMatches: message.toLowerCase() === attestMessage(opts.chainId, opts.contract, { id: real.id, day: real.day, wh }).toLowerCase(),
    dayOpen,
    pqcValid,
    refusal,
  };
}

/** Live reads over the public EVM JSON-RPC endpoint (`config/app.json` network). */
/**
 * The live chain. `pqcVerify` goes through QoreChain's EVM adapter (`@qorechain/evm` `precompiles.pqcVerify`, the
 * precompile at 0x…0A01). The key read stays on this file's ABI: the adapter's `pqcKeyStatus` returns three fields and
 * leaves out `possessionProven`, which Mentari requires, and it cannot pin a block.
 */
export function liveForgeChain(rpcUrl: string, contract: string, keyRegistry: string): ForgeChain {
  const c = createPublicClient({ transport: http(rpcUrl, { retryCount: 1, timeout: 15_000 }) });
  const read = <T>(address: string, functionName: string, args: readonly unknown[], blockNumber?: bigint) =>
    c.readContract({ address: address as Address, abi: forgeAbi, functionName, args, ...(blockNumber === undefined ? {} : { blockNumber }) } as never) as Promise<T>;
  return {
    system: async (id, block) => {
      const s = await read<{ meter: string; capacityW: number }>(contract, "system", [id], block);
      return { meter: s.meter, capacityW: Number(s.capacityW) };
    },
    maxWh: (capacityW, block) => read<bigint>(contract, "maxWh", [capacityW], block),
    attestMessage: (id, day, wh, block) => read<Hex>(contract, "attestMessage", [id, day, wh], block),
    attested: (id, day, block) => read<boolean>(contract, "attested", [id, day], block),
    keyOf: async (account, block) => {
      const [registered, alg, pubkey, proven] = await read<readonly [boolean, number, Hex, boolean]>(keyRegistry, "pqcKeyStatus", [account], block);
      return registered && proven && alg === 1 ? pubkey : null;
    },
    pqcVerify: (pub, sig, msg) => precompiles.pqcVerify(c, { pubkey: pub, signature: sig, message: msg }),
    callAttest: async (id, day, wh, sig, block) => {
      const data = encodeFunctionData({ abi: forgeAbi, functionName: "attest", args: [id, day, wh, sig] });
      try {
        await c.request({ method: "eth_call", params: [{ to: contract as Address, data }, `0x${block.toString(16)}`] });
        return null;
      } catch (err) {
        const revert = revertData(err);
        if (!revert) throw err;
        const d = decodeErrorResult({ abi: forgeAbi, data: revert });
        return { error: d.errorName, args: d.args ?? [] };
      }
    },
  };
}

/** The revert bytes in a JSON-RPC error, wherever the client put them. */
function revertData(err: unknown): Hex | null {
  for (let e: unknown = err, i = 0; e && i < 6; e = (e as { cause?: unknown }).cause, i++) {
    const d = (e as { data?: unknown }).data;
    if (typeof d === "string" && /^0x[0-9a-fA-F]{8,}$/.test(d)) return d as Hex;
    const m = /(0x[0-9a-fA-F]{8,})/.exec(String((e as { details?: unknown }).details ?? ""));
    if (m) return m[1] as Hex;
  }
  return null;
}
