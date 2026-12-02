import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { createHandler } from "./app.js";
import { loadServerConfig } from "./config.js";
import { DemoApi } from "./demo/api.js";
import { demoSenderAddresses } from "./demo/keys.js";
import { liveDemoChain, restReceiptsCount } from "./demo/live.js";
import { liveStealChain } from "./demo/steal.js";
import { liveV2Chain, noV2Chain } from "./demo/v2demo.js";
import { loadV2Config } from "../../scripts/src/v2.js";
import { ExplorerLinks } from "./explorer.js";
import { LcdProxy } from "./lcd.js";
import { Readings } from "./readings.js";
import { DailyMeter } from "./meter/daily.js";
import { liveMeterJob } from "./meter/live.js";
import { StaticSite } from "./static.js";
import { contractCounters, Summary } from "./summary.js";
import { publicClient } from "../../scripts/src/rpc.js";
import { VideoCopy } from "./video.js";

const cfg = loadServerConfig();
const webDist = process.env.MENTARI_WEB_DIST ?? fileURLToPath(new URL("../../web/dist/", import.meta.url));
const port = Number(process.env.PORT ?? "8080");
const host = process.env.HOST ?? "0.0.0.0";

// The demo sends live once both contract addresses are set and the demo sender's key file is in the read-only key
// folder; until then every demo request answers with the recorded case to show.
const native = cfg.nativeRoute;
const demoChain = liveDemoChain({
  chain: cfg.demoChain,
  keysDir: process.env.MENTARI_SECRETS_DIR,
  native: {
    lane: native.lane,
    jobs: {
      retire: { enabled: native.demoRetire, gas: native.retireGas },
      cases: { enabled: native.demoCases, gas: native.caseGas },
      grant: { enabled: native.grant, gas: native.grantGas },
    },
    revertCodespace: native.revertCodespace,
  },
});
// The classical-key drill (decision 0044) runs once the case K holder's secp256k1 key file is in the key folder.
// Its bank send and transfer name the demo sender as recipient.
const steal = liveStealChain({
  cfg: cfg.steal,
  keysDir: process.env.MENTARI_SECRETS_DIR,
  lane: native.lane,
  evmRpc: cfg.demoChain.evmRpc,
  evmChainId: cfg.demoChain.evmChainId,
  mentari: cfg.demoChain.mentari,
  recipient: demoSenderAddresses(process.env.MENTARI_SECRETS_DIR),
  receipts: restReceiptsCount({ rest: cfg.demoChain.rest, book: cfg.demoChain.receiptsBook, timeoutMs: cfg.demoChain.restTimeoutMs }),
});
// The Mentari v2 buttons (decision 0047) send only when config/v2.json demo.enabled is on and the demo sender's key file
// has its ML-DSA-87 key.
const v2cfg = loadV2Config();
const v2Chain = (target: "registry" | "receipts") =>
  v2cfg.demo.enabled[target]
    ? liveV2Chain({
        cfg: {
          ...v2cfg.demo,
          target,
          mentariV2: v2cfg.deployments[target].address,
          nativeChainId: v2cfg.nativeChainId,
          firstDay: v2cfg.firstDay,
          rest: cfg.demoChain.rest,
          evmRpc: cfg.demoChain.evmRpc,
          evmChainId: cfg.demoChain.evmChainId,
        },
        keysDir: process.env.MENTARI_SECRETS_DIR,
        lane: native.lane,
      })
    : noV2Chain;
const demo = new DemoApi(cfg.demo, demoChain, undefined, undefined, steal, { registry: v2Chain("registry"), receipts: v2Chain("receipts") });
const lcd = new LcdProxy(cfg);
const explorer = new ExplorerLinks({ ...cfg.explorer, restOrigin: cfg.restOrigin }, lcd);
const readings = new Readings({ ...cfg.readings, restOrigin: cfg.restOrigin }, lcd);
// Counters and the newest reading for the home page's first paint (decision 0052); off until the contract is set.
const summary = cfg.demoChain.mentari
  ? new Summary(cfg.summary, {
      counters: contractCounters(publicClient(cfg.demoChain.evmRpc, cfg.demoChain.evmChainId), cfg.demoChain.mentari),
      newestReading: () => readings.newest(),
    })
  : undefined;
void summary?.value().catch(() => undefined);
// The demo video copy is read from a read-only folder outside the image (decision 0032).
const video = new VideoCopy(cfg.videoCopy, process.env.MENTARI_VIDEO_DIR);
const server = createServer(createHandler({ cfg, lcd, explorer, demo, readings, summary, site: new StaticSite(webDist), video }));
server.listen(port, host, () => {
  console.log(`mentari server on http://${host}:${port} (site ${webDist})`);
});

// The meter job turns on once `contracts.mentari` is set and the meter key file is in the read-only key folder;
// until then the daily run logs that it is off.
const meterJob = liveMeterJob({
  cfg: cfg.meterJob.model,
  chain: cfg.meterJob.chain,
  keysDir: process.env.MENTARI_SECRETS_DIR,
  windowDays: cfg.meterJob.windowDays,
  native: { lane: native.lane, enabled: native.meter, gas: native.attestGas },
});
const meter = new DailyMeter(meterJob, cfg.meter);
void meter.start();

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    meter.stop();
    server.close(() => process.exit(0));
  });
}
