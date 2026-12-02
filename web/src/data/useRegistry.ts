import { useCallback, useEffect, useRef, useState } from "react";
import { siteConfig } from "../config.js";
import { loadRegistry } from "./load.js";
import { fetchSummary, type SiteSummary } from "./summary.js";
import { siteMode as mode } from "./useReaders.js";
import type { RegistrySnapshot } from "./types.js";

export type RegistryState =
  | { status: "loading" }
  | { status: "ready"; snapshot: RegistrySnapshot; refreshing: boolean }
  | { status: "error"; snapshot: RegistrySnapshot | null };

/**
 * Reads the registry, then again every `refreshSeconds` while the tab is visible. In live mode it also asks this site's
 * server for its cached summary once, so the page has numbers to show while its own check runs (decision 0052).
 */
export function useRegistry(): { state: RegistryState; reload(): void; summary: SiteSummary | null } {
  const [state, setState] = useState<RegistryState>({ status: "loading" });
  const [summary, setSummary] = useState<SiteSummary | null>(null);
  const last = useRef<RegistrySnapshot | null>(null);
  const busy = useRef(false);

  const reload = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    if (last.current) setState({ status: "ready", snapshot: last.current, refreshing: true });
    loadRegistry(siteConfig, mode)
      .then((snapshot) => {
        last.current = snapshot;
        setState({ status: "ready", snapshot, refreshing: false });
      })
      .catch(() => setState({ status: "error", snapshot: last.current }))
      .finally(() => {
        busy.current = false;
      });
  }, []);

  useEffect(() => {
    if (mode === "live") void fetchSummary(siteConfig.summaryApi).then(setSummary);
    reload();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, siteConfig.refreshSeconds * 1000);
    return () => clearInterval(timer);
  }, [reload]);

  return { state, reload, summary };
}
