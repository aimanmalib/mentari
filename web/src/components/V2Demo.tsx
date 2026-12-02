import { useState } from "react";
import { siteConfig } from "../config.js";
import { shorten } from "../data/address.js";
import { explorer } from "../data/explorer.js";
import { recordedV2, runV2, type V2Outcome, type V2Press, type V2Target } from "../data/v2.js";
import { useI18n } from "../i18n/I18n.js";
import { Seal } from "./LedgerSeam.js";
import { ChainLink, ExplorerNote } from "./RecordPair.js";

const links = explorer(siteConfig.explorer);
const DAY_MS = 86_400_000;
const browserFetch = (url: string, init: RequestInit) => fetch(url, init);

/** One press: the verdict, what the key signed, then the vintage and the holder before and after. */
export function V2PressResult({ press }: { press: V2Press }) {
  const { t, num, dateParts } = useI18n();
  const ok = press.asExpected;
  const title = press.accepted
    ? t(`v2demo.acceptedTitle.${press.target}`, { wh: num(press.wh), id: press.receiptId === null ? "–" : num(press.receiptId) })
    : press.refusedBy === "native"
      ? t("v2demo.refusedTitle")
      : press.refusedBy === "evm"
        ? t("v2demo.refusedEvmTitle")
        : t("v2demo.otherTitle", { code: press.code });
  const date = dateParts(press.vintage.day * DAY_MS + DAY_MS / 2).date;
  const row = (label: string, before: string, after: string) => (
    <tr>
      <th scope="row">{label}</th>
      <td data-label={t("steal.colBefore")}>{before}</td>
      <td data-label={t("steal.colAfter")}>{after}</td>
    </tr>
  );
  return (
    <div className={`steal-result ${ok ? "demo-ok" : "demo-bad"}`} role="status">
      <div className="demo-verdict">
        <Seal verdict={ok ? "agree" : "disagree"} className="seal-small" />
        <div>
          <p className="demo-title">{title}</p>
          <p>{t("v2demo.asked", { wh: num(press.wh), system: press.vintage.system, date })}</p>
        </div>
      </div>
      {press.refusal && (
        <>
          <p className="steal-says">{press.refusedBy === "native" ? t("v2demo.registrySays") : t("v2demo.contractSays")}</p>
          <blockquote lang="en" className="steal-log">
            {press.refusal}
            <span className="steal-code">
              {" "}
              ({press.codespace ? `${press.codespace} ` : ""}code {press.code})
            </span>
          </blockquote>
        </>
      )}
      {press.signedText && (
        <details className="v2-signed" open={press.target === "receipts"}>
          <summary>{t("v2demo.signedSummary")}</summary>
          <pre lang="en">{press.signedText}</pre>
          <p className="steal-note">{t("v2demo.signedNote")}</p>
        </details>
      )}
      <div className="steal-state">
        <div className="steal-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">{t("steal.colField")}</th>
                <th scope="col">{t("steal.colBefore")}</th>
                <th scope="col">{t("steal.colAfter")}</th>
              </tr>
            </thead>
            <tbody>
              {row(t(`v2demo.vintageRetired.${press.target}`, { system: press.vintage.system, date }), num(press.vintage.retiredBefore), num(press.vintage.retiredAfter))}
              {row(t("v2demo.holderHolds"), num(Number(press.holder.before)), num(Number(press.holder.after)))}
            </tbody>
          </table>
        </div>
        <p className="steal-note">{t("v2demo.minted", { wh: num(press.vintage.minted) })}</p>
      </div>
      <p className="steal-hash">
        {t("steal.hashIncluded")}{" "}
        <ChainLink href={links.tx(press.cosmosTx)} label={t("records.openTx", { hash: press.cosmosTx })}>
          {shorten(press.cosmosTx, 8, 6)}
        </ChainLink>
      </p>
      <ExplorerNote />
    </div>
  );
}

function Fallback({ outcome }: { outcome: Extract<V2Outcome, { kind: "fallback" }> }) {
  const { t } = useI18n();
  return (
    <p className="demo-fallback-reason">
      {outcome.reason === "no-certificates" ? t("v2demo.noRoom") : t(`tryit.reason.${outcome.reason}`)}{" "}
      {outcome.retryAfterSeconds !== undefined && t("tryit.retryAfter", { minutes: Math.max(1, Math.ceil(outcome.retryAfterSeconds / 60)) })}
    </p>
  );
}

function usePress(target: V2Target) {
  const [running, setRunning] = useState<"retire" | "over" | null>(null);
  const [outcome, setOutcome] = useState<V2Outcome | null>(null);
  const press = async (kind: "retire" | "over") => {
    if (running) return;
    setRunning(kind);
    setOutcome(await runV2(browserFetch, siteConfig.demoApi, target, kind));
    setRunning(null);
  };
  return { running, outcome, press };
}

/**
 * "Retire with your post-quantum signature" (decision 0047): the demo account signs a retirement claim with its
 * ML-DSA-87 key, in QoreSign's message format, and MentariV2Receipts checks it with pqcVerify; the classical key and
 * the sending account play no part. Shown once the receipts deployment's proofs are recorded.
 */
export function V2SignedRetire() {
  const { t } = useI18n();
  const { running, outcome, press } = usePress("receipts");
  if (!recordedV2("receipts")) return null;
  return (
    <section id="pq-retire" className="steal" aria-labelledby="pq-retire-title">
      <div className="steal-intro">
        <h2 id="pq-retire-title">{t("v2demo.signed.title")}</h2>
        <p>{t("v2demo.signed.lede")}</p>
      </div>
      <button type="button" className="steal-button" onClick={() => press("retire")} disabled={running !== null}>
        <span>{running ? t("v2demo.running") : t("v2demo.signed.button")}</span>
        <small>{t("v2demo.signed.buttonSub")}</small>
      </button>
      <div tabIndex={-1} className="steal-out" aria-live="polite">
        {outcome?.kind === "live" && <V2PressResult press={outcome.press} />}
        {outcome?.kind === "fallback" && <Fallback outcome={outcome} />}
      </div>
    </section>
  );
}

/**
 * "Ask Mentari's own Native contract to over-retire" (decision 0047): shown once the registry deployment's proofs are
 * recorded. One button asks for one watt-hour more than a vintage has left, which only the Native registry can refuse.
 */
export function V2Demo() {
  const { t } = useI18n();
  const { running, outcome, press } = usePress("registry");
  if (!recordedV2("registry")) return null;
  return (
    <section id="v2" className="steal" aria-labelledby="v2-demo-title">
      <div className="steal-intro">
        <h2 id="v2-demo-title">{t("v2demo.title")}</h2>
        <p>{t("v2demo.lede")}</p>
      </div>
      <div className="v2-buttons">
        <button type="button" className="steal-button" onClick={() => press("over")} disabled={running !== null}>
          <span>{running === "over" ? t("v2demo.running") : t("v2demo.overButton")}</span>
          <small>{t("v2demo.overSub")}</small>
        </button>
        <button type="button" className="button" onClick={() => press("retire")} disabled={running !== null}>
          {running === "retire" ? t("v2demo.running") : t("v2demo.retireButton")}
        </button>
      </div>
      <div tabIndex={-1} className="steal-out" aria-live="polite">
        {outcome?.kind === "live" && <V2PressResult press={outcome.press} />}
        {outcome?.kind === "fallback" && <Fallback outcome={outcome} />}
      </div>
    </section>
  );
}
