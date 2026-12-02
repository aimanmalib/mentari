import type { ForgeRun } from "./forge.js";

/**
 * True when the contract refused at the signature check, naming the system's meter. In its own file so the Try it
 * page can judge a run without loading the forgery's chain and ML-DSA-87 code before a press.
 */
export function refusedAtSignature(run: Pick<ForgeRun, "refusal" | "meter">): boolean {
  return run.refusal?.error === "BadSignature" && String(run.refusal.args[0]).toLowerCase() === run.meter.toLowerCase();
}
