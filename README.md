# PumpDeck

Decision-support tool with _protected execution_ for analyzing — and eventually
trading — pump.fun memecoins on Solana. macOS first, Windows later.

The edge here is **defensive and informational** (don't get rugged, don't buy
honeypots, size sanely, react to real signals fast), not out-racing professional
snipers on raw speed. See [`CLAUDE.md`](./CLAUDE.md) for the architecture and the
hard rules, and [`BUILD_PLAN.md`](./BUILD_PLAN.md) for the ordered task list.

## Status

**Phase 0 complete** — project scaffold, the source-of-truth data model
(`src/core/types`), and config + SQLite storage skeletons.

## Develop

```bash
pnpm install
pnpm test        # vitest
pnpm typecheck   # tsc --noEmit
pnpm lint        # eslint
```

Copy `.env.example` to `.env` and set `PUMPDECK_RPC_URL` to a low-latency RPC
provider (a free public RPC is insufficient — see CLAUDE.md §3).

## Architecture in one line

Everything the app shows is a typed object in `src/core`; the CLI and (later) the
Electron UI are thin renderers of those same structures. `core` never imports
from `cli`, `app`, Electron, or React.
