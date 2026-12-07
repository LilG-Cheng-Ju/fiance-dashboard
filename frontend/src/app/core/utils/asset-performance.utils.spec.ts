import { Asset, AssetStatus, AssetType, AssetView, TransactionType } from '../models/asset.model';
import { Transaction } from '../models/transaction.model';
import { calculateTotalBaseCost, computeAssetPerformance } from './asset-performance.utils';

function makeAsset(overrides: Partial<Asset> = {}): Asset {
  return {
    id: 1,
    name: 'Test Asset',
    asset_type: AssetType.CASH,
    status: AssetStatus.ACTIVE,
    currency: 'TWD',
    quantity: 1000,
    average_cost: 1,
    book_value: 1000,
    include_in_net_worth: true,
    ...overrides,
  };
}

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 1,
    asset_id: 1,
    transaction_type: TransactionType.BUY,
    amount: -100,
    quantity_change: 1,
    balance_after: 100,
    exchange_rate: 30,
    transaction_date: '2026-01-10T00:00:00Z',
    ...overrides,
  };
}

describe('asset-performance.utils', () => {
  it('computes base-currency cash with 1:1 market value and zero PnL', () => {
    const cash = makeAsset({ quantity: 25000, book_value: 25000 });

    const view: AssetView = computeAssetPerformance(cash, 0, 1, 'TWD', true);

    expect(view.nativeMarketValue).toBe(25000);
    expect(view.baseMarketValue).toBe(25000);
    expect(view.unrealizedPnl).toBe(0);
    expect(view.totalPnl).toBe(0);
    expect(view.displayCurrency).toBe('TWD');
    expect(view.displayAmount).toBe(25000);
  });

  it('computes foreign cash FX PnL and switches displayCurrency when showOriginalCurrency is false', () => {
    const usdCash = makeAsset({
      currency: 'USD',
      quantity: 1000,
      book_value: 1000,
      average_cost: 30,
    });

    const view = computeAssetPerformance(usdCash, 0, 32, 'TWD', false);

    expect(view.baseMarketValue).toBe(32000);
    expect(view.unrealizedPnl).toBe(2000);
    expect(view.returnRate).toBeCloseTo((2 / 30) * 100, 6);
    expect(view.avgExchangeRate).toBe(30);
    expect(view.displayCurrency).toBe('TWD');
    expect(view.displayAmount).toBe(32000);
  });

  it('falls back to book_value for market assets when marketPrice is zero', () => {
    const stock = makeAsset({
      asset_type: AssetType.STOCK,
      currency: 'USD',
      symbol: 'AAPL',
      quantity: 10,
      average_cost: 150,
      book_value: 1500,
    });

    const view = computeAssetPerformance(stock, 0, 31, 'TWD', true);

    expect(view.nativeMarketValue).toBe(1500);
    expect(view.baseMarketValue).toBe(46500);
    expect(view.unrealizedPnl).toBe(0);
    expect(view.totalPnl).toBeUndefined();
  });

  it('replays unordered inventory history across buys and partial sells', () => {
    const stock = makeAsset({
      asset_type: AssetType.STOCK,
      currency: 'USD',
      symbol: 'NVDA',
      quantity: 15,
      average_cost: 100,
      book_value: 1500,
    });
    const txs = [
      makeTx({
        id: 2,
        transaction_type: TransactionType.SELL,
        amount: 600,
        quantity_change: -5,
        exchange_rate: 32,
        transaction_date: '2026-02-15T00:00:00Z',
      }),
      makeTx({
        id: 1,
        transaction_type: TransactionType.BUY,
        amount: -2000,
        quantity_change: 20,
        exchange_rate: 30,
        source_amount: 60000,
        transaction_date: '2026-01-01T00:00:00Z',
      }),
    ];

    const remainingBaseCost = calculateTotalBaseCost(txs, true);
    expect(remainingBaseCost).toBeCloseTo(45000, 6);

    const view = computeAssetPerformance(stock, 120, 32, 'TWD', true, txs);
    // 15 shares * 120 * 32 = 57600 base value; 57600 - 45000 = 12600 totalPnl.
    expect(view.totalPnl).toBeCloseTo(12600, 6);
    expect(view.totalReturnRate).toBeCloseTo((12600 / 45000) * 100, 6);
    expect(view.avgExchangeRate).toBeCloseTo(30, 6);
  });

  it('returns null from calculateTotalBaseCost when foreign inflows lack rate and source_amount', () => {
    const txs = [
      makeTx({
        transaction_type: TransactionType.INITIAL,
        amount: 500,
        quantity_change: 5,
        exchange_rate: 1.0,
        source_amount: undefined,
      }),
    ];

    expect(calculateTotalBaseCost(txs, true)).toBeNull();
    expect(calculateTotalBaseCost(txs, false)).toBe(500);
  });

  it('handles zero book_value without dividing by zero', () => {
    const stock = makeAsset({
      asset_type: AssetType.STOCK,
      currency: 'TWD',
      symbol: '2330',
      quantity: 1,
      average_cost: 0,
      book_value: 0,
    });
    const txs = [
      makeTx({
        transaction_type: TransactionType.DIVIDEND,
        amount: 0,
        quantity_change: 1,
        exchange_rate: 1.0,
      }),
    ];

    const view = computeAssetPerformance(stock, 1000, 1, 'TWD', true, txs);

    expect(view.returnRate).toBe(0);
    expect(view.totalReturnRate).toBe(Infinity);
    expect(view.avgExchangeRate).toBeUndefined();
  });

  it('converts foreign liabilities, credit cards, and pending assets at live FX with zero FX PnL', () => {
    for (const type of [AssetType.CREDIT_CARD, AssetType.LIABILITY, AssetType.PENDING]) {
      const debtOrPending = makeAsset({
        asset_type: type,
        currency: 'USD',
        quantity: -1000,
        book_value: -1000,
        average_cost: 1,
      });

      const view = computeAssetPerformance(debtOrPending, 0, 32, 'TWD', false);

      expect(view.nativeMarketValue).toBe(-1000);
      expect(view.baseMarketValue).toBe(-32000);
      expect(view.unrealizedPnl).toBe(0);
      expect(view.returnRate).toBe(0);
      expect(view.totalPnl).toBe(0);
      expect(view.avgExchangeRate).toBeUndefined();
    }
  });

  it('fails closed when foreign rateToBase is null, zero, or non-finite', () => {
    const stock = makeAsset({
      asset_type: AssetType.STOCK,
      currency: 'USD',
      symbol: 'AAPL',
      quantity: 10,
      average_cost: 150,
      book_value: 1500,
    });
    const txs = [
      makeTx({
        transaction_type: TransactionType.BUY,
        amount: -1500,
        quantity_change: 10,
        exchange_rate: 31,
        source_amount: 46500,
      }),
    ];

    for (const invalidRate of [null, 0, -32, Number.NaN]) {
      const view = computeAssetPerformance(stock, 180, invalidRate, 'TWD', false, txs);
      expect(view.nativeMarketValue).toBe(1800);
      expect(view.baseMarketValue).toBeNull();
      expect(view.baseBookValue).toBeNull();
      expect(view.displayAmount).toBeNull();
      expect(view.exchangeRate).toBeNull();
      expect(view.fxUnavailable).toBe(true);
      expect(view.unrealizedPnl).toBeNull();
      expect(view.totalPnl).toBeUndefined();
      expect(view.totalReturnRate).toBeUndefined();
      expect(view.avgExchangeRate).toBeCloseTo(31, 6);
    }

    const originalCurrencyView = computeAssetPerformance(stock, 180, null, 'TWD', true, txs);
    expect(originalCurrencyView.displayAmount).toBe(1800);
    expect(originalCurrencyView.fxUnavailable).toBe(true);
  });

  it('omits FX PnL when foreign CASH has missing average_cost or missing rateToBase', () => {
    const emptyCostCash = makeAsset({
      currency: 'USD',
      quantity: 500,
      book_value: 500,
      average_cost: 0,
    });
    const missingCostView = computeAssetPerformance(emptyCostCash, 0, 32, 'TWD', false);
    expect(missingCostView.avgExchangeRate).toBeUndefined();
    expect(missingCostView.unrealizedPnl).toBeNull();
    expect(missingCostView.totalPnl).toBeUndefined();

    const validCostCash = makeAsset({
      currency: 'USD',
      quantity: 500,
      book_value: 500,
      average_cost: 30,
    });
    const missingRateView = computeAssetPerformance(validCostCash, 0, null, 'TWD', false);
    expect(missingRateView.avgExchangeRate).toBe(30);
    expect(missingRateView.unrealizedPnl).toBeNull();
    expect(missingRateView.fxUnavailable).toBe(true);
    expect(missingRateView.baseMarketValue).toBeNull();
  });
});
