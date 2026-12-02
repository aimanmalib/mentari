import { useState, type FormEvent } from "react";
import { siteConfig } from "../config.js";
import { explorer } from "../data/explorer.js";
import { checkSeal, isRegistrarSeed, openWithSeed, seal, sealRecord, type Opened, type SealRecord, type SealReport } from "../data/seal.js";
import { useLoad } from "../data/useReaders.js";
import { useI18n } from "../i18n/I18n.js";

const links = explorer(siteConfig.explorer);

function Row({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className={ok ? "check-ok" : "check-bad"}>
      <span className="check-mark" aria-hidden="true">
        {ok ? "✓" : "✕"}
      </span>
      <span>{children}</span>
    </li>
  );
}

function OpenedList({ opened }: { opened: Opened[] }) {
  const { t } = useI18n();
  return (
    <div className="sealed-opened">
      {opened.map((o) => (
        <dl key={o.label} aria-label={t("seal.openedLabel", { label: o.label })}>
          <div>
            <dt>{t("seal.field.site")}</dt>
            <dd>{o.label}</dd>
          </div>
          {(["owner", "address", "postcode", "note"] as const).map((f) =>
            o.fields[f] ? (
              <div key={f}>
                <dt>{t(`seal.field.${f}`)}</dt>
                <dd>{o.fields[f]}</dd>
              </div>
            ) : null,
          )}
        </dl>
      ))}
    </div>
  );
}

export function SealedSitesView({ rec, report }: { rec: SealRecord; report: SealReport }) {
  const { t, num } = useI18n();
  const [sample, setSample] = useState<Opened[] | null>(null);
  const [seed, setSeed] = useState("");
  const [mine, setMine] = useState<Opened[] | null>(null);
  const [seedError, setSeedError] = useState<"" | "not-registrar" | "decrypt">("");
  const sites = rec.envelopes.filter((e) => e.system > 0);
  const sampleEnv = rec.envelopes.filter((e) => e.system === 0);
  const allOk =
    report.keyOnChain &&
    report.envelopes.every((e) => e.sameBytes && e.toRegistrar) &&
    report.anchor.inBlock && report.anchor.hybrid && report.anchor.byRegistrar && report.anchor.memoMatches;

  const openSample = () => setSample(openWithSeed(seal.sampleReader.seedHex, rec, sampleEnv));
  const openMine = (e: FormEvent) => {
    e.preventDefault();
    setMine(null);
    if (!isRegistrarSeed(seed, rec)) return setSeedError("not-registrar");
    try {
      setMine(openWithSeed(seed, rec, sites));
      setSeedError("");
    } catch {
      setSeedError("decrypt");
    }
  };

  return (
    <div className="verify-report">
      <div className={`verify-answer verify-${allOk ? "ok" : "bad"}`} role="status">
        <div>
          <p className="verify-title">{allOk ? t("seal.allOk", { n: num(sites.length) }) : t("seal.notOk")}</p>
          <p>{t("seal.privacy")}</p>
        </div>
      </div>
      <ul className="verify-checks">
        <Row ok={report.keyOnChain}>
          {t("seal.key", { height: num(report.keyHeight ?? 0) })}{" "}
          {rec.registrar.registerTx && (
            <a href={links.tx(rec.registrar.registerTx)} target="_blank" rel="noreferrer">
              <code>{rec.registrar.registerTx.slice(0, 8)}…</code>
            </a>
          )}
        </Row>
        {report.envelopes.map((e) => (
          <Row key={e.label} ok={e.sameBytes && e.toRegistrar}>
            {e.system > 0 ? t("seal.envelope", { label: e.label, bytes: num(e.bytes) }) : t("seal.envelopeSample", { bytes: num(e.bytes) })}
          </Row>
        ))}
        <Row ok={report.anchor.inBlock && report.anchor.hybrid && report.anchor.byRegistrar}>
          {t("seal.anchor", { height: num(report.anchor.height ?? 0) })}{" "}
          <a href={links.tx(rec.anchor.tx)} target="_blank" rel="noreferrer">
            <code>{rec.anchor.tx.slice(0, 8)}…</code>
          </a>
        </Row>
        <Row ok={report.anchor.memoMatches}>{t("seal.memo")}</Row>
      </ul>
      <div className="sealed-actions">
        <button type="button" className="button button-quiet" onClick={openSample}>
          {t("seal.openSample")}
        </button>
        {sample && <OpenedList opened={sample} />}
      </div>
      <form className="sealed-registrar" onSubmit={openMine}>
        <label htmlFor="seal-seed">{t("seal.seedLabel")}</label>
        <p className="sealed-hint" id="seal-seed-hint">{t("seal.seedHint")}</p>
        <div className="verify-row">
          <input
            id="seal-seed"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={seed}
            onChange={(e) => setSeed(e.target.value)}
            aria-describedby={seedError ? "seal-seed-error" : "seal-seed-hint"}
            aria-invalid={seedError !== ""}
          />
          <button type="submit" className="button button-solid">
            {t("seal.openMine")}
          </button>
        </div>
        {seedError && (
          <p id="seal-seed-error" className="field-error">
            {t(`seal.error.${seedError}`)}
          </p>
        )}
        {mine && <OpenedList opened={mine} />}
      </form>
    </div>
  );
}

/** "Site details, sealed to the registrar": QoreSeal envelopes checked against the chain (decision 0046). */
export function SealedSites() {
  const { t } = useI18n();
  const rec = sealRecord;
  const { state, reload } = useLoad(rec ? "seal" : null, () => checkSeal((u) => fetch(u), siteConfig.lcdBase, rec!, seal.memoPrefix));
  if (!rec) return null;
  return (
    <section className="verify sealed" id="sealed" aria-labelledby="seal-title" aria-busy={state.status === "loading"}>
      <h2 id="seal-title">{t("seal.title")}</h2>
      <p className="lede">{t("seal.lede")}</p>
      {state.status === "loading" && <p className="records-status">{t("seal.loading")}</p>}
      {state.status === "error" && (
        <div className="records-status" role="alert">
          <p>{t("seal.error.read")}</p>
          <button type="button" className="button" onClick={reload}>
            {t("registry.retry")}
          </button>
        </div>
      )}
      {state.status === "ready" && <SealedSitesView rec={rec} report={state.value} />}
    </section>
  );
}
