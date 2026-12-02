import { siteConfig } from "../config.js";
import { shorten } from "../data/address.js";
import { explorer } from "../data/explorer.js";
import { useLoad } from "../data/useReaders.js";
import { readV2Live, recordedV2, v2Addresses, v2RegistryProposal, type V2Live, type V2Record, type V2Step } from "../data/v2.js";
import { useI18n } from "../i18n/I18n.js";
import { Seal } from "./LedgerSeam.js";
import { ExplorerNote } from "./RecordPair.js";

const links = explorer(siteConfig.explorer);

type LiveState = { status: "loading" } | { status: "error" } | { status: "ready"; value: V2Live };

const DAY_MS = 86_400_000;

function StepRow({ step }: { step: V2Step }) {
  const { t, num, dateParts } = useI18n();
  const ok = step.accepted;
  const outcome =
    step.expect === "accepted"
      ? t("verify.v2.accepted")
      : step.expect === "refused on the Native lane"
        ? t(step.name === "direct-write" ? "verify.v2.refusedDirect" : "verify.v2.refusedNative", { why: step.nativeRefusal ?? "" })
        : step.evmRefusal
          ? t("verify.v2.refusedEvmNamed", { name: step.evmRefusal })
          : t("verify.v2.refusedEvm");
  return (
    <li className="pq-row">
      <p className="pq-head">
        <span>{t(`verify.v2.step.${step.name}`)}</span>
      </p>
      <p className="v2-detail">
        {step.name === "transfer"
          ? t("verify.v2.detailTransfer", { wh: num(step.wh) })
          : t("verify.v2.detail", { wh: num(step.wh), system: step.system, date: dateParts(step.day * DAY_MS + DAY_MS / 2).date })}
      </p>
      <ul className="verify-checks">
        <li className={step.asExpected ? "check-ok" : "check-bad"}>
          <span className="check-mark" aria-hidden="true">
            {ok ? "✓" : "✕"}
          </span>
          <span>{outcome}</span>
        </li>
      </ul>
      <a className="pq-tx" href={links.tx(step.cosmosTx)} target="_blank" rel="noreferrer">
        {t("verify.pq.tx")} <code>{step.cosmosTx.slice(0, 8)}…</code>
      </a>
    </li>
  );
}

export function NativeRulesView({ record, live }: { record: V2Record; live: LiveState }) {
  const { t, num } = useI18n();
  return (
    <div className="verify-report">
      {live.status === "loading" && <p className="records-status">{t("verify.v2.loading")}</p>}
      {live.status === "error" && (
        <p className="records-status" role="alert">
          {t("verify.v2.error")}
        </p>
      )}
      {live.status === "ready" && (
        <div className={`verify-answer verify-${live.value.agree ? "ok" : "bad"}`} role="status">
          <Seal verdict={live.value.agree ? "agree" : "disagree"} className="seal-small" />
          <div>
            <p className="verify-title">{live.value.agree ? t("verify.v2.agree") : t("verify.v2.disagree")}</p>
            <p>
              {t("verify.v2.totals", {
                minted: num(Number(live.value.native.minted)),
                retired: num(Number(live.value.native.retired)),
                n: num(Number(live.value.native.retirements)),
              })}
            </p>
          </div>
        </div>
      )}
      <ul className="pq-list" aria-label={t("verify.v2.listLabel")}>
        {record.steps.map((s) => (
          <StepRow key={s.cosmosTx} step={s} />
        ))}
      </ul>
      <p className="v2-where">
        {t("verify.v2.where", { store: record.proposals.store, allowlist: record.proposals.allowlist })}{" "}
        <a href={links.address(record.registry)} target="_blank" rel="noreferrer">
          <code>{shorten(record.registry)}</code>
        </a>{" "}
        ·{" "}
        <a href={links.address(record.mentariV2)} target="_blank" rel="noreferrer">
          <code>MentariV2 {shorten(record.mentariV2)}</code>
        </a>
      </p>
      <ExplorerNote />
    </div>
  );
}

/**
 * Mentari v2 on the shared receipts book: the signed flow that does not wait for governance (decision 0047). Shown on
 * Verify once `evidence/v2-receipts.json` is recorded.
 */
export function ReceiptsRules() {
  const { t } = useI18n();
  const record = recordedV2("receipts");
  if (!record) return null;
  return (
    <section className="verify pq" id="pq-signed-rules" aria-labelledby="v2r-title">
      <h2 id="v2r-title">{t("verify.v2r.title")}</h2>
      <p className="lede">{t("verify.v2r.lede")}</p>
      <div className="verify-report">
        <ul className="pq-list" aria-label={t("verify.v2.listLabel")}>
          {record.steps.map((s) => (
            <StepRow key={s.cosmosTx} step={s} />
          ))}
        </ul>
        <p className="v2-where">
          <a href={links.address(record.mentariV2)} target="_blank" rel="noreferrer">
            <code>MentariV2Receipts {shorten(record.mentariV2)}</code>
          </a>{" "}
          · {t("verify.v2r.guard")}{" "}
          <a href={links.address(v2Addresses.guard)} target="_blank" rel="noreferrer">
            <code>{shorten(v2Addresses.guard)}</code>
          </a>
        </p>
        <ExplorerNote />
        {!recordedV2("registry") && v2RegistryProposal.id && (
          <p className="v2-detail v2-registry-note">
            {t("verify.v2r.registry", { id: v2RegistryProposal.id })}{" "}
            <a href={v2RegistryProposal.source} target="_blank" rel="noreferrer">
              {t("verify.v2r.registrySource")}
            </a>
            {" · "}
            <a href={v2RegistryProposal.url} target="_blank" rel="noreferrer">
              {t("verify.v2r.registryProposal", { id: v2RegistryProposal.id })}
            </a>
          </p>
        )}
      </div>
    </section>
  );
}

/** "Mentari v2: the Native lane enforces": on Verify, only once the v2 proofs are recorded (decision 0047). */
export function NativeRules() {
  const { t } = useI18n();
  const record = recordedV2("registry");
  const { state } = useLoad(record ? "v2" : null, () =>
    readV2Live({ evmRpc: siteConfig.evmRpc, lcdBase: siteConfig.lcdBase, mentariV2: record!.mentariV2, registry: record!.registry }),
  );
  if (!record) return null;
  const live: LiveState = state.status === "ready" ? { status: "ready", value: state.value } : state.status === "error" ? { status: "error" } : { status: "loading" };
  return (
    <section className="verify pq" id="native-rules" aria-labelledby="v2-title" aria-busy={live.status === "loading"}>
      <h2 id="v2-title">{t("verify.v2.title")}</h2>
      <p className="lede">{t("verify.v2.lede")}</p>
      <NativeRulesView record={record} live={live} />
    </section>
  );
}
