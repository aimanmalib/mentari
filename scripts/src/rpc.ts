import { qorechainTestnet } from "@qorechain/evm";
import { createPublicClient, createWalletClient, defineChain, http, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { Wallet } from "./chain.js";

/**
 * On the testnet (9800) the chain takes its id, name, currency and explorer from QoreChain's own definition in
 * `@qorechain/evm`, pointed at `evmRpc` (rebuilt with this package's viem, whose version may differ from the adapter's);
 * any other id (a local node in tests) gets a minimal definition.
 */
function lane(evmRpc: string, evmChainId: number) {
  const rpcUrls = { default: { http: [evmRpc] } };
  const chain =
    evmChainId === qorechainTestnet.id
      ? defineChain({
          id: qorechainTestnet.id,
          name: qorechainTestnet.name,
          nativeCurrency: qorechainTestnet.nativeCurrency,
          blockExplorers: qorechainTestnet.blockExplorers,
          testnet: true,
          rpcUrls,
        })
      : defineChain({
          id: evmChainId,
          name: "qorechain",
          nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
          rpcUrls,
        });
  return { chain, transport: http(evmRpc) };
}

/** A reader on the EVM lane (`network.evmRpc`, `network.evmChainId`). Needs no key. */
export function publicClient(evmRpc: string, evmChainId: number): PublicClient {
  return createPublicClient(lane(evmRpc, evmChainId)) as PublicClient;
}

/** A reader and a signing wallet for one key on the EVM lane. */
export function evmClients(evmRpc: string, evmChainId: number, key: Hex): { pub: PublicClient; wallet: Wallet } {
  const { chain, transport } = lane(evmRpc, evmChainId);
  return {
    pub: createPublicClient({ chain, transport }) as PublicClient,
    wallet: createWalletClient({ chain, transport, account: privateKeyToAccount(key) }) as Wallet,
  };
}
