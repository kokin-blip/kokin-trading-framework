import { describe, expect, it } from 'vitest';
import {
  canTransitionPaperOrder,
  canTransitionPaperOrderV3,
  normalizePaperOrder,
  normalizePaperOrderDecimal,
  paperExecutionPrice,
  paperFillLedgerEntries,
  paperFillLedgerEntriesV3,
  type PaperProductRules,
  type ProductRuleSnapshot,
} from '../src/core/execution/paper-orders';

const RULES: PaperProductRules = {
  productId: 'BTC-USD',
  baseIncrement: '0.0001',
  quoteIncrement: '0.01',
  baseMinSize: '0.0002',
  quoteMinSize: '10',
  source: 'coinbase',
  retrievedAt: 1,
};

const RULES_V3: ProductRuleSnapshot = {
  id: 'rules-1',
  productId: 'BTC-USD',
  productType: 'SPOT',
  status: 'online',
  tradingDisabled: false,
  cancelOnly: false,
  limitOnly: false,
  postOnly: false,
  viewOnly: false,
  baseIncrement: '0.00000001',
  quoteIncrement: '0.01',
  priceIncrement: '0.01',
  baseMinSize: '0.00000001',
  baseMaxSize: '100',
  quoteMinSize: '1',
  quoteMaxSize: '1000000',
  source: 'coinbase',
  retrievedAt: 1,
  responseHash: 'a'.repeat(64),
};

describe('paper order model', () => {
  it('enforces terminal states and permits partial-fill progression', () => {
    expect(canTransitionPaperOrder('created', 'accepted')).toBe(true);
    expect(canTransitionPaperOrder('accepted', 'partially_filled')).toBe(true);
    expect(canTransitionPaperOrder('partially_filled', 'filled')).toBe(true);
    expect(canTransitionPaperOrder('filled', 'accepted')).toBe(false);
  });

  it('rounds down to Coinbase product increments', () => {
    expect(normalizePaperOrder(123.456, 50_000, RULES)).toEqual({
      accepted: true,
      quantity: 0.0024,
      notionalUsd: 120,
      reason: null,
    });
  });

  it('rejects orders below base or quote minimums', () => {
    expect(normalizePaperOrder(5, 50_000, RULES).accepted).toBe(false);
    expect(
      normalizePaperOrder(100, 50_000, { ...RULES, baseMinSize: '0.01' }).accepted,
    ).toBe(false);
  });

  it('creates balanced ledger postings with costs charged to cash', () => {
    for (const side of ['buy', 'sell'] as const) {
      const entries = paperFillLedgerEntries({
        assetId: 'BTC',
        side,
        quantity: 0.001,
        priceUsd: 100_000,
        feeUsd: 0.85,
      });
      expect(entries.reduce((sum, entry) => sum + entry.amountUsd, 0)).toBeCloseTo(0, 10);
      expect(entries.find((entry) => entry.account === 'cost')?.amountUsd).toBe(0.85);
    }
  });

  it('uses exact decimal strings and never rounds an order above available cash', () => {
    const normalized = normalizePaperOrderDecimal(
      '100.005',
      '30000.123456789',
      RULES_V3,
      '100.005',
    );
    expect(normalized).toEqual({
      accepted: true,
      quantity: '0.00333348',
      notionalUsd: '100',
      reason: null,
    });
    expect(Number(normalized.notionalUsd)).toBeLessThanOrEqual(100.005);
  });

  it('blocks disabled or non-SPOT Coinbase products', () => {
    expect(
      normalizePaperOrderDecimal('100', '50000', { ...RULES_V3, tradingDisabled: true }, '100')
        .accepted,
    ).toBe(false);
    expect(
      normalizePaperOrderDecimal('100', '50000', { ...RULES_V3, productType: 'FUTURE' }, '100')
        .accepted,
    ).toBe(false);
  });

  it('moves spread, slippage, and impact into the execution price, not the venue fee', () => {
    expect(
      paperExecutionPrice({
        side: 'buy',
        referencePrice: '100',
        quantity: '2',
        spreadCost: '1',
        slippageCost: '2',
        impactCost: '3',
      }),
    ).toBe('103');
    expect(
      paperExecutionPrice({
        side: 'sell',
        referencePrice: '100',
        quantity: '2',
        spreadCost: '1',
        slippageCost: '2',
        impactCost: '3',
      }),
    ).toBe('97');
  });

  it('creates exact v3 ledger postings and validates the expanded state machine', () => {
    expect(canTransitionPaperOrderV3('proposed', 'risk_approved')).toBe(true);
    expect(canTransitionPaperOrderV3('open', 'partially_filled')).toBe(true);
    expect(canTransitionPaperOrderV3('filled', 'submitted')).toBe(false);
    for (const side of ['buy', 'sell'] as const) {
      const entries = paperFillLedgerEntriesV3({
        assetId: 'BTC',
        side,
        quantity: '0.00000003',
        executionPrice: '33333.33333333',
        venueFee: '0.123456789',
      });
      const sum = entries.reduce(
        (total, entry) => total + Number(entry.amountUsd),
        0,
      );
      expect(sum).toBeCloseTo(0, 12);
      expect(entries.find((entry) => entry.account === 'venue_fee')?.amountUsd).toBe(
        '0.123456789',
      );
    }
  });
});
