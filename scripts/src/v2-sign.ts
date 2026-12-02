import { classicalKeyFromPrivate, messagePqSignBytes, pqVerify, signMessage } from "@qorechain/qoresign";
import { bytesToHex, hexToBytes, type Hex } from "viem";

/**
 * Signs a MentariV2 claim the way QoreX signs a message (decision 0047): QoreSign's `signMessage` over the plain text
 * the contract shows (`retireText` / `transferText`) for the Native chain id. MentariV2 checks the ML-DSA-87 half with
 * `pqcVerify`; it covers `messagePqSignBytes(chainId, text)`, which must equal the contract's `retireMessage` /
 * `transferMessage` bytes, so the text a wallet shows is exactly what the contract verifies.
 */
export interface V2Signer {
  /** The signer's `qor1` account. */
  cosmos: string;
  /** Its eth_secp256k1 key (the classical half QoreSign signs with, over ADR-36). */
  privateKey: Hex;
  pqSecretKey: Uint8Array;
  pqPublicKey: Uint8Array;
}

export function signV2Text(chainId: string, who: V2Signer, text: string, contractBytes?: Hex): Hex {
  const bytes = messagePqSignBytes(chainId, text);
  if (contractBytes !== undefined && bytesToHex(bytes) !== contractBytes.toLowerCase()) {
    throw new Error("QoreSign's message bytes differ from the contract's: the text or the chain id does not match");
  }
  const sig = signMessage({
    chainId,
    signer: who.cosmos,
    data: text,
    classicalKey: classicalKeyFromPrivate(hexToBytes(who.privateKey), "eth_secp256k1"),
    pqKey: { secretKey: who.pqSecretKey },
  });
  if (!sig.pq) throw new Error("QoreSign returned no ML-DSA-87 signature");
  const pq = Uint8Array.from(Buffer.from(sig.pq.signature, "base64"));
  if (!pqVerify(who.pqPublicKey, bytes, pq)) throw new Error("the ML-DSA-87 signature does not verify under the signer's key");
  return bytesToHex(pq);
}
