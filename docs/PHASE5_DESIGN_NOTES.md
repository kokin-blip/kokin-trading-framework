# Phase 5 design notes — patterns studied from external trading platforms

> **Provenance / license posture.** These notes are a *clean-room* study. They were
> written from reading the **design documentation and architecture** of three open
> projects, then re-deriving how the *ideas* apply to Kokin Trading Framework's own (Solana / pump.fun)
> domain. **No source code was copied or ported.** This matters most for **OpenAlgo,
> which is AGPL-3.0** — a viral, network-copyleft license incompatible with Kokin Trading Framework's
> proprietary (`UNLICENSED`) status. We take *concepts* (not copyrightable); we never take
> its code. Trady is Apache-2.0 and AI-Trader is MIT (both permissive), but they're C#
> and Python respectively, so there's nothing to port anyway — also patterns-only.

## TL;DR

The most architecturally useful reference is **OpenAlgo's "Analyzer/Sandbox" mode** — a
production-grade *paper-trading engine that mirrors the live order path*. Its core design
choices independently match our BUILD_PLAN Phase 5 (one execution interface, paper routed
through the same call site as live, realistic-ish fills, a virtual fund account, a risk/
approval layer). Studying it mostly **validates our plan** and contributes a few concrete
refinements. Crucially, several of its mechanisms are TradFi-specific (margin/leverage,
intraday square-off, T+1 settlement, exchange sessions) and **do not apply** to a 24/7
on-chain DEX — calling those out is as valuable as the parts we adopt.

---

## Pattern → Kokin Trading Framework mapping

### 1. Single mode router → our `TradeAdapter` (5.1)
OpenAlgo routes *every* order through `is_sandbox_mode()`: same API call site, dispatched
to either sandbox services or the live broker. That is exactly our `TradeAdapter` seam —
one `Signal → order → Trade` interface, with `PaperTradeAdapter` vs `ApiTradeAdapter` /
`OnChainTradeAdapter` chosen by config. **Takeaway:** keep the swap at the *adapter
boundary*, never branch on paper-vs-live inside strategy/decision code. Validates 5.1.

### 2. Fund accounting + a self-check invariant → `SimAccount` (5.3)
Their `SandboxFunds` keeps the invariant `total_capital = available_balance + used_margin
+ realized_pnl`, and runs a `validate_margin_consistency()` reconciliation **after every
position update**. We have no margin (spot SOL buys, full payment), so our invariant is:

```
startingBalanceSol == cashSol + Σ(position cost basis) + realizedPnlSol
```

**Adopt:** after every simulated fill, assert this invariant in `SimAccount`; log/raise on
drift. Cheap, and it catches P&L/accounting bugs the moment they appear. Also keep their
**split of realized P&L** into *all-time* vs *current-session* and periodic **equity
snapshots** (their `SandboxDailyPnL`) — these become our equity curve points (5.3).

### 3. Position netting logic → `SimAccount` position updates (5.3)
Their execution engine handles five cases on each fill — (1) new, (2) add same-direction
(weighted-average entry, accumulate basis), (3) partial reduce (proportional realized P&L),
(4) full close, (5) reversal. We re-implement the same *logic* in TypeScript (clean-room):
weighted-average entry on adds; on a partial sell, realized P&L = `(exit − avgEntry) ×
soldQty` and basis reduces proportionally. This ties directly into our exit engine:
`evaluateExitPlan`'s `sellFraction` *of remaining* is the partial-reduce case. (Memecoins
are long-only in practice, so the short/reversal cases are lower priority.)

### 4. Fill model — borrow the dispatch, REPLACE the price math → `FillModel` (5.2)
Their engine dispatches by order type (MARKET → fill at ask; LIMIT → fill at limit once LTP
crosses; SL/SL-M → trigger logic). **We keep the dispatch shape but their fill price is too
optimistic for us:** they fill at a single quoted price with *no size-based impact*. On a
bonding curve / AMM pool, *our own order size moves the price*. So our `FillModel` must
compute the fill from **price impact of our size against actual pool/curve liquidity**,
plus the ~0.25% commission, priority-fee/Jito tip, simulated latency, and partial/failed
fills on thin pools — exactly the pessimistic bias BUILD_PLAN 5.2 already demands. **Net:
their model is the naive baseline we must go beyond; this confirms 5.2 is the trust-critical
piece.**

### 5. Background execution loop → forward paper-trading loop (5.4)
A worker polls pending orders every ~5s, **batch-fetches quotes grouped by symbol**, and
processes in rate-limited batches. We already have the rate limiter + `createSemaphore(5)`
+ caches; the batch-by-mint quote idea applies once we track many open paper positions.
Reuse our existing Phase 1.5 infra rather than a new poller where possible.

### 6. Action Center → approval modes in the risk layer (5.6) + live gate (5.8)
OpenAlgo's **Action Center** adds an order mode: `auto` (execute immediately) vs
`semi_auto` (queue the order as *pending* → user Approve/Reject → then execute). This is
the refinement already noted in BUILD_PLAN 5.6: give the risk-limit layer an
**`approvalMode: 'auto' | 'semi_auto' | 'manual'`**. In `semi_auto`, a live order becomes a
pending action requiring explicit confirmation before the adapter fires — an intermediate
safety gate beyond hard caps + kill switch, and a natural fit for the 5.8 live opt-in.
(For paper mode it's a no-op / always-auto.)

### 7. Isolation of simulated state → keep paper strictly partitioned (5.3 / 5.8)
They run sandbox on a **separate database** so simulated activity can never touch live.
We already tag every `Trade` with `mode: 'paper' | 'live'`; extend that to **separate
tables (or a DB namespace)** for sim positions/funds so paper P&L can never contaminate
live accounting or reporting.

---

## Explicitly NOT adopted (TradFi-specific; would be cargo-culting)
- **Margin & leverage** (`margin = value / leverage`, block/release): we buy spot with full
  SOL, no leverage by default — drop the entire margin-block machinery.
- **Intraday auto square-off at exchange close** and **product types (MIS/CNC/NRML)**:
  there is no close on a 24/7 DEX and no intraday-vs-delivery distinction.
- **T+1 settlement / holdings migration** and **session boundaries (03:00 IST)**: no
  settlement cycle on-chain; positions are continuous.
- **Lot-size validation / exchange symbol formats**: replaced by mint addresses + raw
  token amounts (we already store `tokenAmount` as an integer string).

## What none of the three repos help with (our actual edge — build ourselves)
Bonding-curve / AMM **fill modeling with our-own-size price impact** (5.2), **Jito /
anti-sandwich protective submission** (§6A, 5.7), and **cross-venue DEX arbitrage** (5.9).
These are Solana-specific and absent from all three references.

## Sources
- OpenAlgo — design docs `07-sandbox`, `42-action-center` (AGPL-3.0; patterns only, no code).
- Trady (Apache-2.0) — composable rule DSL, indicator-context caching.
- AI-Trader (MIT) — paper-trading-first framing; named-experiment tracking for runs.
