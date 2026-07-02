# BUILD_PLAN.md — Ordered Tasks

> **How to use this with Claude Code:**
> Save `CLAUDE.md` and this file in an empty folder, open Claude Code there, and say:
>
> > "Read CLAUDE.md and BUILD_PLAN.md. Then implement Phase 0, then Phase 1,
> > one task at a time. After each task, run the tests, show me what you did,
> > and stop for review before continuing."
>
> Do tasks in order. Each has an **AC** (acceptance criteria) — don't move on until
> it passes. Phases 1–2 are genuinely useful on their own and validate whether the
> risk/deployer signals actually predict anything *before* any money or UI is involved.

---

## Phase 0 — Project setup

- **0.1 Scaffold.** Init repo, TypeScript (strict), pnpm, vitest, the folder
  structure from CLAUDE.md §4, eslint/prettier.
  **AC:** `pnpm test` runs and passes one trivial test; lint is clean; `core` cannot
  import from `cli`/`app` (boundary rule or documented convention).
- **0.2 Data model.** Implement every interface from CLAUDE.md §5 in `src/core/types`,
  with doc comments. Decide and document the score direction (higher = riskier) once.
  **AC:** all types compile and are exported; a type-only test imports each.
- **0.3 Config + storage skeletons.** Config schema (RPC URL, trade limits, thresholds)
  with a loader that reads env + a local config file. SQLite init via `better-sqlite3`
  with empty migrations for `deployers`, `trades`, `tokens`.
  **AC:** config loads with sensible defaults; DB file is created and migrations run.

## Phase 1 — Risk engine (read-only foundation)

- **1.1 RPC client wrapper.** Thin wrapper over `@solana/web3.js` using the configured
  RPC. Helpers: fetch account, fetch mint info, fetch token holders.
  **AC:** given a known mint, returns mint info and a holder list; unit-tested.
- **1.2 Token fetcher → `TokenSnapshot`.** From a contract address, assemble a populated
  `TokenSnapshot` (metadata, supply, mint/freeze authority, price, liquidity, deployer).
  **AC:** `analyze`-ready snapshot for 2–3 known mints; missing fields are `null`, not crashes.
- **1.3 On-chain risk checks → `RiskReport`.** Implement each as its own pure function
  returning a `RiskCheck`:
  - `mint_authority_revoked` (active mint authority = critical)
  - `freeze_authority_revoked` (active freeze authority = critical; honeypot vector)
  - `holder_concentration` (top-10 share excluding LP/known program addresses; >30–40% = high)
  - `liquidity_locked_or_burned`
  - `token2022_extensions` (transfer hook / permanent delegate / default-frozen accounts)
  Combine into a weighted 0–100 score + tier.
  **AC:** each check has unit tests for pass/warn/fail; the aggregator produces a
  stable score + tier; a known-bad and known-ok mint score as expected.
- **1.4 RugCheck second opinion.** Pull RugCheck's assessment and merge it into the
  `RiskReport` (`sources` records contributors).
  **AC:** if RugCheck is unreachable, our own checks still yield a score (graceful fallback).
- **1.5 Deployer profiling → `DeployerProfile`.** Resolve a mint's deployer wallet,
  look up / create its `DeployerProfile` in SQLite, increment launch counts, and flag
  wallets linked to prior rugs. (Funding-graph / linked-wallet detection can start as a stub.)
  **AC:** deployer history persists across runs; a repeat deployer is recognized and surfaced.
- **1.6 CLI `analyze <mint>`.** Print the full `RiskReport` + `DeployerProfile` +
  key `TokenSnapshot` fields in a clean terminal layout.
  **AC:** output is a faithful 1:1 render of the underlying structures — no value shown
  that isn't a field on a core type (this proves the single-source-of-truth rule).

## Phase 1.5 — Security & Network Foundation ✅

> Completed 2026-06-19. All modules live in `src/core/`; 84 tests pass; zero TS errors.

- **S.1 Secrets module** (`src/core/secrets/`) — `SecretStore` interface + keytar wrapper
  (`createKeytarStore`) + in-memory store for tests (`createMemoryStore`). `loadConfigAsync`
  reads RPC URL from keychain first, env var second.
  CLI `setup` command (`src/cli/setup.ts`) — interactive first-run wizard, masked wallet key.
- **S.2 HTTP client layer** (`src/core/http/`) — `createHttpClient` with 10s timeout, up to
  3 retries on 5xx/network errors (exponential backoff + jitter), `Retry-After` handling on 429.
  `createRateLimiterRegistry` — token-bucket per domain (DexScreener 300req/5min,
  RugCheck 60req/min). Both providers migrated to use `HttpClient`.
- **S.3 RPC singleton** — `getRpcClient(url, commitment?)` module-level registry; keep-alive
  headers; `getMultipleAccounts` batch helper (auto-chunks at 100). `clearRpcRegistry()`
  for test isolation.
- **S.4 In-memory cache** (`src/core/cache/`) — `createTokenSnapshotCache()` (TTL 30s) +
  `createRiskReportCache()` (TTL 60s) via `lru-cache`. Injected into `FetchSnapshotDeps`
  and `assessRiskCached`.
- **S.5 Concurrency semaphore** (`src/core/concurrency/`) — `createSemaphore(n)` wraps
  `p-limit`; injected into `FetchSnapshotDeps.semaphore`. Phase 2 pipeline must use
  `createSemaphore(5)` shared process-wide.

## Phase 2 — Live feed & watchlist ✅

> Completed 2026-06-20. 2.1/2.2 done in the Phases 1.5–4 batch; 2.3 filters added here.

- **2.1 WebSocket ingestion.** Subscribe to new launches / trades via the chosen
  provider; normalize each event into a `TokenSnapshot`. Reconnect + exponential backoff.
  **AC:** a `watch` process logs normalized snapshots for live launches without leaking memory;
  reconnect backoff starts at 1s and caps at 30s.
- **2.2 Auto-scoring pipeline.** For each new launch, run Phase 1 risk + deployer scoring
  and persist the scored result to SQLite + an in-memory live list. Wire the shared
  `createSemaphore(5)`, `createTokenSnapshotCache()`, and `createRiskReportCache()`.
  **AC:** new launches appear scored within a second or two; results are queryable later.
  **Latency targets:** ≤2s from WebSocket `observedAt` to `RiskReport.computedAt` under
  normal load (≤5 tokens/min); ≤5s under burst (20+ tokens / 30s window) with no tokens
  dropped. Both timestamps persisted in SQLite — measurable post-hoc from the DB.
  L1 cache hit rate >80% for mints seen within the last 30s during a burst.
- **2.3 CLI `watch` mode.** ✅ Stream scored launches with tier + top reasons; apply
  config filters (min liquidity, max concentration, deployer-not-blacklisted).
  **AC:** filters change what's shown; tiers/reasons trace back to the stored structures.
  *Done:* `passesWatchFilter` (pure, in `src/core/pipeline/filter.ts`) gates on
  `snapshot.liquiditySol`, the `holder_concentration` check status, and
  `deployer.knownRugs` — every gate reads a structured field, no recomputed values.
  CLI flags `--min-liq`, `--no-conc-filter`, `--include-risky-deployers`, `--show-all`.

## Phase 3 — Desktop app shell (Electron)

- **3.1 Scaffold.** Electron + React + Vite. Core engine runs in the main process;
  the renderer receives the **same typed structures** over IPC. No business logic in the renderer.
  **AC:** app boots on macOS; renderer displays a snapshot fetched via the core engine.
- **3.2 Dashboard.** Paste-a-contract analyzer (renders `RiskReport`/`DeployerProfile`)
  and a live scored feed (renders the Phase 2 list). Visualization only — no new data.
  **AC:** every panel maps to a core type; nothing is computed in the UI layer.
- **3.3 Charts.** Price/market-cap charts via `lightweight-charts`, bound to
  `TokenSnapshot` history.
  **AC:** charts update from stored snapshots; no separate data path.
- **3.4 Iznob Buddy advisor.** ✅ AI answers default to short, plain-English explanations:
  bottom line first, jargon translated, and no long technical lectures unless the user
  explicitly asks for technical/deep/detailed internals or math. Profanity mirroring
  remains opt-in and limited to cases where the user swears first.

## Phase 4 — Decision engine + sentiment

- **4.1 Decision layer.** Config-driven rules over risk/deployer/liquidity produce
  `Signal[]` (buy/sell/avoid/watch) with explicit reasons.
  **AC:** given fixtures, rules emit the expected signals; each signal cites the
  structures that justified it.
- **4.2 Sentiment (secondary input only).** Ingest X/Twitter mentions for tracked
  tickers; compute `SentimentScore` weighted by velocity and account authenticity.
  Never a trigger on its own — only a modifier.
  **AC:** velocity + authenticity computed; bot/low-age accounts down-weighted;
  cross-referenced against on-chain risk before surfacing.
- **4.3 Surface signals** in the UI and persist them.
  **AC:** signals render from the `Signal` type and appear in the log.
- **4.4 Exit-plan management.** ✅ (evaluator) Let the user attach an `ExitPlan` (take-profit ladder,
  stop-loss, trailing stop) to any position they hold; evaluate plans against live prices
  and emit sell `Signal`s when rungs fire. This is normal position risk-management — it
  applies to coins bought on the open market, and is NOT a dump-timing tool for
  self-launched coins (CLAUDE.md §7).
  **AC:** a configured `ExitPlan` fires the correct sell signal at each threshold in tests;
  fractional / laddered sells are respected.
  *Done:* `evaluateExitPlan` (pure, `src/core/decision/exit.ts`) — take_profit/stop_loss
  use entry multiples, trailing_stop a drawdown fraction from peak, time an absolute ms,
  manual never auto-fires; `hardStopLossPct` (%-move) is a full exit that pre-empts the
  ladder. Returns `{ actions, firedRungs, hardStopFired }`; each `ExitAction` carries the
  sell `Signal` + `sellFraction` (of remaining) so laddered fractional sells are machine-
  readable. Caller owns cross-eval state (spent rungs, running peak). **Attachment +
  persistence wires in alongside `SimAccount` (5.3)** — no live position source until then.

## Phase 5 — Paper trading, execution & MEV protection (simulate first, then gated live)

Paper trading is a **first-class feature here, not just a test harness.** The whole point
is to run the real strategy against live markets with no money down and watch what *would*
have happened. It is only trustworthy if the simulated fills are realistic — so the fill
model (5.2) is the piece to get right.

- **5.1 `TradeAdapter` interface.** ✅ One interface for every execution path (paper,
  live-API, on-chain): `Signal` → order → `Trade` record. Everything below implements it.
  `OrderRequest` (sized order, decoupled from `Signal`) + `TradeAdapter` (`OrderRequest →
  Promise<Trade>`, carries `mode`) in `src/core/execution`; `createNoopTradeAdapter`
  round-trips an order into a `dry_run` paper `Trade`.
  **AC:** a no-op adapter satisfies the interface and round-trips a `Trade`. ✅
  > *Borrowed (OpenAlgo, AGPL — pattern only, no code):* model this as a single unified
  > order interface (place/modify/cancel) with standardized order/position schemas and
  > per-venue adapters behind it, exactly as OpenAlgo normalizes 30+ brokers.
- **5.2 Realistic fill model (`FillModel`) — trust-critical.** ✅ `computeFill` (pure,
  `src/core/execution/fill.ts`) models a constant-product AMM (`x·y=k`, `x`=SOL reserve=
  `liquiditySol`): buy avg price `spot·(1+dx/x)` → impact `dx/x`; sell impact `dt/(y+dt)`.
  Applies commission (%) + fixed priority/Jito fee, prices off `fillPriceSol` (decision+latency,
  caller-supplied), and partial-fills at `maxPriceImpactPct` (or fails when `failOnThinLiquidity`).
  Pessimistic, degrade-safe (bad price/liquidity → `failed`, never throws). `MarketState`/
  `FillResult` types + `DEFAULT_FILL_MODEL`. Given an intended order +
  live market state (bonding-curve / pool price and depth), compute a realistic fill:
  price impact from *your* size against the *actual* liquidity, the ~0.25% commission plus
  priority-fee / Jito-tip cost, simulated latency (price as of when the order would really
  land, not when it was decided), and partial-or-failed fills on thin / fast markets.
  **Bias pessimistic** — an optimistic paper trader manufactures false confidence.
  **AC:** a paper buy of size X against a known pool moves the fill price the way a real one
  would; fees are applied; a configurable latency shifts the fill; oversized orders
  partially fill or fail.
- **5.3 `SimAccount` (virtual portfolio).** ✅ Pure immutable engine (`src/core/simulation/`):
  `createSimAccount`/`applyFill`/`markToMarket`/`appendEquityPoint`/`equitySol`. Fund invariant
  `starting == cash + Σ(cost basis) − realized` asserted (throws) after every fill; fees booked
  as realized loss; position netting (open / weighted-avg add / partial reduce / full close /
  oversell-clamp). Persisted via migration 5 (`sim_accounts`/`sim_positions`/`sim_equity` +
  `trades.account_id`): `saveSimAccount`/`loadSimAccount`/`insertTrade`. `renderSimAccount` shows
  balances, P&L split, positions, equity sparkline. Starting SOL balance, live holdings, realized +
  unrealized P&L, full trade log, and an equity curve over time. Persisted to SQLite.
  **AC:** a sequence of paper trades updates balances and P&L correctly; the equity curve is
  queryable and renders in the CLI/UI.
  > *Borrowed (AI-Trader, MIT):* tag each paper run as a named **experiment** (id + label +
  > started/ended + strategy config snapshot) so live-paper (5.4) and backtest (5.5) runs are
  > comparable side by side — directly supports the "prove an edge before live" gate.
- **5.4 `PaperTradeAdapter` — live forward paper-trading.** ✅ `createPaperTradeAdapter`
  (`src/core/execution/paper.ts`) is a `TradeAdapter` that fills via `computeFill` (5.2) into a
  `SimAccount` (5.3): `execute(order)`, plus `handleSignals(snapshot, signals)` (open on buy when
  flat, close on avoid/sell when held — never opens under an avoid), `markToMarket(t)` (marks held
  positions to live prices + appends an equity point), `getAccount()`. Market data via an injectable
  `MarketResolver`; `marketStateFromSnapshot` builds one (pump.fun 6-decimal default). Optional `db`
  persists after every change. No real funds touched. Runs the full decision pipeline
  against real-time data and executes simulated trades through the `FillModel` into a
  `SimAccount`: "what the bot would be doing on live markets, right now." Runs continuously.
  Electron paper mode now also applies an hourly paper-only auto-rebalance loop to the
  persisted `paper_wallet` snapshot, records simulated fills/activity, and compares the
  evolving paper wallet against a frozen buy-and-hold baseline copied from the starting bag.
  Starting a new paper run uses the existing paper wallet when populated, or snapshots
  imported read-only portfolio holdings into the paper wallet when it is empty.
  The Paper tab has explicit start/end run controls, a compact run summary, a paper-vs-hold
  equity chart, and a daily paper P/L calendar so forward tests remain visibly paper-only. Simulated fills preserve their
  rebalance trigger reason so every paper buy/sell is auditable from the activity log.
  The signal strategy now includes a paper-only buy-candidate layer: it scores a small
  Coinbase-vetted market shortlist using trend, momentum, RSI, 24h volume/liquidity,
  market-cap/rank, and volatility filters; qualifying candidates get a small target
  sleeve funded by scaling existing targets, so simulated buys rotate the paper wallet
  instead of injecting fake cash. Passive strategy remains plain rebalance-only.
  Paper auto-trade sizing is portfolio-aware: micro wallets avoid candidate churn,
  small/medium/large wallets get progressively larger candidate sleeves and trade
  counts, and drawdown throttles risk before blocking the loop at the hard loss
  limit. These controls feed the same existing guardrails and remain paper-only.
  **AC:** with live data flowing, the bot opens and closes paper positions per its signals
  and the `SimAccount` reflects realistic P&L; no real funds are ever touched.
- **5.5 Backtest replay.** ✅ `runBacktest(ticks, opts)` (`src/core/execution/backtest.ts`)
  steps the SAME `createPaperTradeAdapter` engine (5.4) over ordered historical
  `BacktestTick`s instead of a live feed — deterministic (ids/timestamps from the ticks),
  marks every tick so the equity curve spans the window, optional one-shot `persistTo`.
  `loadBacktestTicks(mint, db)` reconstructs ticks from recorded `token_history` (prices) +
  latest snapshot (static fields) + recorded `signals` (acted on at the next observation).
  Added `getTokenSnapshot` storage getter. Feed recorded snapshots (Phase 2.2) through the *same* decision
  logic + `FillModel` to see what would have happened over a past window — identical code
  path to 5.4, historical data instead of live.
  **AC:** replaying a recorded period yields a deterministic `SimAccount` result + equity
  curve, via the same engine as live paper-trading.
- **5.6 Risk-limit enforcement.** ✅ `createGuardedAdapter` (`src/core/execution/guard.ts`)
  is a `TradeAdapter` decorator wrapping any inner adapter: per-trade / rolling-24h / total-at-risk
  SOL caps (buys only — sells reduce risk), a global kill switch (halts everything, incl. exits),
  and an **approval mode** (`auto` / `semi_auto` = gate entries, auto exits / `manual` = gate all)
  with `pending()`/`approve(id)` (re-checks caps)/`reject(id)`. `approvalMode` added to config schema
  (default `semi_auto`) + env `KOKINCRYPTO_APPROVAL_MODE`. Refusals → `failed` Trade + `onReject`.
  A layer wrapping ALL execution enforces per-trade,
  per-day, and total-at-risk caps + the global kill switch. Applies to paper and live.
  **AC:** a trade over any limit is rejected by the layer; kill switch halts everything.
  > *Borrowed (OpenAlgo "Action Center", pattern only):* add an **approval mode** —
  > `auto` / `semi-auto` / `manual`. Semi-auto proposes a live trade and requires explicit
  > confirmation before it executes — an intermediate gate beyond hard caps + kill switch,
  > especially for the live path (5.8).
- **5.7 Protective submission layer (anti-sandwich).** ✅ `createProtectedAdapter`
  (`src/core/execution/protection.ts`) is a `TradeAdapter` decorator for the LIVE path:
  `computeSlippageBps` sizes per-trade slippage from this order's price impact + buffer,
  clamped to `[min,max]` (never static); `planSubmission` → `SubmissionPlan` (slippage,
  `relay` jito/private, `dontFront` always true, `avoidLeaders`). It attaches the plan to the
  order and delegates; unpriced mint → fails safe (refuses, no unprotected submit). Config
  flag `privateRelayOnly` (default false) forces the private relay. Paper/backtest unaffected.
  Wraps all live execution: dynamic
  per-trade slippage (no static default), Jito `dontfront` / private-relay submission, and
  leader-aware routing. See CLAUDE.md §6A.
  **AC:** live trades route through protection by default; slippage is computed per trade;
  a config flag can force private-relay-only submission.
- **5.8 Live `ApiTradeAdapter`.** Behind explicit opt-in + keychain-stored key, with tiny
  default sizing and a dry-run toggle that logs intended actions only. Routes through 5.7.
  **Gate:** do not enable until a strategy has held up in live paper-trading (5.4) over a
  meaningful sample.
  **AC:** dry-run logs without executing; live path requires confirmation and respects all limits.
- **5.9 Arbitrage strategy adapter.** Detect and execute cross-venue price gaps
  (PumpSwap ↔ Raydium / Jupiter / pools) — the only profit-seeking MEV strategy. Atomic
  where possible; abort if the gap closes before execution.
  **AC:** identifies a real gap from live data and executes (or paper-executes) a round-trip
  profitable net of fees; no counterparty is front-run.
- **5.10 (Advanced/optional) On-chain `OnChainTradeAdapter`** for latency-sensitive moves,
  targeting PumpSwap. Validate account lists against a recent successful tx first. Routes through 5.7.
  **AC:** a small live on-chain trade succeeds and is logged; account layout verified live.

## Phase 6 — (Optional) Token creation — safe-by-default only

- **6.1 Safe-by-default launch.** Create a token with mint + freeze authority revoked
  after supply creation, a transparent / fair initial distribution, and every parameter
  surfaced to the user.
  **AC:** the created token passes our own Phase 1 risk checks at `low` tier — the app
  must not be able to mint a token its own engine would warn users away from.
- **6.2 Honest launch dashboard.** Show the creator the same risk view a buyer would see,
  so the launch is transparent by construction.
  **AC:** post-launch, `analyze <mint>` on the new token shows revoked authorities and
  non-concentrated supply.
- **Non-goals (do not build — see CLAUDE.md §7):** concealed or bundled supply
  concentration, multi-wallet launches that disguise single-entity control, manufactured
  hype or volume, founder-dump-timing optimization, or any retained authority / sell
  restriction. "Reliably profitable" coin creation reduces to dumping on later buyers —
  that's fraud, it targets the retail traders this app protects, and it produces the exact
  signals the risk engine is built to flag.

---

### Suggested checkpoints

- After **Phase 1**: you have a working contract analyzer — useful immediately, even
  if you build nothing else.
- After **Phase 2**: a live scored feed of launches — this is where you find out
  whether the signals are actually predictive. Spend real time here before Phase 5.
- After **5.4 (live paper-trading)**: you can watch the full strategy run against real
  markets with no money at risk. This is the real proving ground.
- Don't enable **live trading (5.8)** until live paper-trading (5.4) has shown a genuine
  edge over a meaningful sample — net of the realistic fees, slippage, and failed fills
  the fill model applies. That's exactly what the paper-trading feature is for.
