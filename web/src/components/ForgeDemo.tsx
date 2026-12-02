import { useState } from "react";
import { siteConfig } from "../config.js";
import { shorten } from "../data/address.js";
import { explorer } from "../data/explorer.js";
import type { ForgeRun } from "../data/forge.js";
import { refusedAtSignature } from "../data/forgeVerdict.js";
import { useI18n } from "../i18n/I18n.js";
import { Seal } from "./LedgerSeam.js";
import { ChainLink, ExplorerNote } from "./RecordPair.js";

const links = explorer(siteConfig.explorer);
const DAY_MS = 86_400_000;

/** The forgery in this browser. The ML-DSA-87 code and the chain client load only on a press. */
async function forgeNow(): Promise<ForgeRun> {
  const [{ mldsa87 }, { forgeReading, liveForgeChain }, { fetchReadings }] = await Promise.all([
    import("@qorechain/pqc"),
    import("../data/forge.js"),
    import("../data/readings.js"),
  ]);
  const txs = await fetchReadings((url) => fetch(url), siteConfig.readingsApi);
  const chain = liveForgeChain(siteConfig.evmRpc, siteConfig.contract, siteConfig.pqcKeyRegistry, siteConfig.pqcVerify);
  return forgeReading(txs, chain, { keygen: () => mldsa87.keygen(), sign: (m, sk) => mldsa87.sign(sk, m, { hedged: true }) }, {
    chainId: siteConfig.evmChainId,
    contract: siteConfig.contract,
  });
}

type State = { kind: "idle" } | { kind: "running" } | { kind: "done"; run: ForgeRun } | { kind: "failed" };

/** One forgery: the real reading it copies, the forger's valid signature, and the contract's answer. */
export function ForgeResult({ run }: { run: ForgeRun }) {
  const { t, num, dateParts } = useI18n();
  const atSig = refusedAtSignature(run);
  const verdict = run.refusal === null ? "accepted" : atSig ? "refused" : "other";
  const date = dateParts(run.real.day * DAY_MS).date;
  const system = siteConfig.systems.find((s) => s.id === run.real.id)?.label ?? String(run.real.id);
  return (
    <div className={`forge-result ${verdict === "refused" ? "demo-ok" : "demo-bad"}`} role="status">
      <div className="demo-verdict">
        <Seal verdict={verdict === "refused" ? "agree" : "disagree"} className="seal-small" />
        <div>
          <p className="demo-title">{t(`forge.verdict.${verdict}`)}</p>
          <p>{t("forge.verdictSub")}</p>
        </div>
      </div>
      <ol className="forge-steps">
        <li>
          <p className="forge-step-title">{t("forge.step.real")}</p>
          <p>
            {t("forge.realLine", { system, date, wh: num(run.real.wh), block: num(run.real.height) })}{" "}
            <ChainLink href={links.tx(run.real.cosmosTx)} label={t("records.openTx", { hash: run.real.cosmosTx })}>
              {shorten(run.real.cosmosTx, 8, 6)}
            </ChainLink>
          </p>
        </li>
        <li>
          <p className="forge-step-title">{t("forge.step.sign")}</p>
          <p>{t("forge.signLine", { wh: num(run.wh), system, date })}</p>
          <dl className="forge-keys">
            <dt>{t("forge.forgerKey")}</dt>
            <dd>
              <code>{shorten(run.forgerKeySha256, 10, 6)}</code>
            </dd>
            <dt>{t("forge.meterKey")}</dt>
            <dd>
              <code>{run.meterKeySha256 ? shorten(run.meterKeySha256, 10, 6) : "–"}</code>
            </dd>
          </dl>
          <p className="forge-note">{run.messageMatches ? t("forge.messageMatches") : t("forge.messageDiffers")}</p>
        </li>
        <li className={run.pqcValid ? "forge-pass" : "forge-fail"}>
          <p className="forge-step-title">{t("forge.step.pqc")}</p>
          <p>
            <strong>{run.pqcValid ? t("forge.pqcValid") : t("forge.pqcInvalid")}</strong>
          </p>
        </li>
        <li className={verdict === "refused" ? "forge-fail" : "forge-pass"}>
          <p className="forge-step-title">{t("forge.step.attest", { block: num(run.block) })}</p>
          <p>
            {run.refusal === null ? (
              <strong>{t("forge.attestAccepted")}</strong>
            ) : (
              <>
                <strong>{t("forge.attestRefused")}</strong> <code>{`${run.refusal.error}(${run.refusal.args.map(String).join(", ")})`}</code>
              </>
            )}
          </p>
          <p className="forge-note">{run.dayOpen ? t("forge.whyBlock") : t("forge.dayClosed")}</p>
        </li>
      </ol>
      <ExplorerNote />
    </div>
  );
}

/**
 * "Forge a meter reading" (decision 0045): the browser makes an ML-DSA-87 key, signs a reading for a real system and
 * day, and asks the contract to accept it with an `eth_call`. Nothing is sent and no wallet is needed.
 */
export function ForgeDemo() {
  const { t } = useI18n();
  const [state, setState] = useState<State>({ kind: "idle" });
  const press = async () => {
    if (state.kind === "running") return;
    setState({ kind: "running" });
    try {
      setState({ kind: "done", run: await forgeNow() });
    } catch {
      setState({ kind: "failed" });
    }
  };
  return (
    <section id="forge" className="steal forge" aria-labelledby="forge-title">
      <div className="steal-intro">
        <h2 id="forge-title">{t("forge.title")}</h2>
        <p>{t("forge.lede")}</p>
      </div>
      <button type="button" className="steal-button" onClick={press} disabled={state.kind === "running"}>
        <span>{state.kind === "running" ? t("forge.running") : t("forge.button")}</span>
        <small>{t("forge.buttonSub")}</small>
      </button>
      <div className="steal-out" aria-live="polite">
        {state.kind === "done" && <ForgeResult run={state.run} />}
        {state.kind === "failed" && <p className="demo-fallback-reason">{t("forge.failed")}</p>}
      </div>
    </section>
  );
}
