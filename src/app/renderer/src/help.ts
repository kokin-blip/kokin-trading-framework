/**
 * Centralized in-app help copy. Each entry is shown in a clickable {@link InfoHint}
 * popover so users can learn what a term or button means without leaving the app.
 * Plain language, no jargon-explaining-jargon. Keep these honest about what
 * kokintrader does (tracks + estimates) and does NOT do (place real trades in v1).
 */

export interface HelpEntry {
  title: string;
  body: string;
}

export const HELP: Record<string, HelpEntry> = {
  // ── Allocation ──
  target: {
    title: 'Target weight',
    body: 'The share of your portfolio you want a coin to be. Your targets should add up to 100%.',
  },
  drift: {
    title: 'Drift',
    body: 'How far a holding is from its target, in percentage points (pp). +5pp means it is 5 points heavier than you intended (overweight); −5pp means lighter (underweight).',
  },
  rebalanceBand: {
    title: 'Rebalance band',
    body: 'How much drift you tolerate before a holding is flagged to rebalance. A ±5pp band ignores small wiggles and only acts on meaningful drift. Set it in Settings.',
  },
  turnover: {
    title: 'Turnover',
    body: 'The total dollar value the suggested plan would buy and sell to get back to target. Lower turnover means fewer/smaller moves.',
  },
  maxDrift: {
    title: 'Max drift',
    body: 'The single worst-off holding in the plan — the largest gap from its target.',
  },
  estimateOnly: {
    title: 'Estimate only',
    body: 'This plan is a suggestion. kokintrader does NOT place any trades or move your money. It just shows what rebalancing back to your targets would look like.',
  },
  suggestMix: {
    title: '✦ Suggest mix',
    body: 'Fills in target weights for you, sized by each coin’s market cap ("mirror the market"). It’s a starting point — review and tweak before saving. Nothing is traded.',
  },
  distributeEvenly: {
    title: 'Distribute evenly',
    body: 'Sets every holding to an equal target weight (100% ÷ number of coins). A simple starting point you can adjust.',
  },

  // ── Tax ──
  costBasisMethod: {
    title: 'Cost-basis method',
    body: 'How a sale is matched to what you bought, which changes the reported gain. FIFO = sell oldest lots first. LIFO = newest first. HIFO = highest-cost first (usually minimizes the gain). Average = one blended cost across all lots. Set it in Settings.',
  },
  realizedPnl: {
    title: 'Realized P&L',
    body: 'Profit or loss you have locked in by selling — proceeds minus the cost basis of what you sold. (Unrealized P&L, by contrast, is paper gains on what you still hold.)',
  },
  term: {
    title: 'Short- vs long-term',
    body: 'Lots held over one year are long-term; under a year are short-term. Many jurisdictions tax them differently, so a sale is split across the one-year line.',
  },
  proceeds: {
    title: 'Proceeds',
    body: 'The total dollars you received from the sale, after fees.',
  },
  recordSale: {
    title: 'Record a sale',
    body: 'Logs a disposal for your accounting — it reduces your tracked lots and adds the realized gain/loss to your ledger. It does NOT sell anything on any exchange.',
  },
  shortfall: {
    title: 'Shortfall',
    body: 'You tried to sell more than you hold. Only the units you actually held were disposed; the extra is reported here so you can fix the entry.',
  },

  // ── Portfolio ──
  lot: {
    title: 'Lot',
    body: 'One purchase of a coin — a quantity bought at a cost on a date. Tracking lots separately keeps your cost basis and tax accurate. A position is the sum of its open lots.',
  },
  costBasis: {
    title: 'Cost basis',
    body: 'What you paid for what you hold, fees included. Your gain is current value minus this.',
  },
  avgCost: {
    title: 'Average cost',
    body: 'Your blended cost per unit across all open lots of a coin.',
  },
  unrealizedPnl: {
    title: 'Unrealized P&L',
    body: 'Paper profit or loss on what you still hold — current value minus cost basis. It is not locked in until you sell.',
  },

  // ── Dashboard / Long-term ──
  allocation: {
    title: 'Allocation',
    body: 'How your value is split across coins right now. Set targets on the Allocation tab to track drift against a plan.',
  },
  topMovers: {
    title: 'Top movers',
    body: 'Your held coins with the biggest 24-hour price moves — a quick read on what changed today.',
  },
  regime: {
    title: 'Long-term regime',
    body: 'A trend read on the majors: Accumulate (in an uptrend / on a dip), Hold, Trim (overextended), or Exit (below its long-term trend). It’s decision support — kokintrader does not act on it for you unless you arm auto-trade.',
  },
  rsi: {
    title: 'RSI (14)',
    body: 'A 0–100 momentum gauge. Below ~30 is often "oversold" (washed out), above ~70 "overbought" (hot). A clue, not a command.',
  },
  trend200: {
    title: '200-day trend',
    body: 'The average price over the last 200 days — a common long-term trend line. Above it is generally considered a bull regime, below it bearish.',
  },
  backtest: {
    title: 'Backtest',
    body: 'How the strategy would have performed on past data versus simply buying and holding. Past results don’t guarantee the future — it’s a sanity check, not advice.',
  },

  // ── Settings / data ──
  dataSources: {
    title: 'Data sources',
    body: 'All prices come from free, public sources — Coinbase first, with CoinGecko filling any gaps. No paid keys required.',
  },
  coinbaseKey: {
    title: 'Coinbase connection',
    body: 'A read-only API key lets kokintrader import your real balances as holdings. It’s stored encrypted in your macOS keychain and never leaves this machine. Read-only means it can never trade or move funds.',
  },
  wallet: {
    title: 'On-chain wallets',
    body: 'Paste a PUBLIC wallet address (no keys, nothing to sign) to import its native balance — BTC, ETH, or SOL — as a holding. Read-only and safe to share. There’s no cost basis on-chain, so imported lots start at $0 cost; set it manually if you want gain tracking. Tokens (ERC-20/SPL) aren’t imported yet.',
  },

  fearGreed: {
    title: 'Fear & Greed Index',
    body: 'A 0–100 read on overall crypto-market sentiment (alternative.me): low = fear (prices often beaten down), high = greed (often frothy). Many treat it as a contrarian signal — fearful markets can be buying opportunities, greedy ones a time for caution. A mood gauge, not a trade signal.',
  },

  advisor: {
    title: 'Iznob Buddy',
    body: 'Your built-in guide (the green mascot, bottom-right) who answers questions about using the app and can read answers aloud. He works offline with scripted help; connect a free Google Gemini key for free-form AI answers. He explains the app — he never gives financial or tax advice, and your portfolio data is never sent to the AI.',
  },

  // ── Auto-trade (Phase 2) ──
  autoTrade: {
    title: 'Auto-trade',
    body: 'kokintrader is a tracker — by default it never trades. You can arm Paper mode to SIMULATE automated rebalancing (no real funds, no real orders) and see what it would do. Live trading is not available yet — it’s reserved for a future, proven version.',
  },
  killSwitch: {
    title: 'Kill switch',
    body: 'Immediately halts all automated activity. A safety stop you can hit any time.',
  },
  // ── Paper wallet ──
  paperWallet: {
    title: 'Paper wallet',
    body: 'A pretend bag of coins, separate from your real portfolio. Stock it with whatever you like, then backtest how it would have done. No real funds, no real orders — nothing here touches your actual holdings.',
  },
  paperBacktest: {
    title: 'Backtest',
    body: 'Replays your pretend wallet against real past prices. The “algorithm” track rebalances back to its mix on a schedule; the “buy & hold” track never trades. Both start equal, so the gap shows what rebalancing would have added or cost. Ignores fees, slippage, and taxes.',
  },
  paperRebalanceCadence: {
    title: 'Rebalance cadence',
    body: 'How often the algorithm track trims winners and tops up laggards back to its target mix — daily, weekly, or monthly. More frequent = more reactive but more trading.',
  },
  // ── Watchlist ──
  watchlist: {
    title: 'Watch list',
    body: 'Read-only tracking of OTHER people’s public wallets (politicians, government entities, etc.). Balances are shown live but never mixed into your portfolio. This is for curiosity/transparency, not your accounting.',
  },
  watchUnverified: {
    title: 'Why “unverified”',
    body: 'Linking a wallet to a person relies on third-party on-chain forensics (e.g. Arkham) and public reporting — it can be wrong, stale, or incomplete. Treat every entry as “reported, not confirmed,” and use the source link to judge for yourself.',
  },
};
