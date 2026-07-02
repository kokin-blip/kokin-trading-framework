# CLAUDE.md — Project Context

> Project: **Kokin Trading Framework**. A shared TypeScript trading/portfolio
> framework for multiple future apps. The current desktop app is **kokincrypto**:
> crypto portfolio tracking, allocation, paper trading, guarded automation, and
> strategy research. Future apps may specialize into memecoin workflows, stocks,
> or other markets.
>
> Claude Code: read this file in full before writing any code. It defines the
> architecture, the data model, and the hard rules. Then follow `BUILD_PLAN.md`.

---

## 1. What this is (and what it is not)

A **decision-support framework with protected execution** — not a guaranteed
money-maker. The realistic edge for a solo builder is *defensive and
informational*: preserve capital, understand risk, size sanely, react to real
signals, and prove strategies in paper/backtests before trusting them.

Design every feature to make the user a sharper, faster, better-protected trader.
The auto-trade capability is the **last** thing built and the **most constrained**.

Build conservatively. Surface risk; never promise returns.

## 1A. Cost constraint — free / open-source only

Kokin Trading Framework runs on **free APIs and open-source tooling only**. No feature in the
default path may require a paid subscription or metered service.

- Prefer free, keyless providers (DexScreener, RugCheck, the PumpPortal *data*
  feed) and the **free tiers** of keyed providers.
- Any paid or quota-limited integration must be **optional, off by default**,
  injected behind an interface, and must **fail safe** — return `null` / degrade
  when the key or quota is absent, never block or error the core path. Sentiment
  (LunarCrush, used via a free token allowance that resets) is the model: no key
  or exhausted quota → sentiment goes dark, everything else still works.
- For execution (Phase 5), prefer **direct on-chain** routing (RPC + your own
  Jito tip) over any paid trade endpoint.

## 2. Core architectural principle — Single Source of Truth

**Every piece of information the app shows the user is backed by a typed data
structure, and the automation/decision engine reads from that same structure.**

There is no display-only information. The UI is a pure *render* of core data
structures; it never holds data the engine lacks, and the engine never acts on
data the user can't see. This is non-negotiable and shapes the whole layout:

- All computed facts live as typed objects in `src/core/types` (the source of truth).
- Ingestion, risk, deployer, sentiment, and decision modules read/write those types.
- The CLI and the desktop UI are *thin renderers* of those types — nothing more.
- If you ever find yourself formatting a number for display that isn't already a
  field on a core type, stop and add it to the type first.

## 3. Tech stack (decisions are made — do not re-litigate)

- **Language:** TypeScript everywhere. Node 20+. `strict` mode on.
- **Package manager:** pnpm. (One lockfile, never mix with npm/yarn.)
- **Testing:** vitest.
- **Phase 1–2:** headless core engine + a **CLI**. No GUI yet.
- **App shell (Phase 3+):** Electron + React + Vite + TypeScript.
  - Tauri is a lighter future alternative. To keep that option open, **all logic
    lives in `src/core` and must never import from Electron or React.** The shell
    is swappable; the core is not.
- **Solana:** `@solana/web3.js`, `@solana/spl-token`.
- **RPC:** the **free tier** of a low-latency provider (Helius / QuickNode /
  Chainstack). The *public* `api.mainnet-beta` RPC is insufficient (rate-limited;
  429s on holder lookups), but a free-tier dedicated key is fine and is what we
  use. The RPC URL is config, never hardcoded; stay on free tiers (§1A).
- **pump.fun data + trade access:** there is **no official first-party trading API**.
  Use a third-party provider's **free data feed** (e.g. PumpPortal) for the
  real-time WebSocket, behind an adapter interface. Avoid **paid** trade endpoints —
  execution routes **direct on-chain** (RPC + Jito tip; §1A), which the adapter
  design already anticipates.
- **Risk baseline:** RugCheck (de facto standard) as a second opinion, merged with
  our own on-chain checks. Enrich with DexScreener / Birdeye for liquidity/holders/price.
- **Local storage:** SQLite via `better-sqlite3` (deployer history, trade log, token cache).
- **Secrets:** OS keychain via `keytar`. Never store keys in code, config files, or logs.

## 4. Repo structure

```
/src
  /core              # framework-agnostic brain. NO UI, NO Electron/React imports.
    /types           # shared data model — THE source of truth (see §5)
    /config          # user-config schema + loader (limits, thresholds, RPC, etc.)
    /storage         # sqlite layer (deployer history, trades, token cache)
    /ingestion       # websocket + RPC feeds -> normalized TokenSnapshots
    /risk            # on-chain risk checks -> RiskReport (each check a pure fn)
    /deployer        # deployer fingerprinting + history -> DeployerProfile
    /sentiment       # social signal (rule-based first) -> SentimentScore
    /decision        # rules + scores -> Signal[]
    /execution       # TradeAdapter interface + impls (paper, api, onchain)
  /cli               # Phase 1–2 entry point — renders core data to the terminal
  /app               # Phase 3+ Electron + React — renders the SAME core data
/tests
CLAUDE.md
BUILD_PLAN.md
```

Dependency rule: `cli` and `app` depend on `core`. **`core` depends on neither.**
Enforce with an eslint import boundary rule if practical.

## 5. The core data model (source of truth)

These interfaces are the contract. Implement them in `src/core/types` first, then
build everything to read/write them. Treat these sketches as the spec; refine field
names as needed but keep the shape.

```ts
// One scored, observable token at a point in time.
interface TokenSnapshot {
  mint: string;                 // SPL mint address (the "contract address")
  name: string;
  symbol: string;
  createdAt: number;            // unix ms
  observedAt: number;           // unix ms when we captured this snapshot
  priceSol: number | null;
  marketCapSol: number | null;
  liquiditySol: number | null;
  totalSupply: string;          // raw integer as string (avoid float precision loss)
  deployerWallet: string | null;
  source: 'websocket' | 'rpc' | 'rugcheck' | 'dexscreener' | 'birdeye';
}

type RiskTier = 'low' | 'medium' | 'high' | 'critical';
type CheckStatus = 'pass' | 'warn' | 'fail' | 'unknown';

interface RiskCheck {
  id: string;                   // e.g. 'mint_authority_revoked'
  label: string;                // human-readable, used verbatim by every renderer
  status: CheckStatus;
  severity: 'info' | 'low' | 'medium' | 'high' | 'critical';
  detail: string;               // short explanation of what was found
}

interface RiskReport {
  mint: string;
  score: number;                // 0-100, higher = riskier (define direction once, keep it)
  tier: RiskTier;
  checks: RiskCheck[];          // mint auth, freeze auth, holder concentration,
                                // LP locked/burned, token-2022 extensions, etc.
  sources: string[];            // which providers contributed
  computedAt: number;
}

interface DeployerProfile {
  wallet: string;
  firstSeen: number;
  tokensLaunched: number;
  knownRugs: number;            // launches later identified as rugs/honeypots
  linkedWallets: string[];      // funding-graph neighbors, if computed
  riskScore: number;            // 0-100
  notes: string[];
}

interface SentimentScore {
  subject: string;              // ticker or mint the sentiment is about
  velocity: number;            // rate of new distinct mentions over a window
  authenticityScore: number;   // 0-1, weighted by account age/follower quality
  sampleSize: number;
  computedAt: number;
}

type SignalType = 'buy' | 'sell' | 'avoid' | 'watch';
interface Signal {
  type: SignalType;
  mint: string;
  reason: string;               // why — references the structures above
  confidence: number;           // 0-1
  createdAt: number;
}

type TradeMode = 'paper' | 'live';
interface Trade {
  id: string;
  mode: TradeMode;
  side: 'buy' | 'sell';
  mint: string;
  amountSol: number;
  tokenAmount: string;
  feeSol: number;
  status: 'pending' | 'filled' | 'failed' | 'dry_run';
  txSignature?: string;         // live only
  signalId?: string;            // the Signal that triggered it, if any
  createdAt: number;
}

// A user's planned exit for a position they HOLD (any coin, bought or self-launched).
// Pure position risk-management — NOT a tool for timing a dump on a coin's buyers (see §7).
type ExitTrigger = 'take_profit' | 'stop_loss' | 'trailing_stop' | 'time' | 'manual';
interface ExitRung {
  trigger: ExitTrigger;
  threshold: number;            // price / multiple / %-move that fires this rung
  sellFraction: number;         // fraction of the REMAINING position to sell (0-1)
}
interface ExitPlan {
  mint: string;
  rungs: ExitRung[];            // laddered exits, evaluated in order
  hardStopLossPct: number | null;
  active: boolean;
  createdAt: number;
}

// How realistically a SIMULATED order fills. Tune realistic-to-PESSIMISTIC; an
// optimistic paper trader manufactures false confidence. Shared by live paper-trading
// AND backtests so both reflect real-world friction.
interface FillModel {
  commissionPct: number;        // route commission, e.g. ~0.25%
  priorityFeeSol: number;       // assumed priority fee / Jito tip per trade
  latencyMs: number;            // fill is priced as of decision time + this delay
  maxPriceImpactPct: number;    // above this, the order partially fills or fails
  failOnThinLiquidity: boolean; // model failed fills on thin / fast markets
}

// A virtual portfolio for paper trading / backtests — "what would have happened."
// Identical shape whether fed live data (forward) or recorded data (backtest).
interface SimPosition {
  mint: string;
  tokenAmount: string;
  avgEntrySol: number;
}
interface SimAccount {
  id: string;
  mode: 'forward' | 'backtest';
  startingBalanceSol: number;
  cashSol: number;
  positions: SimPosition[];
  realizedPnlSol: number;
  unrealizedPnlSol: number;
  trades: Trade[];                          // all paper Trades (mode: 'paper')
  equityCurve: { t: number; equitySol: number }[];
}
```

Rule of thumb: **if the UI displays it, it is a field above.** If it isn't, add it.

## 6. Guardrails (build these in from the very first execution code)

- **Global kill switch** that halts all automated execution immediately.
- **Paper-trading is the default.** Live trading is opt-in and gated behind explicit
  user confirmation.
- **Hard limits enforced in code, not just UI:** max SOL per trade, max SOL per day,
  and max total capital at risk. Trades exceeding a limit are rejected by the
  execution layer regardless of where the request came from.
- **Dedicated hot wallet** funded only with active trading capital — never the user's
  main holdings. Private key in the OS keychain; never logged, never in config.
- **Dry-run mode** logs the exact intended action without executing.
- **Paper-trade fills are modeled realistically-to-pessimistically, never optimistically.**
  A paper trader that flatters a strategy is worse than none — it manufactures the
  confidence that loses real money later.
- **Every trade** (paper or live) is written to SQLite with its full triggering context.

## 6A. MEV posture (defensive + arbitrage only)

The app's users are the *prey* in Solana's MEV food chain, not the predators —
sandwich bots have extracted hundreds of millions in value from retail traders. The
MEV stance follows from that:

- **Defensive submission is the default for every live trade:** dynamic slippage
  (never a static default), submission via Jito `dontfront` / a private relay, and
  leader-aware routing to avoid known-malicious validators. Telegraph nothing.
- **Arbitrage is the only profit-seeking MEV strategy** built in: align prices across
  venues (PumpSwap ↔ Raydium / Jupiter / pools). It worsens no one's fill.
- **Fast reaction to public on-chain events** (new launches, large liquidity adds) is
  allowed — that's reacting to public state, not to a specific pending victim trade.
- **No sandwiching or front-running of specific users.** It's predatory, it targets the
  same retail traders we protect, and on Solana it now requires validator-level ordering
  control we don't have (and that Jito actively bans). Do not build toward it.

## 7. Ethical & legal boundaries (hard rules for all generated code)

This tool is for analysis and the **user's own** trading. Do **not** implement, and
refuse if asked:

- Wash trading or any fake-volume / fake-activity generation.
- Coordinated pump-and-dump tooling or multi-wallet manipulation.
- Rug or honeypot mechanics in token creation: retaining mint authority to dump on
  holders, freeze-to-trap, hidden sell restrictions, or anything that deceives buyers.

If/when token creation is built (Phase 6), it must produce **safe-by-default** tokens:
mint authority and freeze authority revoked after supply creation.

**On "making coins and exiting profitable":** a new memecoin has no intrinsic value, so
*reliably* profitable exits mean the profit is transferred out of later buyers. Making it
reliable requires deception — manufactured hype, concealed supply concentration (including
bundled multi-wallet launches that disguise single-entity control), and dumping on buyers
— i.e. the pump-and-dump / soft-rug pattern. The app does **not** provide founder-dump
optimization, supply-concentration tooling, or hype/volume fabrication. These behaviors
generate exactly the on-chain signals the risk engine flags (concentrated holders,
dev-wallet dumps, live authorities): the app must never help a user become what it warns
others about. Legitimate position-exit management (take-profit ladders, stop-losses,
trailing exits) on positions the user *holds* is fine — that lives in the decision/execution
layers and applies to coins bought on the open market.

Nothing here is financial or legal advice. Market manipulation carries real legal
liability; flag this to the user rather than implementing around it.

## 8. External API notes — VERIFY before implementing (these change often)

- pump.fun migrated to its **own DEX (PumpSwap / `pump-amm`)**; on-chain execution
  must target it, not Raydium.
- The pump.fun on-chain program had a **breaking change in 2026** that altered the
  account lists of buy/sell instructions. **Always validate your account lists
  against a recent successful on-chain transaction** before trusting any IDL.
- Third-party trade APIs typically expose a **free real-time WebSocket** (new tokens,
  trades, whale wallets) and charge a small commission (~0.25%) only on executed trades.
- **Before writing any integration, fetch and read the current docs** for the chosen
  RPC, data, and trade providers. Do not assume endpoint shapes or account layouts
  from this file — confirm them live, then pin versions.

## 9. Coding conventions

- TS strict; prefer small pure functions in `core`; each risk check is independently testable.
- Return typed result objects across layer boundaries rather than throwing where avoidable.
- No secrets in code, config, or logs. Ever.
- Write a test alongside each `core` function (vitest). Phases 1–2 should be fully
  testable headless before any UI exists.
- Keep `core` synchronous-friendly and side-effect-light; push I/O to the edges.

## 10. Security & Performance Principles (Phase 1.5 — in effect from now on)

### Secret management
- **All secrets go through `src/core/secrets/`** (keytar wrapper). This is the only file
  that imports `keytar`. Everywhere else uses the `SecretStore` interface.
- `SecretKey` values: `'rpc-url'`, `'pumpportal-key'`, `'birdeye-key'`, `'wallet-private-key'`.
- Config loads the RPC URL from the keychain first; `KOKINCRYPTO_RPC_URL` env var is a CI-only
  fallback. Run `pnpm cli setup` to store secrets interactively.
- Secret values must never appear in: `warnings[]`, `console.*`, thrown error messages,
  `RiskCheck.detail`, or any SQLite column.
- Tests always inject `createMemoryStore()` — keytar is never called in test code.

### HTTP client
- **All external HTTP calls go through `src/core/http/`** (`createHttpClient` /
  `createFullHttpClient`). Direct `fetch()` calls are forbidden in new code.
- `HttpResult<T>` never throws — all outcomes are typed return values.
- Default policy: 10s timeout, up to 3 retries on 5xx / network errors with jitter backoff,
  `Retry-After` respected on 429.
- Rate limits per domain (token bucket): DexScreener 300req/5min, RugCheck 60req/min.
  Use `createRateLimiterRegistry()` + `createFullHttpClient({ rateLimiter })` in Phase 2+.

### RPC
- **`getRpcClient(url, commitment?)` is the production entry point**, not `createRpcClient`.
  It returns the same `Connection` instance for the same URL+commitment, avoiding repeated
  TCP handshakes. `createRpcClient` is tests-only.
- `clearRpcRegistry()` in `afterEach` when tests call `getRpcClient`.
- `getMultipleAccounts` batches up to 100 addresses per RPC call; use it in Phase 2 bulk scoring.

### Caching
- `createTokenSnapshotCache()` — TTL 30s, max 1000 entries. Pass via `FetchSnapshotDeps.snapshotCache`.
- `createRiskReportCache()` — TTL 60s, max 1000 entries. Pass via `assessRiskCached(snapshot, { riskCache })`.
- When a fresh snapshot is stored, call `onSnapshotCached` to invalidate the risk cache for that mint.
- Both caches use `lru-cache` (performance.now-based TTL — do not mock with fake timers).

### Concurrency
- Phase 2+ pipeline: create **one** shared `createSemaphore(5)` at startup and inject it into
  every `fetchTokenSnapshot` call via `FetchSnapshotDeps.semaphore`. This caps enricher concurrency
  at 5 slots process-wide, preventing provider floods during token launch bursts.
- RPC calls (`getMintInfo`) are not semaphore-gated — they go through the connection singleton.

### Ban prevention
- Respect `Retry-After` headers (the HTTP client does this automatically).
- Never make unbounded concurrent requests to the same external provider.
- WebSocket reconnects must use exponential backoff (Phase 2.1 AC).
- All provider calls go through the rate limiter registry — never bypass it.
