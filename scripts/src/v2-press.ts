/**
 * What one press of a Mentari v2 button returns (decision 0046): the demo server builds it (`server/src/demo/v2demo.ts`)
 * and the site shows it (`web/src/data/v2.ts`). Types only, no imports, so both sides can share it.
 */
export type V2Kind = "retire" | "over";

export interface V2PressResult {
  kind: V2Kind;
  accepted: boolean;
  /** The answer is the one the button exists to show: accepted for `retire`, refused by the registry for `over`. */
  asExpected: boolean;
  cosmosTx: string;
  height: number;
  code: number;
  codespace: string;
  /** The registry's own words when the Native lane refused. */
  refusal: string | null;
  wh: number;
  vintage: { system: number; day: number; minted: number; retiredBefore: number; retiredAfter: number };
  holder: { address: string; before: string; after: string };
}
