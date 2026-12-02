# Vendored contracts (unmodified copies)

| Path | Source | Licence |
| --- | --- | --- |
| `asset-kit/src/guard/QoreChainHybridHolderGuard.sol`, `asset-kit/src/interfaces/*` | [qorechain/qorechain-asset-kit](https://github.com/qorechain/qorechain-asset-kit) `contracts/src`, commit `7b12e4d2970e6b88da683e75ecee1bfaa3ecc82a` | Apache-2.0 ([`asset-kit/LICENSE`](asset-kit/LICENSE), [`asset-kit/NOTICE`](asset-kit/NOTICE)) |
| `openzeppelin/contracts/access/Ownable.sol`, `Ownable2Step.sol`, `utils/Context.sol` | [OpenZeppelin/openzeppelin-contracts](https://github.com/OpenZeppelin/openzeppelin-contracts) commit `fcbae5394ae8ad52d8e580a3477db99814b9d565` (the one asset-kit pins) | MIT ([`openzeppelin/LICENSE`](openzeppelin/LICENSE)) |

MentariV2 asks a `QoreChainHybridHolderGuard` whether an account may hold certificates (decision 0047). Mentari's guard is
deployed by its deployer, which renounces ownership in the next transaction, so no account can ever be exempted.
