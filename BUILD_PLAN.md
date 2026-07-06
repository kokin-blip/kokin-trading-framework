# BUILD_PLAN.md — kokincrypto roadmap

> The **living, detailed build log is the Obsidian vault**:
> `Documents/Obsidian Vault/kokintrader/` — start at `04 - Build Progress & Next Phase`
> (authoritative status), with per-feature notes numbered alongside it. This file is the
> high-level map; the vault has the commit-by-commit truth.
>
> Read `CLAUDE.md` first (architecture + hard rules). The old memecoin/pump.fun build plan
> that used to live here is preserved on the **`kokinmemecoin`** branch — it does not apply
> to this app.

---

## What this app is

A long-term, **Coinbase-centric crypto portfolio, allocation, tax, and paper-trading tool**
(kokincrypto / kokintrader). USD-denominated, slow cadence, free-data-only, paper-first.
Built additively on `pivot/kokintrader` via a "strangler" retirement of the original
memecoin app — always-green typecheck + tests at every commit.

## ✅ Shipped (v1 core → feature build-out)

The passive loop and the paper/strategy layer are built end-to-end (see vault for detail):

- **Core engines (pure, tested):** cost basis (FIFO/LIFO/HIFO/avg), holdings, allocation +
  drift, rebalance plan (`estimateOnly`), tax/disposals summary, tax-loss harvest.
- **Adapters:** Coinbase `PriceSource` + full `AssetCatalog` (~400 vetted USD coins),
  CoinGecko fallback + market caps, candles, DefiLlama yields, Fear & Greed, long-term
  signals (200-day trend / RSI / regime), read-only Coinbase account import (authed) and
  on-chain public-wallet import (BTC/ETH/SOL, keyless).
- **Storage/config/secrets/http/cache/concurrency** foundations (migrations through the
  memecoin-table cleanup; keychain secrets; rate-limited HTTP; TTL cache; semaphore).
- **Electron app** (nav: Home · Portfolio · Allocation · Tax · Performance · Markets · Charts ·
  Long-term · Paper · Watch · Settings): dashboard, lot-ledger portfolio, allocation targets +
  suggest-mix, tax ledger + harvest + CSV export, performance history, Coinbase-native markets,
  charts + playback sim, long-term signals, paper wallet, public-wallet watch tab.
- **Paper trading & strategy:** realistic cost-aware paper wallet + backtest, signal-tilt
  strategy (Phases A–C: tunable presets Cautious/Balanced/Bold, regime-adaptive), a
  hold/passive/signal/momentum **strategy scoreboard** on the Performance tab, guardrails +
  kill switch + approval mode. **LIVE stays hard-disabled.**
- **Alerts:** pure rule engine (allocation drift / regime change / big 24h move) + cooldown,
  header bell + dropdown, native OS notifications.
- **Advisor:** Iznob Buddy — scripted help + optional Gemini Q&A (fail-safe), local "Today"
  briefing, onboarding.

## 🔜 Next (active)

1. **Family-ready release polish** — make the unsigned/manual install path easy for family:
   in-app safety/data guidance, setup checklist, local backup/export/restore, and a repeatable
   release checklist.
2. **Portfolio import/export completeness** — CSV import for manual exchange history and a
   tax-season packet export (disposals, lots, harvest opportunities, settings summary).
3. **Paper/evidence reporting** — export the latest evidence snapshot/scoreboard and keep
   strategy work paper-only until the evidence gate remains convincing. LIVE stays disabled.

## 📋 Research / later

- **Alerts refinement:** price targets and the Alerts tab are shipped; remaining polish is
  searchable/persistent filters, clearer "app must be open" monitoring copy, and an optional
  launch-at-login toggle.
- **Effective default algorithm** (vault note 18): heavy backtest pass over momentum,
  vol-targeting, mean-reversion, rotation, regime detection, sizing — redesign the default
  `Balanced` preset to be demonstrably best, gated on the scoreboard.
- **LIVE gate** (vault note 17, Phase D): only when the signal/momentum paper track beats
  buy-and-hold + passive on Sortino out-of-sample; then `guard → protected → live` with tiny
  default size, explicit opt-in, dry-run first.
- **Intuition layer** (Phase E, opt-in, paid/metered, fail-safe): news / social / on-chain
  flow signals as confluence modifiers — never a sole trade reason, never in the free default.

## Method (non-negotiable — keeps the ethos)

Backtest every strategy candidate on the strategy-backtest engine (walk-forward, size-dependent
costs), rank on **Sortino** (mind the all-bear-window caveat: read return + max-drawdown too).
Paper-first, evidence-gated. Free-path first (§1A). Nothing ships to LIVE on a promise.
