export type PaperOrderState =
  | 'created'
  | 'accepted'
  | 'partially_filled'
  | 'filled'
  | 'cancelled'
  | 'expired'
  | 'rejected';

export interface PaperProductRules {
  productId: string;
  baseIncrement: string;
  quoteIncrement: string;
  baseMinSize: string;
  quoteMinSize: string;
  source: 'coinbase' | 'conservative_default';
  retrievedAt: number;
}

export interface NormalizedPaperOrder {
  accepted: boolean;
  quantity: number;
  notionalUsd: number;
  reason: string | null;
}

export interface PaperLedgerEntry {
  account: 'cash' | 'inventory' | 'cost';
  assetId: string | null;
  amountUsd: number;
  quantity: number | null;
}

export type PaperOrderStateV3 =
  | 'proposed'
  | 'risk_approved'
  | 'risk_rejected'
  | 'submission_pending'
  | 'submitted'
  | 'acknowledged'
  | 'open'
  | 'partially_filled'
  | 'filled'
  | 'cancel_pending'
  | 'cancelled'
  | 'expired'
  | 'unknown'
  | 'reconciled';

export interface ProductRuleSnapshot {
  id: string;
  productId: string;
  productType: string;
  status: string;
  tradingDisabled: boolean;
  cancelOnly: boolean;
  limitOnly: boolean;
  postOnly: boolean;
  viewOnly: boolean;
  baseIncrement: string;
  quoteIncrement: string;
  priceIncrement: string;
  baseMinSize: string;
  baseMaxSize: string | null;
  quoteMinSize: string;
  quoteMaxSize: string | null;
  source: 'coinbase';
  retrievedAt: number;
  responseHash: string;
}

export interface PaperOrderV3 {
  id: string;
  profileId: string;
  runId: string;
  productId: string;
  canonicalAssetId: string;
  side: 'buy' | 'sell';
  requestedQuantity: string;
  requestedNotional: string;
  state: PaperOrderStateV3;
  productRuleSnapshotId: string;
  decisionSnapshotHash: string;
  reason: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface PaperOrderEventV3 {
  id: string;
  orderId: string;
  profileId: string;
  sequence: number;
  state: PaperOrderStateV3;
  at: number;
  detailJson: string;
}

export interface PaperFillV3 {
  id: string;
  orderId: string;
  profileId: string;
  quantity: string;
  executionPrice: string;
  notional: string;
  venueFee: string;
  spreadCost: string;
  slippageCost: string;
  impactCost: string;
  filledAt: number;
  marketSnapshotHash: string;
}

export interface PaperLedgerEntryV3 {
  account: 'cash' | 'asset' | 'venue_fee';
  assetId: string | null;
  amountUsd: string;
  quantity: string;
}

export interface DecimalNormalizedPaperOrder {
  accepted: boolean;
  quantity: string;
  notionalUsd: string;
  reason: string | null;
}

const TRANSITIONS: Record<PaperOrderState, readonly PaperOrderState[]> = {
  created: ['accepted', 'rejected', 'cancelled', 'expired'],
  accepted: ['partially_filled', 'filled', 'cancelled', 'expired', 'rejected'],
  partially_filled: ['partially_filled', 'filled', 'cancelled', 'expired'],
  filled: [],
  cancelled: [],
  expired: [],
  rejected: [],
};

export function canTransitionPaperOrder(from: PaperOrderState, to: PaperOrderState): boolean {
  return TRANSITIONS[from].includes(to);
}

const TRANSITIONS_V3: Record<PaperOrderStateV3, readonly PaperOrderStateV3[]> = {
  proposed: ['risk_approved', 'risk_rejected', 'cancelled', 'expired'],
  risk_approved: ['submission_pending', 'cancelled', 'expired'],
  risk_rejected: [],
  submission_pending: ['submitted', 'unknown', 'cancelled'],
  submitted: ['acknowledged', 'open', 'partially_filled', 'filled', 'unknown'],
  acknowledged: ['open', 'partially_filled', 'filled', 'cancel_pending', 'cancelled', 'unknown'],
  open: ['partially_filled', 'filled', 'cancel_pending', 'cancelled', 'expired', 'unknown'],
  partially_filled: [
    'partially_filled',
    'filled',
    'cancel_pending',
    'cancelled',
    'expired',
    'unknown',
  ],
  filled: ['reconciled'],
  cancel_pending: ['cancelled', 'filled', 'unknown'],
  cancelled: ['reconciled'],
  expired: ['reconciled'],
  unknown: ['acknowledged', 'open', 'partially_filled', 'filled', 'cancelled', 'reconciled'],
  reconciled: [],
};

export function canTransitionPaperOrderV3(
  from: PaperOrderStateV3,
  to: PaperOrderStateV3,
): boolean {
  return TRANSITIONS_V3[from].includes(to);
}

function positiveDecimal(value: string): number | null {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function floorToIncrement(value: number, increment: number): number {
  if (!(value > 0) || !(increment > 0)) return 0;
  const units = Math.floor(value / increment + 1e-9);
  return Number((units * increment).toPrecision(15));
}

function decimal(value: string | number): Decimal | null {
  try {
    const parsed = new Decimal(value);
    return parsed.isFinite() ? parsed : null;
  } catch {
    return null;
  }
}

function floorDecimal(value: Decimal, increment: Decimal): Decimal {
  if (!value.isPositive() || !increment.isPositive()) return new Decimal(0);
  return value.div(increment).floor().mul(increment);
}

/** Decimal-string sizing used by v3 persistence; it never rounds risk upward. */
export function normalizePaperOrderDecimal(
  requestedUsd: string,
  priceUsd: string,
  rules: ProductRuleSnapshot,
  availableCashUsd: string,
): DecimalNormalizedPaperOrder {
  const request = decimal(requestedUsd);
  const price = decimal(priceUsd);
  const cash = decimal(availableCashUsd);
  const baseIncrement = decimal(rules.baseIncrement);
  const quoteIncrement = decimal(rules.quoteIncrement);
  const baseMin = decimal(rules.baseMinSize);
  const baseMax = rules.baseMaxSize ? decimal(rules.baseMaxSize) : null;
  const quoteMin = decimal(rules.quoteMinSize);
  const quoteMax = rules.quoteMaxSize ? decimal(rules.quoteMaxSize) : null;
  if (
    !request ||
    !price ||
    !cash ||
    !baseIncrement ||
    !quoteIncrement ||
    !baseMin ||
    !quoteMin ||
    !request.isPositive() ||
    !price.isPositive() ||
    cash.isNegative() ||
    !baseIncrement.isPositive() ||
    !quoteIncrement.isPositive()
  ) {
    return { accepted: false, quantity: '0', notionalUsd: '0', reason: 'Invalid decimal input.' };
  }
  if (
    rules.source !== 'coinbase' ||
    rules.productType !== 'SPOT' ||
    rules.status !== 'online' ||
    rules.tradingDisabled ||
    rules.cancelOnly ||
    rules.limitOnly ||
    rules.postOnly ||
    rules.viewOnly
  ) {
    return {
      accepted: false,
      quantity: '0',
      notionalUsd: '0',
      reason: 'Coinbase product rules do not permit a simulated market order.',
    };
  }
  const boundedRequest = Decimal.min(request, cash);
  let quantity = floorDecimal(boundedRequest.div(price), baseIncrement);
  if (baseMax && quantity.gt(baseMax)) quantity = floorDecimal(baseMax, baseIncrement);
  let notional = floorDecimal(quantity.mul(price), quoteIncrement);
  if (quoteMax && notional.gt(quoteMax)) {
    notional = floorDecimal(quoteMax, quoteIncrement);
    quantity = floorDecimal(notional.div(price), baseIncrement);
    notional = floorDecimal(quantity.mul(price), quoteIncrement);
  }
  if (quantity.lt(baseMin)) {
    return {
      accepted: false,
      quantity: '0',
      notionalUsd: '0',
      reason: `Quantity is below the ${rules.baseMinSize} base minimum.`,
    };
  }
  if (notional.lt(quoteMin)) {
    return {
      accepted: false,
      quantity: '0',
      notionalUsd: '0',
      reason: `Notional is below the $${rules.quoteMinSize} quote minimum.`,
    };
  }
  return {
    accepted: true,
    quantity: quantity.toFixed(),
    notionalUsd: notional.toFixed(),
    reason: null,
  };
}

export function paperExecutionPrice(input: {
  side: 'buy' | 'sell';
  referencePrice: string;
  quantity: string;
  spreadCost: string;
  slippageCost: string;
  impactCost: string;
}): string {
  const price = decimal(input.referencePrice);
  const quantity = decimal(input.quantity);
  const spread = decimal(input.spreadCost);
  const slippage = decimal(input.slippageCost);
  const impact = decimal(input.impactCost);
  if (
    !price ||
    !quantity ||
    !spread ||
    !slippage ||
    !impact ||
    !price.isPositive() ||
    !quantity.isPositive() ||
    spread.isNegative() ||
    slippage.isNegative() ||
    impact.isNegative()
  ) {
    throw new Error('Invalid paper execution cost input.');
  }
  const adjustment = spread.add(slippage).add(impact).div(quantity);
  const execution = input.side === 'buy' ? price.add(adjustment) : price.sub(adjustment);
  if (!execution.isPositive()) throw new Error('Paper execution price must remain positive.');
  return execution.toFixed();
}

export function paperFillLedgerEntriesV3(input: {
  assetId: string;
  side: 'buy' | 'sell';
  quantity: string;
  executionPrice: string;
  venueFee: string;
}): PaperLedgerEntryV3[] {
  const quantity = decimal(input.quantity);
  const price = decimal(input.executionPrice);
  const fee = decimal(input.venueFee);
  if (!quantity?.isPositive() || !price?.isPositive() || !fee || fee.isNegative()) {
    throw new Error('Invalid paper fill decimal input.');
  }
  const notional = quantity.mul(price);
  if (input.side === 'buy') {
    return [
      {
        account: 'asset',
        assetId: input.assetId,
        amountUsd: notional.toFixed(),
        quantity: quantity.toFixed(),
      },
      {
        account: 'venue_fee',
        assetId: null,
        amountUsd: fee.toFixed(),
        quantity: '0',
      },
      {
        account: 'cash',
        assetId: 'USD',
        amountUsd: notional.add(fee).neg().toFixed(),
        quantity: '0',
      },
    ];
  }
  return [
    {
      account: 'cash',
      assetId: 'USD',
      amountUsd: notional.sub(fee).toFixed(),
      quantity: '0',
    },
    {
      account: 'venue_fee',
      assetId: null,
      amountUsd: fee.toFixed(),
      quantity: '0',
    },
    {
      account: 'asset',
      assetId: input.assetId,
      amountUsd: notional.neg().toFixed(),
      quantity: quantity.neg().toFixed(),
    },
  ];
}

export function normalizePaperOrder(
  requestedUsd: number,
  priceUsd: number,
  rules: PaperProductRules,
): NormalizedPaperOrder {
  const baseIncrement = positiveDecimal(rules.baseIncrement);
  const quoteIncrement = positiveDecimal(rules.quoteIncrement);
  const baseMinSize = positiveDecimal(rules.baseMinSize);
  const quoteMinSize = positiveDecimal(rules.quoteMinSize);
  if (!baseIncrement || !quoteIncrement || !baseMinSize || !quoteMinSize) {
    return { accepted: false, quantity: 0, notionalUsd: 0, reason: 'Invalid product rules.' };
  }
  if (!Number.isFinite(priceUsd) || priceUsd <= 0 || !Number.isFinite(requestedUsd)) {
    return { accepted: false, quantity: 0, notionalUsd: 0, reason: 'Invalid price or notional.' };
  }
  const quantity = floorToIncrement(Math.max(0, requestedUsd) / priceUsd, baseIncrement);
  const notionalUsd = floorToIncrement(quantity * priceUsd, quoteIncrement);
  if (quantity < baseMinSize) {
    return {
      accepted: false,
      quantity: 0,
      notionalUsd: 0,
      reason: `Quantity is below the ${rules.baseMinSize} base minimum.`,
    };
  }
  if (notionalUsd < quoteMinSize) {
    return {
      accepted: false,
      quantity: 0,
      notionalUsd: 0,
      reason: `Notional is below the $${rules.quoteMinSize} quote minimum.`,
    };
  }
  return { accepted: true, quantity, notionalUsd, reason: null };
}

/**
 * Double-entry USD-value postings for one simulated fill. The entries always
 * sum to zero; quantity is carried only by the inventory leg.
 */
export function paperFillLedgerEntries(input: {
  assetId: string;
  side: 'buy' | 'sell';
  quantity: number;
  priceUsd: number;
  feeUsd: number;
}): PaperLedgerEntry[] {
  const quantity = new Decimal(Math.max(0, input.quantity));
  const price = new Decimal(Math.max(0, input.priceUsd));
  const feeValue = new Decimal(Math.max(0, input.feeUsd));
  const notionalValue = quantity.mul(price);
  const notional = notionalValue.toNumber();
  const fee = feeValue.toNumber();
  if (input.side === 'buy') {
    return [
      { account: 'inventory', assetId: input.assetId, amountUsd: notional, quantity: input.quantity },
      { account: 'cost', assetId: null, amountUsd: fee, quantity: null },
      {
        account: 'cash',
        assetId: 'USD',
        amountUsd: notionalValue.add(feeValue).neg().toNumber(),
        quantity: null,
      },
    ];
  }
  return [
    {
      account: 'cash',
      assetId: 'USD',
      amountUsd: notionalValue.sub(feeValue).toNumber(),
      quantity: null,
    },
    { account: 'cost', assetId: null, amountUsd: fee, quantity: null },
    {
      account: 'inventory',
      assetId: input.assetId,
      amountUsd: -notional,
      quantity: -input.quantity,
    },
  ];
}
import Decimal from 'decimal.js';
