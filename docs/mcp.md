# Read Mentari from an AI assistant (QoreChain MCP server)

QoreChain publishes an MCP server, [`@qorechain/mcp`](https://github.com/qorechain/qorechain-mcp), that gives an AI
assistant read access to the chain. It never signs, holds no key and sends nothing. With it, an assistant can check
Mentari's counters and its signatures itself instead of trusting this README.

## Add it

Any MCP client (Claude Desktop, Cursor and others) takes this entry:

```json
{ "mcpServers": { "qorechain": { "command": "npx", "args": ["-y", "@qorechain/mcp@0.1.1", "--network", "testnet"] } } }
```

In Claude Code: `claude mcp add qorechain -- npx -y @qorechain/mcp@0.1.1 --network testnet`.

## What to ask it

| Question | Tool | What to pass |
| --- | --- | --- |
| How many watt-hours has Mentari minted and retired, and how many retirements? | `read_contract` | `to` `0xF5cb2c6048a7CE8c5A7ACcc66eB8efc33942a448`, `function` `minted()`, `retired()` or `retirementsCount()`, `returns` `["uint256"]` |
| Was a "Retire now" press signed with ML-DSA-87? | `get_pq_status` | a Cosmos hash from [`evidence/live.json`](../evidence/live.json), for example `3449E5913A0FE37E00FC47A3133ED45769D907BBE5AC2C118A9EBA15DD727B07` |
| What did one transaction do on both lanes? | `get_transaction` | the same hash |
| Do all of Mentari's accounts have a post-quantum key? | `get_pq_status` | an address from [`evidence/accounts.json`](../evidence/accounts.json) |

A press should come back with `tier` `pqc` (hybrid secp256k1 + ML-DSA-87), one PQC layer and `verified` true.

## The check in this repo

`pnpm mcp-check` ([`scripts/mcp-check.ts`](../scripts/mcp-check.ts)) runs the same server in its own process and talks
to it as an MCP client. It checks that the server offers the three tools above as read-only, reads the three counters
with `read_contract` and compares each with a direct `eth_call` at the same block, and asks `get_pq_status` about the
newest Native press. It exits 0 only when every answer agrees. On 2 December 2026 at block 11148464 it printed 5 of 5:
1,417,797 Wh minted, 19,000 Wh retired, 38 retirements, and the press hybrid-signed and verified.
