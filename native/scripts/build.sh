#!/usr/bin/env bash
# Reproducible build of mentari-registry with the CosmWasm optimizer (Docker, x86_64).
# Output: artifacts/mentari_registry.wasm and artifacts/checksums.txt (sha256 of the wasm).
# The same image digest was used by the QoreLease store proposal (#61) on this testnet.
set -euo pipefail
cd "$(dirname "$0")/.."
IMAGE="cosmwasm/optimizer:0.16.1@sha256:b9c92b2900b7ebaab3499203615c1b8589592bc557355ed3432e48851ffde69e"
if [ "$(uname -m)" != "x86_64" ]; then
  echo "Build on x86_64 for the canonical checksum (this host is $(uname -m))." >&2
  exit 1
fi
docker run --rm --cpus="${OPTIMIZER_CPUS:-4}" \
  -v "$PWD":/code \
  --mount type=volume,source="mentari_registry_target",target=/target \
  --mount type=volume,source="mentari_registry_cargo",target=/usr/local/cargo/registry \
  "$IMAGE"
cat artifacts/checksums.txt
ls -l artifacts/*.wasm
