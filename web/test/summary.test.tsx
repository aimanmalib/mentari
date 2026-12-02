import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import en from "../locales/en.json";
import ms from "../locales/ms.json";
import { HeroLedger, HeroStrip } from "../src/components/HeroLedger.js";
import { LedgerSeam } from "../src/components/LedgerSeam.js";
import { MeterPulse } from "../src/components/MeterPulse.js";
import { fetchSummary, parseSummary } from "../src/data/summary.js";
import { I18nProvider } from "../src/i18n/I18n.js";

const render = (el: ReactElement, locale = "en") => renderToStaticMarkup(<I18nProvider locale={locale}>{el}</I18nProvider>);
const body = {
  minted: "1417797",
  retired: "19500",
  supply: "1398297",
  retirementsCount: 39,
  latestReceipt: 124,
  block: 11150000,
  reading: { system: 3, day: 20788, wh: "65107", height: 11116550, cosmosTx: "529C86D8E6878C0ABD37E233D24AD0F5DFC5307E0F752400F8B771C4C4B2A1B1" },
  readAt: "2026-12-02T15:02:30.000Z",
};
const summary = parseSummary(body)!;

describe("the site's summary on the home page (decision 0052)", () => {
  it("parses the server's answer and refuses a malformed one", () => {
    expect(summary.totals.minted).toBe(1417797n);
    expect(summary.reading?.wh).toBe(65107n);
    expect(parseSummary({ ...body, minted: "x" })).toBeNull();
    expect(parseSummary({ ...body, reading: { ...body.reading, cosmosTx: "0xabc" } })!.reading).toBeNull();
    expect(parseSummary(null)).toBeNull();
  });

  it("returns null instead of throwing when the server is down or answers an error", async () => {
    expect(await fetchSummary("/api/summary", async () => { throw new Error("offline"); })).toBeNull();
    expect(await fetchSummary("/api/summary", async () => new Response("{}", { status: 502 }))).toBeNull();
    expect((await fetchSummary("/api/summary", async () => new Response(JSON.stringify(body))))?.retirementsCount).toBe(39);
  });

  it("fills both ledgers with the summary while the browser checks, says so in UTC, and still claims no agreement", () => {
    const html = render(<LedgerSeam state={{ status: "loading" }} onRetry={() => {}} summary={summary} />);
    expect(html).toContain("1,417,797 Wh");
    expect(html).toContain("#124");
    expect(html).toContain("Numbers as this site read them at 15:02 UTC");
    expect(html).toContain(en.registry.checking);
    expect(html).not.toContain(en.registry.agree);
    const hero = render(<HeroLedger state={{ status: "loading" }} summary={summary} />);
    expect(hero).toContain("19,500 Wh");
    expect(render(<HeroStrip state={{ status: "loading" }} summary={summary} />)).toContain("39 retirements (this site&#x27;s last reading)");
  });

  it("shows dashes without a summary, as before", () => {
    const html = render(<LedgerSeam state={{ status: "loading" }} onRetry={() => {}} />);
    expect(html).not.toContain("Wh</dd>");
    expect(html).not.toContain("early-note");
  });

  it("names the newest meter reading, its block and Native transaction, and the next run, in both languages", () => {
    const html = render(<MeterPulse summary={summary} />);
    expect(html).toContain("system C");
    expect(html).toContain("65,107 Wh at block 11,116,550");
    expect(html).toContain("00:20 UTC");
    expect(html).toContain(`/tx/${body.reading.cosmosTx}`);
    expect(render(<MeterPulse summary={summary} />, "ms")).toContain(ms.home.pulseLink);
    expect(render(<MeterPulse summary={null} />)).toBe("");
  });
});
