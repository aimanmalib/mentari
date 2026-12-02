import app from "../../config/app.json";
import limits from "../../config/limits.json";
import meter from "../../config/meter.json";

/** Everything the site needs from config/. Pages read this object; nothing here is hard-coded in components. */
export interface SiteConfig {
  evmRpc: string;
  evmChainId: number;
  lcdBase: string;
  receiptsBook: string;
  bridge: string;
  /** The chain's post-quantum key registry precompile (`pqcKeyStatus`), read for the in-browser signature check. */
  pqcKeyRegistry: string;
  /** The chain's ML-DSA-87 verification precompile (`pqcVerify`), called by "Forge a meter reading". */
  pqcVerify: string;
  nativePrefix: string;
  contract: string;
  probe: string;
  /** EVM block to start searching for `Retired` events; 0 means from the first block. */
  deployBlock: number;
  /** `Retired` log search: blocks per `eth_getLogs` call and the most calls per lookup (config/limits.json `evm`). */
  logWindowBlocks: number;
  logMaxWindows: number;
  /** `Retired` log windows asked at once (decision 0053). */
  logConcurrency: number;
  /** How long the `Retired` log search may run before the page shows what it has (decision 0053). */
  logBudgetMs: number;
  refreshSeconds: number;
  agreeCheckLatest: number;
  retirementsPageSize: number;
  demoApi: string;
  /** This server's list of the newest accepted meter readings (decision 0037). */
  readingsApi: string;
  /** This server's cached counters and newest reading, for the home page's first paint (decision 0052). */
  summaryApi: string;
  /** UTC time the daily meter run signs the finished day (config/meter.json `daily.runAtUtc`). */
  meterRunAtUtc: string;
  /** Watt-hours the "Retire now" button retires (config/limits.json `demo.retireWh`). */
  demoRetireWh: number;
  /** Watt-hours the demo account sends to a visitor's wallet (config/limits.json `demo.grantWh`). */
  demoGrantWh: number;
  /** Wallet path: memo on wallet retirements, and the wallet dialog's locale for each site locale. */
  wallet: { memo: string; modalLocales: Record<string, string>; keySetupUqor: string };
  /** Native chain id QoreX signs for, and the gas limit of a retire sent from the Native lane (config/app.json `nativeRoute.retireGas`). */
  chainId: string;
  nativeRetireGas: number;
  /**
   * `tx` takes a Cosmos hash; `evmTx` is this server's redirect for an EVM hash (decision 0033) and `receiptTx` its
   * redirect for the transaction that wrote a receipt (decision 0034).
   */
  explorer: { tx: string; evmTx: string; receiptTx: string; block: string; address: string };
  /**
   * The How it works finding: the Cross-VM reference section that marks Native account → EVM contract as not yet
   * tested, case H's retire sent that way, and one "Retire now" press. Both hashes are Cosmos hashes.
   */
  nativeFinding: { docsUrl: string; caseTx: string; retireTx: string };
  /** Footer links (the public repository, the slides PDF and the README's 3-step check) and the demo video page; an empty video means none yet. */
  /** videoCopy: route of the full-size MP4 on this site (decision 0032); empty = no download link. */
  links: { source: string; slides: string; video: string; videoCopy: string; check: string };
  /** The site's host name, shown in the browser frame around the live ledgers on the home page. */
  siteHost: string;
  /** The demo video copy on this site: its route and size (for the link text). */
  videoCopy: { path: string; bytes: number };
  /** The home page: the FAQ question ids, in order (text in web/locales `home.faq.<id>`). */
  home: { faq: string[] };
  defaultLocale: string;
  locales: string[];
  simulatedMeters: boolean;
  systems: { id: number; label: string }[];
  /** Every Mentari account, for Verify's "No EVM window is open" panel (config/app.json `evmWindows`, decision 0050). */
  evmWindows: { key: string; address: string }[];
  /** Pay and retire (config/limits.json `demo.pay.uqor`): the payment in uqor each press sends to the producer. */
  payUqor: string;
}

export const siteConfig: SiteConfig = {
  evmRpc: app.network.evmRpc,
  evmChainId: app.network.evmChainId,
  lcdBase: app.web.lcdBase,
  receiptsBook: app.native.receiptsBook,
  bridge: app.network.crossVmBridge,
  pqcKeyRegistry: app.network.pqcKeyRegistry,
  pqcVerify: app.network.pqcVerify,
  evmWindows: app.evmWindows.accounts.map(({ key, address }) => ({ key, address })),
  payUqor: limits.demo.pay.uqor,
  nativePrefix: app.web.nativeAddressPrefix,
  contract: app.contracts.mentari,
  probe: app.contracts.atomicityProbe,
  deployBlock: app.contracts.mentariDeployBlock,
  logWindowBlocks: limits.evm.logWindowBlocks,
  logMaxWindows: limits.evm.logMaxWindows,
  logConcurrency: limits.evm.logConcurrency,
  logBudgetMs: limits.evm.logBudgetMs,
  refreshSeconds: app.web.refreshSeconds,
  agreeCheckLatest: app.web.agreeCheckLatest,
  retirementsPageSize: app.web.retirementsPageSize,
  demoApi: app.web.demoApi,
  readingsApi: app.web.readingsApi,
  summaryApi: app.web.summaryApi,
  meterRunAtUtc: meter.daily.runAtUtc,
  demoRetireWh: limits.demo.retireWh,
  demoGrantWh: limits.demo.grantWh,
  wallet: app.web.wallet,
  chainId: app.network.chainId,
  nativeRetireGas: app.nativeRoute.retireGas,
  explorer: app.web.explorer,
  nativeFinding: app.web.nativeFinding,
  links: app.web.links,
  siteHost: new URL(app.web.share.siteUrl).host,
  videoCopy: { path: app.web.links.videoCopy, bytes: app.web.videoCopyFile.bytes },
  home: app.web.home,
  defaultLocale: app.web.defaultLocale,
  locales: app.web.locales,
  simulatedMeters: meter.simulated,
  systems: meter.systems,
};
