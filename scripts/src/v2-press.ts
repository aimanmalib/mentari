/**
 * What one press of a Mentari v2 button returns (decision 0047): the demo server builds it (`server/src/demo/v2demo.ts`)
 * and the site shows it (`web/src/data/v2.ts`). Types only, no imports, so both sides can share it.
 */
export type V2Kind = "retire" | "over";
/** `registry`: MentariV2 on Mentari's own Native registry. `receipts`: MentariV2Receipts on the shared receipts book. */
export type V2PressTarget = "registry" | "receipts";

export interface V2PressResult {
  target: V2PressTarget;
  kind: V2Kind;
  accepted: boolean;
  /** The answer is the one the button exists to show: accepted for `retire`, refused for `over`. */
  asExpected: boolean;
  cosmosTx: string;
  height: number;
  code: number;
  codespace: string;
  /** Who refused: the Native registry (in its own words) or the EVM contract (the error's name). */
  refusedBy: "native" | "evm" | null;
  refusal: string | null;
  /** The plain text the holder's ML-DSA-87 key signed (QoreSign message format around it). */
  signedText: string;
  /** The Native receipt id of an accepted retirement (the registry's id, or the receipts book's). */
  receiptId: number | null;
  wh: number;
  vintage: { system: number; day: number; minted: number; retiredBefore: number; retiredAfter: number };
  holder: { address: string; before: string; after: string };
}
