import { useState } from "react";
import { siteConfig } from "../config.js";
import { shorten } from "../data/address.js";
import { explorer } from "../data/explorer.js";
import { recordedV2, runV2, type V2Outcome, type V2Press } from "../data/v2.js";
import { useI18n } from "../i18n/I18n.js";
import { Seal } from "./LedgerSeam.js";
import { ChainLink, ExplorerNote } from "./RecordPair.js";

const links = explorer(siteConfig.explorer);
const DAY_MS = 86_400_000;
const browserFetch = (url: string, init: RequestInit) => fetch(url, init);

/** One press: the verdict in the chain's (and the registry's) words, then the vintage and the holder before and after. */
export function V2PressResult({ press }: { press: V2Press }) {
  const { t, num, dateParts } = useI18n();
  const ok = press.asExpected;
  const title = press.accepted
    ? t("v2demo.acceptedTitle", { wh: num(press.wh) })
    : press.refusal
      ? t("v2demo.refusedTitle")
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
          <p className="steal-says">{t("v2demo.registrySays")}</p>
          <blockquote lang="en" className="steal-log">
            {press.refusal}
            <span className="steal-code">
              {" "}
              ({press.codespace ? `${press.codespace} ` : ""}code {press.code})
            </span>
          </blockquote>
        </>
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
              {row(t("v2demo.vintageRetired", { system: press.vintage.system, date }), num(press.vintage.retiredBefore), num(press.vintage.retiredAfter))}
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

/**
 * "Ask the Native registry yourself" (decision 0047): two buttons on Try it, shown once v2 is live. One retires against
 * a vintage with room; the other asks for one watt-hour more than a vintage has left, which only the Native registry
 * can refuse. When a press cannot run, the reason is shown and the recorded proofs stay on Verify.
 */
export function V2Demo() {
  const { t } = useI18n();
  const [running, setRunning] = useState<"retire" | "over" | null>(null);
  const [outcome, setOutcome] = useState<V2Outcome | null>(null);
  if (!recordedV2()) return null;
  const press = async (kind: "retire" | "over") => {
    if (running) return;
    setRunning(kind);
    setOutcome(await runV2(browserFetch, siteConfig.demoApi, kind));
    setRunning(null);
  };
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
        {outcome?.kind === "fallback" && (
          <p className="demo-fallback-reason">
            {outcome.reason === "no-certificates" ? t("v2demo.noRoom") : t(`tryit.reason.${outcome.reason}`)}{" "}
            {outcome.retryAfterSeconds !== undefined && t("tryit.retryAfter", { minutes: Math.max(1, Math.ceil(outcome.retryAfterSeconds / 60)) })}
          </p>
        )}
      </div>
    </section>
  );
}
