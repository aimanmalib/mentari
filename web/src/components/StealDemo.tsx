import { useEffect, useRef, useState } from "react";
import { siteConfig } from "../config.js";
import { shorten } from "../data/address.js";
import { explorer } from "../data/explorer.js";
import { HOLDER_FIELDS, runSteal, SHARED_FIELDS, type StealAttempt, type StealOutcome, type StealRun, type StealState } from "../data/steal.js";
import { useI18n } from "../i18n/I18n.js";
import { Seal } from "./LedgerSeam.js";
import { ChainLink, ExplorerNote } from "./RecordPair.js";

const links = explorer(siteConfig.explorer);
const browserFetch = (url: string, init?: RequestInit) => fetch(url, init);

type Field = keyof StealState;

/** One state value as the table shows it. */
function useShow() {
  const { t, num } = useI18n();
  return (field: Field, s: StealState): string => {
    const v = s[field];
    if (field === "windowLive") return v ? t("steal.yes") : t("steal.no");
    if (field === "pqcRegisteredSha256") return v === null ? t("steal.noKey") : shorten(String(v), 6, 4);
    if (field === "evmNonce") return num(Number(v));
    return /^\d+$/.test(String(v)) ? num(BigInt(String(v))) : String(v);
  };
}

function StateTable({ run }: { run: StealRun }) {
  const { t } = useI18n();
  const show = useShow();
  const row = (field: Field, judged: boolean) => {
    const same = run.before[field] === run.after[field];
    return (
      <tr key={field} className={judged && !same ? "steal-moved" : undefined}>
        <th scope="row">{t(`steal.field.${field}`)}</th>
        <td data-label={t("steal.colBefore")}>{show(field, run.before)}</td>
        <td data-label={t("steal.colAfter")}>{show(field, run.after)}</td>
        <td data-label={t("steal.colVerdict")}>{same ? t("steal.same") : t("steal.changed")}</td>
      </tr>
    );
  };
  return (
    <div className="steal-state">
      <h3>{t("steal.stateTitle")}</h3>
      <div className="steal-table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">{t("steal.colField")}</th>
              <th scope="col">{t("steal.colBefore")}</th>
              <th scope="col">{t("steal.colAfter")}</th>
              <th scope="col">{t("steal.colVerdict")}</th>
            </tr>
          </thead>
          <tbody>
            {HOLDER_FIELDS.map((f) => row(f, true))}
            {SHARED_FIELDS.map((f) => row(f, false))}
          </tbody>
        </table>
      </div>
      <p className="steal-note">{t("steal.sharedNote")}</p>
    </div>
  );
}

function AttemptRow({ a }: { a: StealAttempt }) {
  const { t, num } = useI18n();
  const stage = t(`steal.stage.${a.stage}`, { height: a.height === null ? "–" : num(a.height) });
  return (
    <li className={`steal-attempt ${a.accepted ? "steal-accepted" : "steal-refused"}`}>
      <div className="steal-attempt-head">
        <span className="steal-badge">{a.accepted ? t("steal.accepted") : t("steal.refused")}</span>
        <div>
          <p className="steal-attempt-title">{t(`steal.action.${a.action}.label`)}</p>
          <p className="steal-attempt-what">{t(`steal.action.${a.action}.what`)}</p>
          <p className="steal-attempt-what">
            <code>{a.message}</code>
          </p>
        </div>
      </div>
      <p className="steal-stage">{stage}</p>
      <p className="steal-says">{t("steal.chainSays")}</p>
      <blockquote lang="en" className="steal-log">
        {a.log}
        {a.code !== null && (
          <span className="steal-code">
            {" "}
            ({a.codespace ? `${a.codespace} ` : ""}code {a.code})
          </span>
        )}
      </blockquote>
      {a.hash && (
        <p className="steal-hash">
          {a.height !== null ? (
            <>
              {t("steal.hashIncluded")}{" "}
              <ChainLink href={links.tx(a.hash)} label={t("records.openTx", { hash: a.hash })}>
                {shorten(a.hash, 8, 6)}
              </ChainLink>
            </>
          ) : (
            <>
              {t("steal.hashNotIncluded")} <code>{shorten(a.hash, 8, 6)}</code>
            </>
          )}
        </p>
      )}
    </li>
  );
}

/** A run, live or recorded: the verdict first, then every attempt with the chain's words, then the account table. */
export function StealResult({ run }: { run: StealRun }) {
  const { t, num } = useI18n();
  const safe = run.accepted.length === 0 && run.unchanged;
  const title =
    run.accepted.length > 0 ? t("steal.verdictBreach", { n: num(run.accepted.length) }) : safe ? t("steal.verdictSafe") : t("steal.verdictMoved");
  return (
    <div className={`steal-result ${safe ? "demo-ok" : "demo-bad"}`} role="status">
      <div className="demo-verdict">
        <Seal verdict={safe ? "agree" : "disagree"} className="seal-small" />
        <div>
          <p className="demo-title">{title}</p>
          <p>
            {t("steal.target")}{" "}
            <ChainLink href={links.address(run.account)} label={t("steal.openAccount", { address: run.account })}>
              {shorten(run.account, 10, 6)}
            </ChainLink>
          </p>
        </div>
      </div>
      <ol className="steal-attempts">
        {run.attempts.map((a) => (
          <AttemptRow key={a.action} a={a} />
        ))}
      </ol>
      <StateTable run={run} />
      <ExplorerNote />
    </div>
  );
}

/**
 * "Steal it with the classical key" (decision 0044). One press runs the case K drill live: five attempts on a funded,
 * ML-DSA-87-keyed testnet account, signed with its secp256k1 key alone. When it cannot run, recorded case K is shown.
 */
export function StealDemo({ recorded }: { recorded: StealRun | null }) {
  const { t, dateTime } = useI18n();
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<StealOutcome | null>(null);
  const out = useRef<HTMLDivElement>(null);

  // The home page links here as /try#steal. The page renders after load, so the browser cannot scroll to it alone.
  useEffect(() => {
    if (location.hash === "#steal") document.getElementById("steal")?.scrollIntoView();
  }, []);

  const press = async () => {
    if (running) return;
    setRunning(true);
    const result = await runSteal(browserFetch, siteConfig.demoApi);
    setOutcome(result);
    setRunning(false);
    out.current?.focus();
  };

  return (
    <section id="steal" className="steal" aria-labelledby="steal-title">
      <div className="steal-intro">
        <h2 id="steal-title">{t("steal.title")}</h2>
        <p>{t("steal.lede")}</p>
        <p className="steal-why">{t("steal.why")}</p>
      </div>
      <button type="button" className="steal-button" onClick={press} disabled={running}>
        <span>{running ? t("steal.running") : t("steal.button")}</span>
        <small>{t("steal.buttonSub")}</small>
      </button>
      <div ref={out} tabIndex={-1} className="steal-out" aria-live="polite">
        {outcome?.kind === "live" && <StealResult run={outcome.run} />}
        {outcome?.kind === "fallback" && (
          <>
            <p className="demo-fallback-reason">
              {t(`tryit.reason.${outcome.reason}`)}{" "}
              {outcome.retryAfterSeconds !== undefined && t("tryit.retryAfter", { minutes: Math.max(1, Math.ceil(outcome.retryAfterSeconds / 60)) })}
            </p>
            {recorded ? (
              <>
                <p>{t("steal.recordedIntro", { date: recorded.ranAt ? dateTime(Date.parse(recorded.ranAt)) : "–" })}</p>
                <StealResult run={recorded} />
              </>
            ) : (
              <p>{t("tryit.noRecord")}</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
