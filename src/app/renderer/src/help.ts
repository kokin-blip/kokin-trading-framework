/**
 * Centralized in-app help copy. Each entry is shown in a clickable {@link InfoHint}
 * popover so users can learn what a term or button means without leaving the app.
 * Plain language, no jargon-explaining-jargon. Keep these honest about what
 * kokincrypto does (tracks + estimates) and does NOT do (place real trades in v1).
 */

export interface HelpEntry {
  title: string;
  body: string;
}

export const HELP: Record<string, HelpEntry> = {
  // ── Recommendations ──
  recommendations: {
    title: 'Recommendations',
    body: 'The algorithm’s ranked buy candidates, scored on confirmed trend + momentum, liquidity/volume, and non-overheated RSI/volatility. “Apply to paper” rotates a small sleeve of your pretend wallet into the coin (funded by trimming existing paper positions — no fake cash, no real money). It never places a real order.',
  },
  recommendAutoApply: {
    title: 'Auto-apply to paper',
    body: 'When on (and paper auto-trading is armed), the top qualifying candidate is automatically rotated into your paper wallet at most once every 6 hours. Still paper-only — no real funds move.',
  },
  profitAttribution: {
    title: 'Where the profit came from',
    body: 'Your paper P&L split two ways: “Market” is what simply holding the starting bag would have earned (natural market movement), and “Algorithm” is what the strategy’s trades added or subtracted on top of that (its alpha). Market + Algorithm = total. If Algorithm is negative, the trades trailed a plain buy-and-hold.',
  },
  paperBudgetSeed: {
    title: 'Budget spread',
    body: 'Takes a pretend dollar budget and divides it evenly across either your imported holdings or the tracked coin list. The app uses live prices to calculate paper quantities, replaces the pretend wallet, and starts a new paper baseline. No real holdings, lots, or orders are touched.',
  },
  socialConsensus: {
    title: 'Social consensus',
    body: 'A confluence check where free CoinGecko community signals (crowd sentiment, watchlist attention, trending) are the primary read and Gemini is the secondary sanity-check. Together they produce one conclusion and a small conviction modifier only; it is not a trade trigger and never overrides trend, regime, cost, or paper-scoreboard evidence.',
  },
  // ── Alerts ──
  priceTarget: {
    title: 'Price alert',
    body: 'Get notified once when a coin’s live price rises to (≥) or falls to (≤) a number you set. It fires a single notification and then pauses itself so it doesn’t nag — re-arm it anytime. Works on any Coinbase coin, whether you hold it or not.',
  },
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
    body: 'This plan is a suggestion. kokincrypto does NOT place any trades or move your money. It just shows what rebalancing back to your targets would look like.',
  },
  suggestMix: {
    title: '✦ Suggest mix',
    body: 'Fills in target weights for you. Market cap mirrors the market; Risk parity (inverse-volatility) gives calmer coins more of the book so one volatile coin can’t dominate risk; HRP (Hierarchical Risk Parity) goes further and splits risk across correlation clusters — the best fit when your majors move together. Risk methods use free daily price history and fall back to market cap if there isn’t enough. A starting point — review and tweak before saving. Nothing is traded.',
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
    body: 'A trend read on the majors: Accumulate (in an uptrend / on a dip), Hold, Trim (overextended), or Exit (below its long-term trend). It’s decision support — kokincrypto does not act on it for you unless you arm auto-trade.',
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

  // ── Tax ──
  harvest: {
    title: 'Tax-loss harvesting',
    body: 'Coins you hold that are currently worth less than you paid. Selling one "realizes" that loss, which can offset realized gains and lower your tax bill. This just shows what’s red — it doesn’t handle the 30-day wash-sale rule or place trades. Not tax advice.',
  },
  taxExport: {
    title: 'Export disposals',
    body: 'Save your recorded sales as a CSV (per year or all) to hand to an accountant or import into tax software. Columns: asset, quantity, date sold, proceeds, cost basis, gain/loss, term, method.',
  },

  // ── Playback ──
  playback: {
    title: 'Playback simulator',
    body: 'Pick a coin or your mix, choose how much to invest, then press play and watch that money ride real price history. Overlay DCA (drip money in over time) and the Signal strategy to compare. Simulated — no real funds.',
  },
  playbackDca: {
    title: 'DCA overlay',
    body: 'Dollar-cost averaging: instead of investing everything at once, you drip in an equal chunk every so often. This line shows how that wallet would have grown as the money went in over time.',
  },
  playbackStrategy: {
    title: 'Strategy overlay',
    body: 'What the Signal strategy would have done with the same money — tilting toward strength and raising cash on weakness — versus simply buying and holding.',
  },

  // ── Performance ──
  perfHistory: {
    title: 'Value history',
    body: 'A record of what your portfolio was worth over time. It starts the first day you open kokincrypto and grows from there — it can’t show value from before it was tracking (no fabricated history).',
  },
  growthVsFlows: {
    title: 'Growth vs contributions',
    body: 'Your value can rise two ways: the market moves, or you add money. We subtract money you put in (the change in cost basis) so "growth" shows only what the market actually did.',
  },
  twr: {
    title: 'Time-weighted return',
    body: 'A return that ignores the timing and size of your deposits, so it reflects how your mix of coins performed — not how much you happened to add. The fairest way to judge the picks themselves.',
  },
  maxDrawdown: {
    title: 'Max drawdown',
    body: 'The deepest drop from a peak to a later low over the tracked window. A read on how rough the ride got.',
  },
  sharpe: {
    title: 'Sharpe ratio',
    body: 'Return earned per unit of TOTAL risk (volatility, up and down). Higher is better. It’s the classic risk-adjusted score and the one the significance test below is built on.',
  },
  sortino: {
    title: 'Sortino ratio',
    body: 'Return earned per unit of DOWNSIDE risk (it ignores upside swings). Higher is better — it rewards strategies that grow without deep losses. The fairest single score to rank strategies on.',
  },
  metaLabel: {
    title: 'Supervised meta-label study',
    body: 'A small machine-learning model that, from today’s features (momentum, volatility, RSI, distance from trend), predicts whether a long entry would pay off. It’s trained and scored with PURGED/EMBARGOED cross-validation — held-out folds with any time-overlapping samples removed — so it can’t peek at the future. AUC 0.50 means coin-flip; above ~0.55 with uplift over the base rate means real out-of-sample skill. On limited history the honest answer is usually NO EDGE YET — the point is a leak-proof pipeline that sharpens as data accumulates, not a magic signal. It’s meta-labeling (should you trust an entry?), never a standalone trade trigger.',
  },
  metaLabelWeights: {
    title: 'What the model leans on',
    body: 'The model’s learned weight for each feature (on standardized inputs, so they’re comparable). Green = the feature pushes toward "entry pays off"; red = pushes against. Bigger bar = more influence. Read it as interpretation, not gospel — on small samples these weights move around.',
  },
  walkForward: {
    title: 'Out-of-sample (walk-forward)',
    body: 'A fair test of the scoreboard’s whole idea — "pick the best strategy." The history is split into chunks; for each later chunk we pick whichever strategy had been best BEFORE it (no peeking ahead), then bank what that pick actually did. Stitched together, that’s what adaptively chasing the leader would really have earned out-of-sample. ADDS VALUE = it beat just holding/passive; HURTS = switching lost to passive (last period’s winner didn’t carry over); NO EDGE = a wash. In-sample a winner always exists — this shows whether the winner keeps winning.',
  },
  significance: {
    title: 'Significance (is the leader real?)',
    body: 'When you race several strategies over a short window and crown the winner, its score is flattered by luck — someone always looks best. Two stats push back. PSR (Probabilistic Sharpe) is the chance the leader’s TRUE Sharpe is above zero given the sample size, skew, and fat tails. DSR (Deflated Sharpe) is stricter: the chance the leader beats what the LUCKIEST of this many tracks would score by chance alone. REAL EDGE = DSR ≥ 95%. UNPROVEN = leading but not yet distinguishable from search luck (usually just needs more out-of-sample time). This is the guard against fooling yourself before ever trusting a strategy with money.',
  },
  calmar: {
    title: 'Calmar ratio',
    body: 'Annual return divided by the worst drawdown. Higher is better — how much growth you got for the pain of the deepest dip.',
  },
  newsWidget: {
    title: 'News & policy',
    body: 'Free market headlines (CoinDesk, Cointelegraph, Decrypt) plus OFFICIAL policy items \u2014 the Federal Register\u2019s crypto-relevant rulemaking and SEC press releases \u2014 so a law passing shows up here and as a native alert. Strictly awareness: news can\u2019t be backtested (no clean historical archive aligned to prices), so it can never pass the evidence gate and is never wired into the strategy. Headlines usually LAG price; expect them to explain moves, not predict them.',
  },
  managedBudget: {
    title: 'Managed budget',
    body: 'You explicitly grant the bot a specific dollar amount and choose how it would be funded on Coinbase: from a USDC balance (~0.6% per trade \u2014 recommended) or your debit card (~3\u20134% fee per purchase \u2014 Coinbase\u2019s card pricing, shown so the cost is never a surprise). Today the grant only sizes the PAPER wallet \u2014 no real money moves. The recorded consent (amount + funding source) is exactly what a future live sleeve would require, and live trading stays disabled until the evidence gate\u2019s four checks are met. Held stablecoins count as dry powder: cash the strategy redeploys when its tested re-entry conditions fire, not on dip guesses. The \u2726 Recommended amount is the paper profit your bot\u2019s most recent trim locked in \u2014 granting only \u201chouse money\u201d keeps your principal untouched.',
  },
  botTab: {
    title: 'Bot',
    body: 'A live window into the paper automation: which strategy it\u2019s running (and why, when \u2726 Auto picked it), a dry-run of its next decision \u2014 read the market, size targets, pass guardrails, act \u2014 the countdown to its next cycle, and everything it has done. It trades only at the 14-day cadence every backtest and evidence claim was built on (monitoring runs continuously) \u2014 so its forward track record actually counts toward the evidence gate. It only ever moves paper money; live trading does not exist in this build. If the pipeline shows \u201cwould hold,\u201d the book is already on target \u2014 doing nothing is a decision too.',
  },
  saleTaxPreview: {
    title: 'Sale tax preview',
    body: 'Before you record a sale, the app dry-runs it against your actual tax lots under every cost-basis method (FIFO/LIFO/HIFO/Average) and shows the short-term vs long-term gain split, the estimated tax at your assumed rates, and what you\u2019d actually keep under each. The cheapest method for THIS sale gets flagged \u2014 short-term gains are taxed at your higher ordinary rate, so which lots a sale draws from genuinely changes what you keep. A sale that realizes a loss is flagged as a tax-loss harvest. Estimates at your Settings rates \u2014 not tax advice.',
  },
  taxRates: {
    title: 'Tax rate assumptions',
    body: 'The marginal rates the sale tax preview multiplies gains by: short-term (positions held under a year, taxed like ordinary income) and long-term. Set them to roughly match your bracket. They only affect previews and estimates \u2014 nothing here files or calculates your actual taxes.',
  },
  evidenceTracker: {
    title: 'Evidence tracker \u00b7 path to live',
    body: 'Live trading only earns consideration when the evidence holds: the leading strategy\u2019s edge must survive the deflated-Sharpe luck test (\u226595%), add value out-of-sample (walk-forward), beat both buy-and-hold and passive on Sortino, and do it over a meaningful sample (\u2265365 tradeable days). This card scores the latest backtest against that bar and records a daily trail so you can watch the DSR trend toward \u2014 or away from \u2014 95%. Meeting every check unlocks nothing by itself: live execution stays disabled and would be a separate, deliberate build.',
  },
  contributionPlan: {
    title: 'Grow \u00b7 contribution planner',
    body: 'For a small account, regular contributions grow your portfolio far more than any strategy choice \u2014 IF fees don\u2019t eat them. This plans your contributions: amounts under the minimum useful trade get batched into fewer, bigger buys; each buy goes to whatever target you\u2019re most underweight, so new money rebalances you without selling (and without taxable events). The projections show the arithmetic of contributing alone, plus what it would have looked like at historical returns \u2014 illustrations, never promises. Nothing here places orders.',
  },
  cashYield: {
    title: 'Cash yield assumption',
    body: 'When a defensive strategy raises cash, that money doesn\u2019t have to sit idle \u2014 parked in USDC rewards on Coinbase it currently earns roughly 4% APR. Set that rate here and the strategy backtests will credit it to each track\u2019s cash sleeve (fully-invested tracks are unaffected). Default is 0 \u2014 the conservative assumption that idle cash earns nothing. This models the yield; actually earning it means converting raised cash to USDC yourself.',
  },
  realityCheck: {
    title: 'Reality check',
    body: 'Honest, personal caveats the numbers alone won\u2019t tell you: whether your portfolio is big enough for a strategy to beat fees and trade minimums (below that, regular contributions matter far more), whether the leading strategy has statistically proven itself, how concentrated your holdings are, and what paper simulation can\u2019t capture about live trading. Nothing here blocks anything \u2014 it\u2019s the app being straight with you.',
  },
  strategyBacktest: {
    title: 'Strategy backtest',
    body: 'Replays six approaches over real daily history: Hold (buy the mix and do nothing), Passive (rebalance back to your mix), Signal (tilt by the long-term reads), Momentum (rotate toward risk-adjusted strength), Vol-target (size total exposure to a volatility target), and Trend+Vol (Momentum’s picks sized by Vol-target’s exposure). It’s look-ahead-free, net of estimated costs, and runs over years of Coinbase daily history cached locally — spanning full bull and bear cycles. Past results don’t predict the future.',
  },

  // ── Strategy tuning ──
  strategyTuning: {
    title: 'Signal strategy tuning',
    body: 'These knobs shape the Signal strategy — how hard it tilts your mix on the long-term reads. The defaults (Balanced) are meant to be effective out of the box; adjust only if you want it more cautious or bolder. It stays SIMULATED until real trading is ever enabled.',
  },
  maxTilt: {
    title: 'Max tilt',
    body: 'How far the strategy can push a coin above or below your target weight. Higher = more aggressive tilts (bigger overweights, bigger cash raises on Exit); lower = stays closer to your set mix.',
  },
  volatileDampen: {
    title: 'Volatile dampening',
    body: 'How much to shrink tilts when a coin’s market is choppy/whippy. Lower = trust a volatile read less (smaller moves). A calm market always gets the full tilt.',
  },
  calmTrimRelief: {
    title: 'Let winners run',
    body: 'In a calm uptrend, how gently to trim a coin that’s run up. Lower = trim sooner (lock gains); higher = let winners ride longer before trimming.',
  },

  // ── Settings / data ──
  dataSources: {
    title: 'Data sources',
    body: 'All prices come from free, public sources — Coinbase first, with CoinGecko filling any gaps. No paid keys required.',
  },
  coinbaseKey: {
    title: 'Coinbase connection',
    body: 'A read-only API key lets kokincrypto import your real balances as holdings. It’s stored encrypted in your macOS keychain and never leaves this machine. Read-only means it can never trade or move funds.',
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
    body: 'kokincrypto is a tracker — by default it never trades. You can arm Paper mode to SIMULATE automated rebalancing (no real funds, no real orders) and see what it would do. Live trading is not available yet — it’s reserved for a future, proven version.',
  },
  killSwitch: {
    title: 'Kill switch',
    body: 'Immediately halts all automated activity. A safety stop you can hit any time.',
  },
  signalStrategy: {
    title: 'Strategy: Auto · Passive · Signal · Momentum · Vol-target · Trend+Vol',
    body: '✦ Auto (the default) lets the app choose for you: it backtests every strategy on your own mix over years of real daily history and runs the one with the best risk-adjusted growth — switching to capital preservation when nothing is growing. Or pick manually: Passive simply rebalances back to your target mix. Signal tilts those targets using the long-term reads (Accumulate/Hold/Trim/Exit + RSI + regime). Momentum rotates toward risk-adjusted strength and raises cash on weakness. Vol-target sizes total exposure so portfolio volatility tracks a target (plus a trend gate). Trend+Vol combines them: Momentum picks WHAT to hold, Vol-target sizes HOW MUCH — the pairing with the strongest research evidence. All are SIMULATED — no real funds. We show them side by side so you can judge what’s worth it before it ever touches real money.',
  },
  signalConviction: {
    title: 'Conviction',
    body: 'How strongly the signal tilts a coin, from −100% (retreat to cash) to +100% (max overweight). It blends the action with how stretched RSI is, and is dampened in a volatile market.',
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
