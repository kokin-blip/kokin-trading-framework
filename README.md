# Kokin Trading Framework

Shared TypeScript framework for crypto/market apps, with **kokincrypto** as the
current desktop app: portfolio tracking, allocation, paper trading, strategy
backtests, and guarded automation research. Future apps can reuse the same core
for memecoin-specific workflows, stocks, or other markets.

The edge here is **defensive and informational**: preserve capital, size sanely,
understand risk, and test strategies before trusting them. See
[`CLAUDE.md`](./CLAUDE.md) for the architecture and hard rules, and
[`BUILD_PLAN.md`](./BUILD_PLAN.md) for the ordered task list.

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

Copy `.env.example` to `.env` and set the relevant `KOKINCRYPTO_*` overrides
when needed.

## Architecture in one line

Everything an app shows is a typed object in `src/core`; app shells are thin
renderers of those same structures. `core` never imports from app UI code,
Electron, or React.
