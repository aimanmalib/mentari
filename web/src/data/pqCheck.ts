import { mldsa87 } from "@qorechain/pqc";
import type { SignatureJob } from "./readings.js";

/** ML-DSA-87 (FIPS 204) verification with QoreChain's `@qorechain/pqc`, on the calling thread. It never throws. */
export function verifyNow(jobs: SignatureJob[]): boolean[] {
  return jobs.map((j) => mldsa87.verify(j.pub, j.msg, j.sig));
}
