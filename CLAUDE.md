# CLAUDE.md — Project Context

> Project: **Kokin Trading Framework**. A shared TypeScript trading/portfolio
> framework. The current desktop app is **kokincrypto** (a.k.a. kokintrader): a
> long-term, **Coinbase-centric crypto portfolio, allocation, tax, and paper-trading
> tool**. USD-denominated, slow cadence (minutes → daily), no edge/timing claims in
> the default path.
>
> Claude Code: read this file in full before writing any code. It defines the
> architecture, the data model, and the hard rules. `BUILD_PLAN.md` has the roadmap;
> the **living build log is the Obsidian vault** (`Documents/Obsidian Vault/kokintrader/`,
> note `04 - Build Progress & Next Phase` is the source of truth for status).

> **History / the pivot.** This app began as **PumpDeck**, a Solana / pump.fun memecoin
> analyzer + trader. It was **deliberately pivoted** to the Coinbase portfolio tool and
> the entire memecoin engine (risk/deployer/ingestion/pipeline/sentiment/on-chain
> execution, the CLI, the pump.fun UI) was **retired and deleted**. That code is
> preserved on the **`kokinmemecoin`** branch (and `archive/memecoin`) for a possible
> future standalone memecoin app. **Do not reintroduce memecoin concepts** (pump.fun,
> Solana trading, rug/honeypot checks, deployer profiling, MEV/arbitrage, holder-velocity)
> into this app. SOL appears here only as one tradeable Coinbase major and as a
> supported read-only on-chain wallet chain — not as a memecoin venue.

---

## 1. What this is (and what it is not)

A **decision-support tool with (paper-only, for now) protected execution** — not a
guaranteed money-maker. The realistic edge for a solo builder is *defensive and
informational*: preserve capital, understand cost basis and tax, size and allocate
sanely, react to slow blue-chip signals, and prove any strategy in paper/backtests
before trusting it. Any automated trading is the **last** thing built and the **most
constrained**; **LIVE execution is hard-disabled** and only unlocks on evidence (§6).

Build conservatively. Surface risk; never promise returns.

## 1A. Cost constraint — free / open-source only

kokincrypto runs on **free APIs and open-source tooling only**. No feature in the
default path may require a paid subscription or metered service.

- Free/keyless primary providers: **Coinbase** public REST (`api.exchange.coinbase.com`
  for products/stats/candles), **CoinGecko** free tier (fallback pricing/metadata,
  market caps), **DefiLlama** (yields), **alternative.me** (Fear & Greed), and public
  chain endpoints (`blockstream.info`, public ETH/SOL RPC) for read-only wallet import.
- Any keyed or quota-limited integration must be **optional, off by default**, injected
  behind an interface, and must **fail safe** — return `null` / degrade when the key or
  quota is absent, never block or error the core path. The **Coinbase authed account
  import** (read-only API key → real balances/fills) and the **Gemini-backed Iznob
  advisor** are the models: no key → that feature goes dark, everything else still works.
- A future opt-in "intuition" layer (news / social / on-chain flows) may add paid/metered
  RPC or API sources — but only behind the same off-by-default, fail-safe interface, never
  in the free default path.

## 2. Core architectural principle — Single Source of Truth

**Every piece of information the app shows the user is backed by a typed data
structure, and the automation/decision engine reads from that same structure.**

There is no display-only information. The UI is a pure *render* of core data structures;
it never holds data the engine lacks, and the engine never acts on data the user can't see.

- All computed facts live as typed objects in `src/core` (source of truth — see §5).
- The engines (portfolio, allocation, tax, execution/strategy, alerts) read/write those types.
- The Electron renderer is a **thin renderer** of those types via the
  provider→main→IPC→preload→polled-UI pattern — nothing more.
- If you find yourself formatting a value for display that isn't already a field on a core
  type, stop and add it to the type first.

## 3. Tech stack (decisions are made — do not re-litigate)

- **Language:** TypeScript everywhere. Node 20+ (dev on 24). `strict` mode on.
- **Package manager:** pnpm. (One lockfile, never mix with npm/yarn.)
- **Testing:** vitest. Pure `core` functions are tested headless.
- **App shell:** Electron + React + Vite + TypeScript.
  - **All logic lives in `src/core` and must never import from Electron or React.** The
    shell is swappable; the core is not. (Keeps a Tauri future open.)
- **Market data:** Coinbase primary (spot, candles, tradeable universe via `/products`);
  CoinGecko as an optional fallback + market-cap source, behind the `PriceSource` /
  `AssetCatalog` interfaces. All external HTTP goes through `src/core/http`.
- **On-chain reads (optional):** read-only public-address balance import for BTC
  (blockstream REST) and ETH/SOL (public JSON-RPC). Keyless, native-asset only, cost
  basis starts at $0. This is portfolio import, NOT trading.
- **Local storage:** SQLite via `better-sqlite3` (tax-lot ledger, disposals, allocation
  targets, settings, alerts, paper state, snapshots). Migrations are ordered + append-only.
- **Secrets:** OS keychain via `keytar`. Never store keys in code, config files, or logs.

> ⚠️ **better-sqlite3 / keytar are native modules.** The Electron ABI and the Node (vitest)
> ABI differ. `pnpm app:dev` runs `electron-rebuild` for Electron; running `pnpm test`
> afterward needs `pnpm rebuild better-sqlite3` for Node (or run only non-DB tests). CI
> handles this; locally it's the known "rebuild dance."

## 4. Repo structure

```
/src
  /core              # framework-agnostic brain. NO UI, NO Electron/React imports.
    /types           # shared data model — THE source of truth (see §5)
    /config          # config schema + loader (base currency, cost-basis, band, prefs)
    /secrets         # keytar wrapper behind the SecretStore interface
    /http            # HTTP client + per-domain rate limiter (no direct fetch elsewhere)
    /cache           # generic TTL cache (lru-cache)
    /concurrency     # p-limit semaphore
    /storage         # sqlite layer + ordered migrations
    /market          # Coinbase/CoinGecko adapters, catalog, candles, long-term signals,
                     # Fear & Greed, yields, on-chain + Coinbase account import
    /portfolio       # pure engines: cost basis (FIFO/LIFO/HIFO/avg), holdings,
                     # allocation, rebalance plan (estimateOnly), tax summary
    /execution       # paper-first strategy + sim: autotrade, paper-account/-wallet,
                     # signal-tilt, momentum, strategy-backtest, trade-costs, sizing
    /alerts          # pure alert rule engine (drift / regime / big move) + cooldown
    /advisor         # Iznob Buddy — scripted help + optional Gemini Q&A (fail-safe)
  /app
    /main            # Electron main: adapters, IPC handlers, DB/HTTP lifecycle, timers
    /renderer        # React UI — thin renderer of core types over IPC
/tests
CLAUDE.md
BUILD_PLAN.md
```

Dependency rule: `app` depends on `core`. **`core` depends on neither Electron nor React.**

## 5. The core data model (source of truth)

Implemented in `src/core/types/portfolio.ts` — treat that file's doc comments as the spec.
The shape, in three layers:

- **Layer 1 — stored ledger (source of truth):** `TaxLot` (one acquisition: quantity,
  remaining, costUsd, acquiredAt, `source: 'coinbase'|'manual'|'onchain'`, externalId) and
  `Disposal` (a realized sale matched against lots → proceeds, cost basis, realized P&L,
  short/long term, `CostBasisMethod`). These are the atoms of cost basis and tax.
- **Layer 2 — derived views (computed from lots + live prices, never stored):** `Holding`
  (per-asset aggregate + live value + unrealized P&L), `AllocationSlice`/`Allocation`
  (actual vs target weight + drift), `RebalancePlan`/`RebalanceTrade` (**`estimateOnly: true`**
  invariant — v1 never executes off a plan).
- **Layer 3 — forward seams (interfaces so v2 is additive):** `AssetRef` (one Coinbase-vetted
  asset), `PriceSource`, `AccountSource`, `AssetCatalog`, `ExecutionIntent`, `Executor`,
  `Candle`, plus `AllocationPolicy` (targets + `rebalanceBandPct`).

Adjacent typed structures live with their modules: `Alert` (`src/core/alerts`), the paper
`SimAccount`/`PaperTrade` (`src/core/execution`), strategy/backtest results, and the advisor
briefing. **Rule of thumb: if the UI displays it, it is a field on a type. If it isn't, add it.**

## 6. Guardrails (in effect for all execution/strategy code)

- **Paper-trading is the default and, today, the ONLY execution path. LIVE is hard-disabled**
  in code (`canExecute` returns false for live regardless of settings; a live mode selection
  is coerced off and never restored). Real Coinbase order execution is a separate, explicitly
  authorized, evidence-gated future build — do not enable it casually.
- **Global kill switch** halts all automated execution immediately (paper included).
- **Hard limits enforced in code, not just UI:** per-trade / per-day / total-at-risk caps,
  min trade size, max cost %, max trades per run, and a portfolio-turnover cap. A trade over
  any limit is rejected by the guard layer regardless of where the request came from.
- **Approval mode** (`auto` / `semi_auto` / `manual`) gates entries as an intermediate step
  beyond hard caps + kill switch.
- **Cost-aware:** paper fills and strategy backtests charge a conservative fee/spread/slippage
  model. **Bias pessimistic** — an optimistic paper trader manufactures false confidence.
- **Every paper trade / simulated fill** is written to SQLite with its full triggering context
  and tagged `realTrade: false`.
- **Evidence gate to LIVE:** LIVE only earns consideration when a signal-driven paper track
  beats buy-and-hold AND pure-passive on risk-adjusted return (Sortino) over a meaningful
  out-of-sample sample. Past paper ≠ future live — say so.

## 7. Ethical & legal boundaries (hard rules for all generated code)

This tool is for analysis and the **user's own** portfolio. Do **not** implement, and refuse
if asked: wash trading / fake-volume generation, coordinated pump-and-dump or multi-wallet
manipulation, or any token-creation rug/honeypot mechanics (retained mint/freeze authority,
hidden sell restrictions, concealed supply concentration, founder-dump-timing optimization).

Legitimate position-exit management (take-profit ladders, stop-losses, trailing exits) on
positions the user *holds* is fine. Nothing here is financial or legal advice — the advisor
says as much, and portfolio data never leaves the app.

## 8. Coding conventions

- TS strict; prefer small pure functions in `core`; each engine independently testable.
- Return typed result objects across layer boundaries rather than throwing where avoidable.
- `HttpResult<T>` never throws; all external calls go through `src/core/http` (no direct
  `fetch`), respect `Retry-After`, and use the per-domain rate limiter registry.
- No secrets in code, config, logs, error messages, or SQLite columns — ever. All secret
  access goes through `src/core/secrets` (`SecretStore`); tests inject `createMemoryStore()`.
- Write a vitest test alongside each `core` function. Keep `core` side-effect-light; push I/O
  to the edges (adapters constructed in the shell and injected).
- Renderer↔core imports are deep relative paths; verify them (a wrong depth silently blanks
  the renderer). Migrations are append-only — never rewrite an existing migration; add a new one.

## 9. Verification

- Gates before considering work done: `pnpm typecheck` + `pnpm lint` clean, `pnpm test` green
  (after the better-sqlite3 rebuild for the DB suite), and `pnpm app:build` compiles.
- **Runtime-verify UI changes via CDP** (`scripts/cdp.mjs` against the live dev app) — the
  established pattern. The Settings gear resists synthetic clicks (drag-region quirk); verify
  those paths via IPC + typecheck instead.
- Record substantive sessions in the Obsidian vault (`Documents/Obsidian Vault/kokintrader/`),
  and keep note `04 - Build Progress & Next Phase` current.
