import { siteConfig } from "../config.js";
import type { RegistryState } from "../data/useRegistry.js";
import { useI18n } from "../i18n/I18n.js";
import { Seal, verdictOf } from "./LedgerSeam.js";

/** One line of the chain's answer, for under the action on a phone: "28 retirements · both ledgers agree". */
export function HeroStrip({ state }: { state: RegistryState }) {
  const { t, num } = useI18n();
  const verdict = verdictOf(state);
  const snap = state.status === "loading" ? null : state.snapshot;
  const text =
    verdict === "agree" && snap ? t("home.stripAgree", { n: num(snap.retirementsCount) }) : t(`registry.${verdict}`);
  return (
    <p className={`hero-strip hero-strip-${verdict}`}>
      <Seal verdict={verdict} />
      <span>{text}</span>
    </p>
  );
}

/** The registry's two ledgers, read live, in a browser frame beside the headline (wide screens). */
export function HeroLedger({ state }: { state: RegistryState }) {
  const { t, num } = useI18n();
  const verdict = verdictOf(state);
  const snap = state.status === "loading" ? null : state.snapshot;
  const dash = "–";
  const latest = snap?.pairs[0];
  const matched = snap ? snap.pairs.filter((p) => p.ok).length : undefined;
  return (
    <figure className="browser" aria-label={t("home.frameLabel")}>
      <div className="browser-bar" aria-hidden="true">
        <span className="browser-dots">
          <i />
          <i />
          <i />
        </span>
        <span className="browser-url">{siteConfig.siteHost}</span>
      </div>
      <div className="hero-ledger">
        <div className="hl-lane hl-evm">
          <p className="hl-name">{t("registry.evm")}</p>
          <p className="hl-value">{snap ? t("unit.wh", { value: num(snap.totals.retired) }) : dash}</p>
          <p className="hl-label">{t("registry.retired")}</p>
          <p className="hl-value hl-small">{snap ? num(snap.retirementsCount) : dash}</p>
          <p className="hl-label">{t("registry.retirements")}</p>
        </div>
        <div className={`hl-verdict verdict-${verdict}`}>
          <Seal verdict={verdict} />
          <p>{t(`registry.${verdict}`)}</p>
        </div>
        <div className="hl-lane hl-native">
          <p className="hl-name">{t("registry.native")}</p>
          <p className="hl-value">{matched === undefined ? dash : `${num(matched)} / ${num(snap!.pairs.length)}`}</p>
          <p className="hl-label">{t("registry.matched")}</p>
          <p className="hl-value hl-small">{latest ? `#${num(latest.receiptId)}` : snap ? t("registry.none") : dash}</p>
          <p className="hl-label">{t("registry.latestReceipt")}</p>
        </div>
      </div>
      <figcaption>{t("home.frameCaption")}</figcaption>
    </figure>
  );
}
