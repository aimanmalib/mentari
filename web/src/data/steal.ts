/**
 * Client for `POST /api/demo/steal` (decision 0044): the case K drill, live. The same parser reads the server's answer
 * and recorded case K in `evidence/testnet.json`, so the page shows a recorded run in the same shape when it cannot
 * run one live.
 */
import { FALLBACK_REASONS, type DemoFetch } from "./demo.js";

export const STEAL_ACTIONS = ["bank-send", "evm-retire", "evm-transfer", "evm-window-open", "pq-key-replace"] as const;
export type StealAction = (typeof STEAL_ACTIONS)[number];

export interface StealAttempt {
  action: StealAction;
  lane: "native" | "evm";
  message: string;
  accepted: boolean;
  /** `check`: refused before any block. `block`: included. `rpc`: the EVM node refused it. `receipt`: it was mined. */
  stage: "check" | "block" | "rpc" | "receipt" | "no-answer";
  code: number | null;
  codespace: string | null;
  /** The chain's own words. */
  log: string;
  hash: string | null;
  height: number | null;
}

/** The holder's state as the run reads it. */
export interface StealState {
  balanceUqor: string;
  certificates: string;
  pqcRegisteredSha256: string | null;
  windowLive: boolean;
  sequence: string;
  evmNonce: number;
  retirementsCount: string;
  receiptsBook: string;
}

/** The holder's own fields, in table order. A theft moves at least one of them. */
export const HOLDER_FIELDS = ["balanceUqor", "certificates", "pqcRegisteredSha256", "windowLive", "sequence", "evmNonce"] as const;
/** Counts over every account: shown, not judged, since another visitor may move them during a run. */
export const SHARED_FIELDS = ["retirementsCount", "receiptsBook"] as const;

export interface StealRun {
  account: string;
  evm: string;
  before: StealState;
  after: StealState;
  attempts: StealAttempt[];
  /** Actions the chain accepted. */
  accepted: StealAction[];
  /** None of the holder's own fields moved. */
  unchanged: boolean;
  /** When the recorded run ran; absent on a live answer. */
  ranAt?: string;
}

export const STEAL_REASONS = [...FALLBACK_REASONS, "not-keyed"] as const;
export type StealReason = (typeof STEAL_REASONS)[number];

export type StealOutcome = { kind: "live"; run: StealRun } | { kind: "fallback"; reason: StealReason; retryAfterSeconds?: number };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const STAGES = ["check", "block", "rpc", "receipt", "no-answer"] as const;
const nullable = <T>(v: unknown, ok: (x: unknown) => x is T): T | null | undefined => (v === null ? null : ok(v) ? v : undefined);
const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function attempt(v: unknown): StealAttempt | null {
  if (!isObj(v)) return null;
  const action = STEAL_ACTIONS.find((a) => a === v.action);
  const stage = STAGES.find((s) => s === v.stage);
  const code = nullable(v.code, isNum);
  const codespace = nullable(v.codespace, isStr);
  const hash = nullable(v.hash, isStr);
  const height = nullable(v.height, isNum);
  if (!action || !stage || (v.lane !== "native" && v.lane !== "evm") || typeof v.accepted !== "boolean") return null;
  if (!isStr(v.message) || !isStr(v.log) || code === undefined || codespace === undefined || hash === undefined || height === undefined) return null;
  return { action, lane: v.lane, message: v.message, accepted: v.accepted, stage, code, codespace, log: v.log, hash, height };
}

function state(v: unknown): StealState | null {
  if (!isObj(v)) return null;
  const strs = ["balanceUqor", "certificates", "sequence", "retirementsCount", "receiptsBook"] as const;
  if (!strs.every((k) => isStr(v[k])) || typeof v.windowLive !== "boolean" || !isNum(v.evmNonce)) return null;
  const key = nullable(v.pqcRegisteredSha256, isStr);
  if (key === undefined) return null;
  return {
    balanceUqor: v.balanceUqor as string,
    certificates: v.certificates as string,
    pqcRegisteredSha256: key,
    windowLive: v.windowLive,
    sequence: v.sequence as string,
    evmNonce: v.evmNonce,
    retirementsCount: v.retirementsCount as string,
    receiptsBook: v.receiptsBook as string,
  };
}

/**
 * A run from the server's answer or from recorded case K. Returns null unless all five attempts are there, in order.
 * `accepted` and `unchanged` are worked out here from the attempts and the state, not taken on trust.
 */
export function parseRun(v: unknown): StealRun | null {
  if (!isObj(v) || !isStr(v.account) || !isStr(v.evm) || !Array.isArray(v.attempts)) return null;
  const attempts = v.attempts.map(attempt);
  const before = state(v.before);
  const after = state(v.after);
  if (!before || !after || attempts.some((a) => a === null)) return null;
  const list = attempts as StealAttempt[];
  if (list.map((a) => a.action).join() !== STEAL_ACTIONS.join()) return null;
  return {
    account: v.account,
    evm: v.evm,
    before,
    after,
    attempts: list,
    accepted: list.filter((a) => a.accepted).map((a) => a.action),
    unchanged: HOLDER_FIELDS.every((k) => before[k] === after[k]),
    ...(isStr(v.ranAt) ? { ranAt: v.ranAt } : {}),
  };
}

/** Recorded case K from the evidence file (`{ cases: [...] }`), or null when it is not there. */
export function recordedRun(evidence: unknown): StealRun | null {
  const cases = isObj(evidence) && Array.isArray(evidence.cases) ? evidence.cases : [];
  return parseRun(cases.find((c: unknown) => isObj(c) && c.id === "K"));
}

/** Runs the drill through the server. Never throws: every failure becomes a fallback with a reason the page explains. */
export async function runSteal(fetchFn: DemoFetch, base: string): Promise<StealOutcome> {
  let body: unknown;
  try {
    const res = await fetchFn(`${base}/steal`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    body = await res.json();
  } catch {
    return { kind: "fallback", reason: "unreachable" };
  }
  if (isObj(body) && body.ok === true) {
    const run = parseRun(body);
    return run ? { kind: "live", run } : { kind: "fallback", reason: "unavailable" };
  }
  const reason = STEAL_REASONS.find((r) => isObj(body) && r === body.reason) ?? "unavailable";
  const retry = isObj(body) && isNum(body.retryAfterSeconds) ? { retryAfterSeconds: body.retryAfterSeconds } : {};
  return { kind: "fallback", reason, ...retry };
}
