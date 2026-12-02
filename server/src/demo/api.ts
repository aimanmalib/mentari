import type { DemoLimits } from "../config.js";
import { json, methodNotAllowed, notFound, type Reply } from "../http.js";
import { jobOf, txField, type ChainState, type DemoAction, type DemoChain, type DemoJob, type LedgerCounts, type SendResult } from "./chain.js";
import { allJobs, jobStatus } from "./lanes.js";
import { DemoLimiter, type Refusal } from "./limits.js";
import { noStealChain, unchanged, type StealChain } from "./steal.js";
import { noV2Chain, type V2DemoChain, type V2Kind, type V2PressTarget } from "./v2demo.js";

export const DEMO_MOUNT = "/api/demo";

interface Route {
  action: DemoAction;
  expect: "success" | "revert";
  /** Recorded case the site shows (and re-checks live) when this send cannot run. */
  evidenceCase: string;
}

const ROUTES: Record<string, Route> = {
  "/retire": { action: "retire", expect: "success", evidenceCase: "A" },
  "/case/b": { action: "case-b", expect: "revert", evidenceCase: "B" },
  "/case/c": { action: "case-c", expect: "revert", evidenceCase: "C" },
  "/case/d": { action: "case-d", expect: "revert", evidenceCase: "D" },
  "/pay": { action: "pay", expect: "success", evidenceCase: "J" },
  "/pay/fail": { action: "pay-fail", expect: "revert", evidenceCase: "J2" },
};

export interface DemoRequest {
  method: string;
  url: string;
  ip: string;
  contentType?: string | undefined;
}

type FallbackReason = Refusal | "unavailable" | "low-funds" | "window-closed" | "no-certificates" | "timeout" | "send-failed" | "not-quantum-ready" | "not-keyed";

// Cloudflare sits in front of the site and replaces the body of a 502 or 504 answer with its own text, so the page
// would lose the reason and the transaction hash. Failed and timed-out sends answer 503, which it passes through.
const STATUS: Record<FallbackReason, number> = {
  disabled: 503,
  unavailable: 503,
  "low-funds": 503,
  "window-closed": 503,
  "no-certificates": 503,
  busy: 429,
  "daily-limit": 429,
  "ip-limit": 429,
  timeout: 503,
  "send-failed": 503,
  "not-quantum-ready": 409,
  "not-keyed": 409,
};

class TimedOut extends Error {}

/** `running`, or the refusal `onFail` builds when it throws or outlives `ms`. */
async function withDeadline(running: Promise<Reply>, ms: number, onFail: (reason: "timeout" | "send-failed") => Reply): Promise<Reply> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_ok, fail) => {
    timer = setTimeout(() => fail(new TimedOut()), ms);
  });
  try {
    return await Promise.race([running, deadline]);
  } catch (err) {
    running.catch(() => undefined);
    return onFail(err instanceof TimedOut ? "timeout" : "send-failed");
  } finally {
    clearTimeout(timer);
  }
}

interface RefusalExtra {
  retryAfterSeconds?: number | undefined;
  evmTx?: string | undefined;
  cosmosTx?: string | undefined;
}

/** A send that did not happen. `evidenceCase` names the recorded case the site shows instead, when there is one. */
function refuse(reason: FallbackReason, extra: RefusalExtra = {}, evidenceCase?: string): Reply {
  const headers: Record<string, string> = {};
  if (extra.retryAfterSeconds !== undefined) headers["retry-after"] = String(extra.retryAfterSeconds);
  const fallback = evidenceCase === undefined ? {} : { fallback: { evidenceCase } };
  return json(STATUS[reason], { ok: false, reason, ...extra, ...fallback }, headers);
}

/** The recorded case the classical-key drill shows when it cannot run live. */
const STEAL_CASE = "K";

const GRANT_PATH = /^\/grant\/(0x[0-9a-fA-F]{40})$/;
/** The Mentari v2 buttons (decision 0047): retire against a vintage, or ask for more than it has left. */
const V2_PATH = /^\/v2\/(registry|receipts)\/(retire|over)$/;

/** True when both ledgers moved the way the case says: one more of each on success, no change on revert. */
export function asExpected(route: Pick<Route, "expect">, sent: SendResult, before: LedgerCounts, after: LedgerCounts): boolean {
  // Pay and retire: the payee gains the payment exactly when the retirement goes through, and nothing otherwise.
  const p = sent.payment;
  const paid = p === undefined || BigInt(p.after) === BigInt(p.before) + (route.expect === "success" ? BigInt(p.uqor) : 0n);
  if (route.expect === "success") {
    return paid && sent.status === "success" && after.receipts === before.receipts + 1 && after.retirements === before.retirements + 1;
  }
  return paid && sent.status === "reverted" && after.receipts === before.receipts && after.retirements === before.retirements;
}

function isJson(contentType: string | undefined): boolean {
  return (contentType ?? "").split(";")[0]!.trim().toLowerCase() === "application/json";
}

/**
 * `/api/demo/*`: the "Retire now" button, the three failure buttons, the wallet grant and the classical-key drill
 * (`/steal`). One visitor request = one transaction from the demo account, or one drill of five refused attempts. Ledger sends report the counts before and after, and every refusal of one names
 * the recorded case to show instead.
 */
export class DemoApi {
  readonly #limits: DemoLimits;
  readonly #chain: DemoChain;
  readonly #limiter: DemoLimiter;
  readonly #now: () => number;
  readonly #steal: StealChain;
  readonly #v2: Record<V2PressTarget, V2DemoChain>;
  /** The last chain read for the status route, reused for `statusCacheMs`. */
  #cached: { at: number; state: Promise<ChainState | null> } | undefined;

  constructor(
    limits: DemoLimits,
    chain: DemoChain,
    limiter: DemoLimiter = new DemoLimiter(limits),
    now: () => number = Date.now,
    steal: StealChain = noStealChain,
    v2: Partial<Record<V2PressTarget, V2DemoChain>> = {},
  ) {
    this.#steal = steal;
    this.#v2 = { registry: v2.registry ?? noV2Chain, receipts: v2.receipts ?? noV2Chain };
    this.#limits = limits;
    this.#chain = chain;
    this.#limiter = limiter;
    this.#now = now;
  }

  async handle(req: DemoRequest): Promise<Reply> {
    const q = req.url.indexOf("?");
    const path = (q === -1 ? req.url : req.url.slice(0, q)).slice(DEMO_MOUNT.length);
    if (path === "/status") {
      return req.method === "GET" || req.method === "HEAD" ? this.#status(req.ip) : methodNotAllowed("GET, HEAD");
    }
    if (path === "/steal") {
      if (req.method !== "POST") return methodNotAllowed("POST");
      return isJson(req.contentType) ? this.#drill(req.ip) : json(415, { error: "send content-type: application/json" });
    }
    const v2 = V2_PATH.exec(path);
    if (v2) {
      const [, v2Target, v2Kind] = v2 as unknown as [string, V2PressTarget, V2Kind];
      if (req.method !== "POST") return methodNotAllowed("POST");
      return isJson(req.contentType) ? this.#pressV2(req.ip, v2Target, v2Kind) : json(415, { error: "send content-type: application/json" });
    }
    const grantTo = GRANT_PATH.exec(path)?.[1];
    const route = Object.hasOwn(ROUTES, path) ? ROUTES[path] : undefined;
    if (!route && grantTo === undefined) return notFound();
    if (req.method !== "POST") return methodNotAllowed("POST");
    // A JSON body type makes a cross-site form or fetch preflight, which this server never answers.
    if (!isJson(req.contentType)) return json(415, { error: "send content-type: application/json" });
    return route ? this.#send(req.ip, route) : this.#grant(req.ip, grantTo!);
  }

  /** The chain read, or null when it is not configured or does not answer. */
  #readState(): Promise<ChainState | null> {
    return this.#chain.ready() ? this.#chain.state().catch(() => null) : Promise.resolve(null);
  }

  /**
   * One demo transaction: a ledger send (`route`) or a grant. Shares the limits, the deadline and a fresh check that
   * the job can be sent now (funds, certificates, and the EVM window when the job is on the EVM lane).
   */
  async #run(
    ip: string,
    job: DemoJob,
    evidenceCase: string | undefined,
    work: (commit: () => void, sent: (tx: SendResult) => void) => Promise<Reply>,
  ): Promise<Reply> {
    if (!this.#chain.ready()) return refuse("unavailable", {}, evidenceCase);
    const start = this.#limiter.tryStart(ip);
    if (!start.ok) return refuse(start.reason, { retryAfterSeconds: start.retryAfterSeconds }, evidenceCase);
    const { ticket } = start;
    let sentTx: SendResult | undefined;
    const running = (async (): Promise<Reply> => {
      const now = jobStatus(job, this.#limits, await this.#chain.state());
      if (!now.ready) return refuse(now.reason ?? "unavailable", {}, evidenceCase);
      return work(
        () => ticket.commit(),
        (tx) => {
          sentTx = tx;
        },
      );
    })().finally(() => ticket.release());

    return withDeadline(running, this.#limits.timeoutMs, (reason) => refuse(reason, sentTx === undefined ? {} : txField(sentTx), evidenceCase));
  }

  /**
   * `POST /api/demo/steal`: the case K drill, live (decision 0044). Five attempts on the case K holder signed with its
   * secp256k1 key alone; the answer carries the chain's words for each and the holder's state before and after.
   * Counts against the same limits as the other buttons. It never refuses to show an accepted attempt.
   */
  #drill(ip: string): Promise<Reply> | Reply {
    if (!this.#steal.ready()) return refuse("unavailable", {}, STEAL_CASE);
    const start = this.#limiter.tryStart(ip);
    if (!start.ok) return refuse(start.reason, { retryAfterSeconds: start.retryAfterSeconds }, STEAL_CASE);
    const { ticket } = start;
    const running = (async (): Promise<Reply> => {
      // Without a registered ML-DSA-87 key the holder is an ordinary classical account, and a refusal would prove nothing.
      if (!(await this.#steal.keyed())) return refuse("not-keyed", {}, STEAL_CASE);
      ticket.commit();
      const run = await this.#steal.run();
      const accepted = run.attempts.filter((a) => a.accepted).map((a) => a.action);
      return json(200, { ok: true, action: "steal", ...run, accepted, unchanged: unchanged(run), evidenceCase: STEAL_CASE });
    })().finally(() => ticket.release());
    return withDeadline(running, this.#limits.stealTimeoutMs, (reason) => refuse(reason, {}, STEAL_CASE));
  }

  /**
   * `POST /api/demo/v2/<registry|receipts>/<retire|over>`: one signed retirement through MentariV2 into the Native registry. The
   * answer carries the chain's verdict and, for a refusal, the registry's own words. Same limits as the other buttons;
   * the quota is used only when a transaction is about to be sent.
   */
  #pressV2(ip: string, target: V2PressTarget, kind: V2Kind): Promise<Reply> | Reply {
    const chain = this.#v2[target];
    if (!chain.ready()) return refuse("unavailable");
    const start = this.#limiter.tryStart(ip);
    if (!start.ok) return refuse(start.reason, { retryAfterSeconds: start.retryAfterSeconds });
    const { ticket } = start;
    const running = (async (): Promise<Reply> => {
      const r = await chain.press(kind, () => ticket.commit());
      if (!r) return refuse("no-certificates");
      return json(200, { ok: true, action: `v2-${target}-${kind}`, ...r });
    })().finally(() => ticket.release());
    return withDeadline(running, this.#limits.timeoutMs, (reason) => refuse(reason));
  }

  #send(ip: string, route: Route): Promise<Reply> {
    return this.#run(ip, jobOf(route.action), route.evidenceCase, async (commit, sentTx) => {
      const before = await this.#chain.counts();
      commit();
      const sent = await this.#chain.send(route.action, { retireWh: this.#limits.retireWh });
      sentTx(sent);
      const after = await this.#chain.counts();
      return json(200, {
        ok: true,
        action: route.action,
        expect: route.expect,
        ...txField(sent),
        txStatus: sent.status,
        receipts: { before: before.receipts, after: after.receipts },
        retirements: { before: before.retirements, after: after.retirements },
        ...(sent.payment ? { payment: sent.payment } : {}),
        asExpected: asExpected(route, sent, before, after),
        evidenceCase: route.evidenceCase,
      });
    });
  }

  /**
   * `POST /api/demo/grant/<address>`: the demo account sends `grantWh` certificates to a visitor's wallet, so the
   * visitor can retire from it. The contract only pays quantum-ready accounts; that is checked before any quota is used.
   */
  #grant(ip: string, to: string): Promise<Reply> {
    return this.#run(ip, "grant", undefined, async (commit, sentTx) => {
      if (!(await this.#chain.isQuantumReady(to))) return refuse("not-quantum-ready");
      commit();
      const sent = await this.#chain.grant(to, this.#limits.grantWh);
      sentTx(sent);
      if (sent.status !== "success") return refuse("send-failed", txField(sent));
      return json(200, { ok: true, action: "grant", to, wh: this.#limits.grantWh, ...txField(sent) });
    });
  }

  /**
   * `GET /api/demo/status`: per job, whether it can be sent now, on which lane, and why not. `ready` is true when at
   * least one of the four buttons can send. The chain read is shared for `statusCacheMs`.
   */
  async #status(ip: string): Promise<Reply> {
    const t = this.#now();
    if (!this.#cached || t - this.#cached.at >= this.#limits.statusCacheMs) this.#cached = { at: t, state: this.#readState() };
    const state = await this.#cached.state;
    const jobs = allJobs(this.#limits, state);
    const left = this.#limiter.remaining(ip);
    return json(200, {
      enabled: this.#limits.enabled,
      ready: jobs.retire.ready || jobs.cases.ready,
      busy: this.#limiter.busy,
      remainingToday: left.today,
      remainingForYou: left.forYou,
      ...jobs,
      senderBalanceQor: state?.senderBalanceQor ?? null,
      evmWindow: state?.evmWindow ?? null,
    });
  }
}
