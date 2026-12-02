#!/usr/bin/env bash
# CBOM (CycloneDX 1.6) of the Mentari deployment with QoreScan: the contracts' Solidity, the site's TLS and the live
# PQC key state of every Mentari account on the testnet. Read only, no key. Writes docs/cbom/cbom.json, or the file
# given as the first argument. See docs/cbom/README.md.
set -euo pipefail
cd "$(dirname "$0")/.."
out=${1:-docs/cbom/cbom.json}
site=$(node -p 'new URL(require("./config/repo.json").homepage).host')
# Every account Mentari signs with: the setup accounts in evidence/accounts.json and the case K holder.
mapfile -t addrs < <(node -e '
  const a = require("./evidence/accounts.json").accounts.map((x) => x.cosmos);
  const k = require("./evidence/testnet.json").cases.find((c) => c.id === "K");
  for (const x of [...a, k.account]) console.log(x);')
args=()
for a in "${addrs[@]}"; do args+=(--address "$a"); done
pnpm exec qorescan scan --name mentari --network testnet "${args[@]}" --tls "$site:443" \
  --solidity contracts/src --solidity contracts/src/lib --out "$out"
echo "cbom: ${#addrs[@]} accounts, $site:443, contracts/src -> $out"
