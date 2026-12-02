import { EthNativeSigner, generatePqcKeypair, resolveSignBytesVersion, sha256Hex, type PqcKeypair } from "@qorechain/sdk";
import { getAddress, hexToBytes, isAddress, type Address, type Hex } from "viem";
import {
  bankSendMsg,
  keyFingerprint,
  keyReplaceMsg,
  nativeAttempt,
  tryEvm,
  windowOpenMsg,
  type Action,
  type Attempt,
  type KState,
} from "../../../scripts/src/classic-k.js";
import { restLane } from "../../../scripts/src/lane.js";
import { feeForGas, type EncodeObject } from "../../../scripts/src/native.js";
import { mentariDemoAbi } from "../abi.js";
import { evmClients } from "../evm.js";
import { evmKey, keyFileObject, readKeyFile } from "../keyfile.js";
import { accountFromKey, type NativeLaneConfig } from "../native.js";

/**
 * "Steal it with the classical key" (decision 0044): the case K drill (decision 0043), live, on a visitor's press.
 *
 * The server holds ONE key of the case K holder: its secp256k1 key, in `classic-k.json` of the read-only key folder.
 * That is what a quantum attacker could recover from the public key, and nothing more: the holder's ML-DSA-87 key is
 * not on this server. Each press tries the five case K actions with that key alone, in case K's order, and answers
 * with the chain's own words and the holder's state before and after. An accepted attempt is shown as accepted.
 *
 *   classic-k.json  { "privateKey": "0x<32-byte secp256k1 key of the case K holder>" }
 *
 * `pnpm classic-k-key` writes it from the shared accounts file.
 */
export const STEAL_KEY_FILE = "classic-k.json";

/** The `classicK` block of config/app.json, as the live drill uses it, with the Native lane gas limits. */
export interface StealConfig {
  retireWh: number;
  transferWh: number;
  sendUqor: string;
  memo: string;
  window: { blocks: number; maxTxs: number; maxValueQor: string };
  evmGas: number;
  waitSeconds: number;
  decimals: number;
  /** Gas limits of the three Native attempts (`nativeLane.gas`). */
  gas: { send: number; openWindow: number; registerKey: number };
}

/** One press, as the API answers it. Public data only. */
export interface StealRun {
  account: string;
  evm: string;
  /** SHA-256 of the ML-DSA-87 public key made for this press's key-replacement attempt. It is never stored. */
  attackerKeySha256: string;
  before: KState;
  after: KState;
  attempts: Attempt[];
}

export interface StealChain {
  /** False when the key file or the contract address is missing. */
  ready(): boolean;
  /** Whether the holder still has a registered ML-DSA-87 key; without one the drill would prove nothing. */
  keyed(): Promise<boolean>;
  run(): Promise<StealRun>;
}

export const noStealChain: StealChain = {
  ready: () => false,
  keyed: () => Promise.resolve(false),
  run: () => Promise.reject(new Error("the classical-key drill is not configured")),
};

/** The secp256k1 key, or null when the file is not there. A file that is there but wrong is an error. */
export function readStealKey(dir: string | undefined): Hex | null {
  const raw = readKeyFile(dir, STEAL_KEY_FILE);
  if (raw === null) return null;
  const o = keyFileObject(raw, STEAL_KEY_FILE);
  const extra = Object.keys(o).filter((k) => k !== "privateKey");
  // The point of the drill is that this server has the classical key only. A file with more in it is refused.
  if (extra.length > 0) throw new Error(`${STEAL_KEY_FILE}: only privateKey is allowed; found ${extra.join(", ")}`);
  return evmKey(o.privateKey, `${STEAL_KEY_FILE} privateKey`);
}

/** Everything one press reads and sends, behind small functions so the order and the record are tested without a chain. */
export interface StealDeps {
  account: string;
  evmAddress: string;
  /** The holder's 33-byte compressed secp256k1 public key, sent with the key-replacement attempt. */
  ecdsaPubkey: Uint8Array;
  chainId: string;
  state(): Promise<KState>;
  /** Sign `msg` with the secp256k1 key alone and submit it; the chain's answer, or the error when there was none. */
  native(action: Action, msg: EncodeObject, gas: number): Promise<Attempt>;
  evm(action: Action, functionName: "retire" | "transfer", args: readonly unknown[]): Promise<Attempt>;
  /** A fresh ML-DSA-87 key pair for the key-replacement attempt. */
  newKey?: () => PqcKeypair;
}

/** Run the five attempts in case K's order and read the state on both sides. */
export async function runDrill(d: StealDeps, cfg: StealConfig, recipient: { cosmos: string; evm: Address }, denom: string): Promise<StealRun> {
  // A key the attacker makes for this press. It lives in this request only and is never written.
  const attacker = (d.newKey ?? generatePqcKeypair)();
  const before = await d.state();
  const attempts: Attempt[] = [
    await d.native("bank-send", bankSendMsg(d.account, recipient.cosmos, denom, cfg.sendUqor), cfg.gas.send),
    await d.evm("evm-retire", "retire", [BigInt(cfg.retireWh), cfg.memo]),
    await d.evm("evm-transfer", "transfer", [recipient.evm, BigInt(cfg.transferWh)]),
    await d.native("evm-window-open", windowOpenMsg(d.account, cfg.window, cfg.decimals), cfg.gas.openWindow),
    await d.native("pq-key-replace", keyReplaceMsg(d.account, d.ecdsaPubkey, d.chainId, attacker), cfg.gas.registerKey),
  ];
  const after = await d.state();
  return { account: d.account, evm: d.evmAddress, attackerKeySha256: sha256Hex(attacker.publicKey).replace(/^0x/, ""), before, after, attempts };
}

/**
 * The holder's own fields: what a theft would move. `retirementsCount` and `receiptsBook` count every account, so
 * another visitor's press may move them during a drill; they are reported but not judged.
 */
export const HOLDER_FIELDS: readonly (keyof KState)[] = ["balanceUqor", "certificates", "pqcRegisteredSha256", "windowLive", "sequence", "evmNonce"];

/** True when none of the holder's own fields moved. */
export function unchanged(run: Pick<StealRun, "before" | "after">): boolean {
  return HOLDER_FIELDS.every((k) => run.before[k] === run.after[k]);
}

/** The live drill. Stays on `noStealChain` until the key file, the contract and the recipient are there. */
export function liveStealChain(opts: {
  cfg: StealConfig;
  keysDir: string | undefined;
  lane: NativeLaneConfig;
  evmRpc: string;
  evmChainId: number;
  mentari: string;
  /** Who the bank send and the transfer name as recipient: the demo sender. */
  recipient: { cosmos: string; evm: string } | null;
  receipts: () => Promise<number>;
  log?: (line: string) => void;
}): StealChain {
  const log = opts.log ?? ((line: string) => console.log(line));
  if (!isAddress(opts.mentari) || !opts.recipient) return noStealChain;
  let privateKey: Hex | null;
  try {
    privateKey = readStealKey(opts.keysDir);
  } catch (err) {
    log(`classical-key drill: ${(err as Error).message}`);
    return noStealChain;
  }
  if (!privateKey) return noStealChain;
  const recipient = { cosmos: opts.recipient.cosmos, evm: getAddress(opts.recipient.evm) as Address };
  const { pub, wallet } = evmClients(opts.evmRpc, opts.evmChainId, privateKey);
  const mentari = getAddress(opts.mentari) as Address;
  const l = opts.lane;
  const lane = restLane({ rest: l.rest, denom: l.denom, waitMs: l.waitMs, pollMs: l.pollMs });
  // accountFromKey wants an ML-DSA-87 key in its shape, so it gets a throwaway one. Classical mode signs with the
  // secp256k1 key alone and never reads it.
  const account = accountFromKey({ privateKey, pqc: generatePqcKeypair() });
  const holder = account.cosmos;
  const evmAddr = getAddress(wallet.account.address) as Address;
  const read = <T>(functionName: string, args: readonly unknown[] = []) =>
    pub.readContract({ address: mentari, abi: mentariDemoAbi, functionName, args } as never) as Promise<T>;

  const deps: StealDeps = {
    account: holder,
    evmAddress: evmAddr,
    ecdsaPubkey: hexToBytes(account.publicKey as Hex),
    chainId: l.chainId,
    state: async () => {
      const [acct, nonce, balance, status, certificates, retirements, receipts, window] = await Promise.all([
        lane.account(holder),
        pub.getTransactionCount({ address: evmAddr, blockTag: "pending" }),
        lane.balance(holder),
        lane.pqcStatus(holder),
        read<bigint>("balanceOf", [evmAddr]),
        read<bigint>("retirementsCount"),
        opts.receipts(),
        lane.window(holder),
      ]);
      return {
        sequence: String(acct?.sequence ?? 0n),
        evmNonce: nonce,
        balanceUqor: String(balance),
        pqcRegisteredSha256: keyFingerprint(status),
        certificates: String(certificates),
        retirementsCount: String(retirements),
        receiptsBook: String(receipts),
        windowLive: window.live,
      };
    },
    native: async (action, msg, gas) => {
      try {
        const acct = await lane.account(holder);
        if (!acct) throw new Error(`${holder} has no account`);
        const signBytesVersion = await resolveSignBytesVersion({ chainId: l.chainId, rest: l.rest });
        const signer = new EthNativeSigner(account, { signMode: "classical", signBytesVersion });
        const { txRawBytes } = signer.sign({
          chainId: l.chainId,
          messages: [msg],
          fee: feeForGas(l, BigInt(gas)),
          accountNumber: acct.accountNumber,
          sequence: acct.sequence,
        });
        return nativeAttempt(action, msg.typeUrl, await lane.submit(txRawBytes));
      } catch (err) {
        return nativeAttempt(action, msg.typeUrl, err instanceof Error ? err : new Error(String(err)));
      }
    },
    evm: async (action, functionName, args) =>
      tryEvm(
        {
          pub,
          wallet,
          to: mentari,
          abi: mentariDemoAbi,
          gas: BigInt(opts.cfg.evmGas),
          gasPrice: await pub.getGasPrice(),
          waitSeconds: opts.cfg.waitSeconds,
          pollSeconds: Math.max(1, Math.round(l.pollMs / 1000)),
        },
        action,
        functionName,
        args,
      ),
  };
  return {
    ready: () => true,
    keyed: async () => (await lane.pqcStatus(holder)).registered,
    run: () => runDrill(deps, opts.cfg, recipient, l.denom),
  };
}
