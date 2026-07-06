import type { Tab } from './App';
import type { IznobAnim } from './components/SpriteAnim';

export interface TourStep {
  tab: Tab;
  /** What Iznob says (also spoken aloud). */
  text: string;
  pose: IznobAnim;
}

/** Iznob's guided walkthrough — he navigates each tab and explains it. */
export const TOUR_STEPS: TourStep[] = [
  {
    tab: 'dashboard',
    pose: 'wave',
    text: "This is your Home dashboard — total value, profit and loss, your mix, top movers, and the market's mood. Your whole portfolio at a glance.",
  },
  {
    tab: 'portfolio',
    pose: 'point',
    text: 'Portfolio is your holdings, tracked as individual lots so your cost basis stays accurate. Add what you bought here, or import it — I’ll show you that later.',
  },
  {
    tab: 'allocation',
    pose: 'point',
    text: 'Allocation lets you set target weights and see your drift. The rebalance plan is just an estimate — I never place trades or move your money.',
  },
  {
    tab: 'tax',
    pose: 'point',
    text: 'Tax is your realized gains. Record a sale and I’ll work out the profit and split it into short and long term for you.',
  },
  {
    tab: 'longterm',
    pose: 'talk',
    text: 'Long-term reads the trend on the majors — accumulate, hold, or trim. It’s decision support, not advice.',
  },
  {
    tab: 'settings',
    pose: 'point',
    text: 'In Settings you can connect a read-only Coinbase key or a wallet address to import holdings, pick my voice, and replay this tour. That’s the grand tour — ask me anything any time!',
  },
];
