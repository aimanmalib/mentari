import { siteConfig } from "../config.js";
import { shorten } from "../data/address.js";
import { explorer } from "../data/explorer.js";
import { readWindows, type WindowState } from "../data/evmWindows.js";
import { useLoad } from "../data/useReaders.js";
import { useI18n } from "../i18n/I18n.js";
import { Seal } from "./LedgerSeam.js";

const links = explorer(siteConfig.explorer);

export function EvmWindowsView({ windows }: { windows: WindowState[] }) {
  const { t, num } = useI18n();
  const open = windows.filter((w) => w.live);
  const closed = open.length === 0;
  return (
    <div className="verify-report">
      <div className={`verify-answer verify-${closed ? "ok" : "bad"}`} role="status">
        <Seal verdict={closed ? "agree" : "disagree"} className="seal-small" />
        <div>
          <p className="verify-title">{t("verify.windows.summary", { closed: num(windows.length - open.length), total: num(windows.length) })}</p>
          <p>{closed ? t("verify.windows.allClosed") : t("verify.windows.someOpen", { n: num(open.length) })}</p>
        </div>
      </div>
      <ul className="verify-checks windows-list" aria-label={t("verify.windows.listLabel")}>
        {windows.map((w) => (
          <li key={w.address} className={w.live ? "check-bad" : "check-ok"}>
            <span className="check-mark" aria-hidden="true">
              {w.live ? "✕" : "✓"}
            </span>
            <span className="windows-row">
              <span className="windows-role">{t(`verify.windows.role.${w.key}`)}</span>{" "}
              <a href={links.address(w.address)} target="_blank" rel="noreferrer">
                <code>{shorten(w.address, 8, 6)}</code>
              </a>
              <span className="windows-state">
                {w.live
                  ? t("verify.windows.open", { block: num(w.expiry) })
                  : w.found
                    ? t("verify.windows.ended", { block: num(w.expiry) })
                    : t("verify.windows.never")}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "No EVM window is open": every Mentari account's EVM window, read live from the chain (decision 0050). */
export function EvmWindows() {
  const { t } = useI18n();
  const { state, reload } = useLoad("windows", () => readWindows((u) => fetch(u), siteConfig.lcdBase, siteConfig.evmWindows));
  return (
    <section className="verify windows" id="windows" aria-labelledby="windows-title" aria-busy={state.status === "loading"}>
      <h2 id="windows-title">{t("verify.windows.title")}</h2>
      <p className="lede">{t("verify.windows.lede")}</p>
      {state.status === "loading" && <p className="records-status">{t("verify.windows.loading")}</p>}
      {state.status === "error" && (
        <div className="records-status" role="alert">
          <p>{t("verify.windows.error")}</p>
          <button type="button" className="button" onClick={reload}>
            {t("registry.retry")}
          </button>
        </div>
      )}
      {state.status === "ready" && <EvmWindowsView windows={state.value} />}
    </section>
  );
}
