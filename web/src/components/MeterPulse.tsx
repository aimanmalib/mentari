import { siteConfig } from "../config.js";
import { explorer } from "../data/explorer.js";
import type { SiteSummary } from "../data/summary.js";
import { useI18n } from "../i18n/I18n.js";

const links = explorer(siteConfig.explorer);
const DAY_MS = 86_400_000;

/**
 * The meters still running (decision 0052): the newest reading the chain accepted (system, UTC day, watt-hours, the
 * block and its Native transaction) and when the next daily run signs the finished day. Nothing shows until the
 * site's summary names a reading.
 */
export function MeterPulse({ summary }: { summary: SiteSummary | null }) {
  const { t, num, dateParts } = useI18n();
  const r = summary?.reading;
  if (!r) return null;
  const label = siteConfig.systems.find((s) => s.id === r.system)?.label ?? String(r.system);
  return (
    <p className="meter-pulse">
      <span className="meter-pulse-dot" aria-hidden="true" />
      <span>
        {t("home.pulse", {
          system: label,
          date: dateParts(r.day * DAY_MS + DAY_MS / 2).date,
          wh: num(r.wh),
          block: num(r.height),
          time: siteConfig.meterRunAtUtc,
        })}{" "}
        <a href={links.tx(r.cosmosTx)} target="_blank" rel="noopener noreferrer" aria-label={t("home.pulseLabel", { block: num(r.height) })}>
          {t("home.pulseLink")}
        </a>
      </span>
    </p>
  );
}
