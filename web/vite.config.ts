import react from "@vitejs/plugin-react";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import app from "../config/app.json" with { type: "json" };
import e2e from "./e2e/fixture.json" with { type: "json" };
import en from "./locales/en.json" with { type: "json" };
import ms from "./locales/ms.json" with { type: "json" };
import { shareMeta } from "./share-meta.js";

// @qorechain/wallet-adapter declares no `sideEffects: false`, so importing its index ships every module it has (cosmjs
// crypto, BIP-39 word lists: 1.3 MB more in the wallet chunk). The page uses only its QoreX request checks, which live
// in src/qorex.js of the same package; point the browser build at that module (decision 0048).
const walletAdapterQorex = join(dirname(createRequire(import.meta.url).resolve("@qorechain/wallet-adapter")), "qorex.js");

// The dev server forwards the same paths the Node server answers in production.
const api = process.env.MENTARI_SERVER ?? "http://127.0.0.1:8080";

/** `--mode e2e`: the end-to-end tests need a contract address before one is deployed; they answer every call to it. */
function e2eContract(): Plugin {
  return {
    name: "mentari-e2e-contract",
    enforce: "pre",
    transform(code, id) {
      if (!id.replace(/\\/g, "/").endsWith("/config/app.json")) return null;
      const cfg = JSON.parse(code) as { contracts: { mentari: string } };
      cfg.contracts.mentari = e2e.contract;
      return { code: JSON.stringify(cfg), map: null };
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), shareMeta(app.web, { en, ms }), ...(mode === "e2e" ? [e2eContract()] : [])],
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false, assetsInlineLimit: 0 },
  resolve: { alias: [{ find: /^@qorechain\/wallet-adapter$/, replacement: walletAdapterQorex }] },
  server: { proxy: { "/lcd": api, "/api": api, "/healthz": api } },
}));
