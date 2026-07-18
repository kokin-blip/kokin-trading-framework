# KokinCrypto Lab engineering-overhaul audit

Baseline: `0.2.5`, local dirty revision, 2026-07-16.

Verification before overhaul changes:

- `pnpm typecheck`: pass
- `pnpm lint`: pass
- `pnpm test`: 68 files / 578 tests pass
- Live order submission: absent; `AutoTradeMode` restores only `off` or `paper`

## Architecture map

- Electron main, application services, IPC, scheduler: `src/app/main/index.ts`
- Preload/context bridge: `src/app/preload/index.ts`
- React renderer: `src/app/renderer/src`
- IPC contracts: `src/app/ipc-types.ts`
- SQLite/migrations: `src/core/storage`
- Coinbase/CoinGecko providers: `src/core/market`
- Strategy, evidence, risk, paper execution: `src/core/execution`
- Wallet manifest and Keychain scoping: `src/core/wallets`, `src/core/secrets`
- Tests: `tests`

Baseline data flow:

`Provider -> HTTP normalization -> wallet/research SQLite -> close arrays -> strategy -> guardrails -> simulated rebalance -> paper settings/activity -> renderer`

The baseline loses interval identity when `getClosesCached()` maps timestamped
SQLite rows to `number[]`. Wallet switching also swaps one global database and
timer, so inactive profiles do not own independent runtime workers.

## Finding verification

| Finding | Baseline status | Severity | Evidence | Correction |
| --- | --- | --- | --- | --- |
| A. Historical timestamps discarded | Corrected | Critical | `MarketBar`, `alignMarketBars`, dataset hashes and alignment reports now preserve UTC intervals and source | Covered by market-bar and golden fixtures |
| B. Same-close signal and fill | Corrected | Critical | Signals receive observations only through D; executions use the next eligible bar’s open | Regression-tested |
| C. Cash double-counted as turnover | Corrected | Critical | Turnover and costs sum non-cash executable legs only | Regression-tested |
| D. Incomplete daily candles | Corrected | High | Daily adapters normalize completed UTC bars with a safety delay | Regression-tested |
| E. Idealized paper fills | Corrected for multi-wallet scheduler | High | Durable `paper_orders` and `paper_fills` record submitted/final simulated state per wallet | Legacy single-wallet dev path retained only when profiles are bypassed |
| F. Named drawdown limits | Corrected for scheduler | High | UTC-day, rolling 30-day, and lifetime peaks drive persistent wallet risk state and kill switches | Lease/risk storage tested |
| G. Expected edge labeling | Confirmed | High | `expectedEdgePctForPaperTrade` prorates historical net edge | Rename baseline metric; conditional lower-bound gate later |
| H. Calendar-only forward evidence | Corrected | High | Forward evidence counts distinct observed UTC paper days after the gate, never elapsed empty days | Historical/synthetic jobs cannot write wallet activity |
| I. Fill import silently partial | Corrected | Critical | Accounts/fills follow cursors, detect loops/caps, fail atomically, and report reconciliation discrepancies | Pagination and failure tests added |
| J. Family profiles inactive in background | Corrected | High | Explicit wallet DB contexts, durable leases, concurrency two, shared price snapshots, and independent journals | Scheduler does not read Keychain |
| K. Permission checks incomplete | Corrected | Critical | Authentication rejects Trade or Transfer permission before saving | Probe regression-tested |
| L. Symbol-based CoinGecko joins | Corrected | High | Research accepts explicit CoinGecko identity or a curated canonical asset-id mapping; display symbols never join datasets | Ambiguous assets are omitted and reported by coverage |

## Migration inventory

- Existing wallet databases remain separate files selected by the wallet manifest.
- Existing `daily_closes` remains a compatibility cache during migration.
- Existing source-aware `market_history_daily` and `global_market_history_daily`
  are retained and become the research source of truth.
- Migration 17 adds durable research jobs and research-job events.
- Migration 18 adds per-wallet scheduler leases, persistent risk state,
  append-only execution journals, and simulated paper order/fill state.
- Every migration is forward-only, transactional, and tested from the preceding
  schema with row-preservation assertions.
- Existing file-backed databases are backed up with SQLite `VACUUM INTO` before
  any forward migration is applied.

## Golden fixtures

- `tests/fixtures/golden-backtest-v2.json` pins next-bar timing, corrected
  turnover, cost-model output, DSR trial accounting, and equity results.
- Serial deterministic research fixtures run twice with identical manifests and
  results; worker jobs receive the same immutable inputs and deterministic seed.

## Safety boundary

The renderer remains observational. Research jobs, synthetic stress tests, and
paper workers cannot enable a live mode or submit an exchange order. Coinbase
credentials remain wallet-scoped in Keychain and are not read by startup,
dashboard status, research workers, or background paper scheduling.
