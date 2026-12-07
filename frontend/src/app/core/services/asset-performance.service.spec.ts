import { TestBed } from '@angular/core/testing';

import { Asset, AssetStatus, AssetType, TransactionType } from '../models/asset.model';
import { Transaction } from '../models/transaction.model';
import { SettingsStore } from '../store/settings.store';
import { AssetPerformanceService } from './asset-performance.service';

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

describe('AssetPerformanceService', () => {
  let service: AssetPerformanceService;
  let settingsStore: InstanceType<typeof SettingsStore>;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    settingsStore = TestBed.inject(SettingsStore);
    settingsStore.updateSettings({
      baseCurrency: 'TWD',
      showOriginalCurrency: true,
    });
    service = TestBed.inject(AssetPerformanceService);
  });

  it('computes base-currency cash with zero PnL and 1:1 valuation', () => {
    const cash = makeAsset({
      asset_type: AssetType.CASH,
      currency: 'TWD',
      quantity: 50000,
      book_value: 50000,
      average_cost: 1,
    });

    const view = service.computePerformance(cash, 0, 1);

    expect(view.nativeMarketValue).toBe(50000);
    expect(view.baseMarketValue).toBe(50000);
    expect(view.unrealizedPnl).toBe(0);
    expect(view.returnRate).toBe(0);
    expect(view.totalPnl).toBe(0);
    expect(view.displayCurrency).toBe('TWD');
    expect(view.displayAmount).toBe(50000);
  });

  it('computes FX gain/loss for foreign cash against average_cost rate', () => {
    const usdCash = makeAsset({
      asset_type: AssetType.CASH,
      currency: 'USD',
      quantity: 1000,
      book_value: 1000,
      average_cost: 30,
    });

    const view = service.computePerformance(usdCash, 0, 32);

    expect(view.nativeMarketValue).toBe(1000);
    expect(view.baseMarketValue).toBe(32000);
    expect(view.unrealizedPnl).toBe(2000);
    expect(view.returnRate).toBeCloseTo((2 / 30) * 100, 6);
    expect(view.avgExchangeRate).toBe(30);
    expect(view.totalPnl).toBe(2000);
    expect(view.totalReturnRate).toBeCloseTo((2 / 30) * 100, 6);
  });

  it('computes price PnL for market assets without transactions and falls back to book_value when marketPrice is zero', () => {
    const stock = makeAsset({
      asset_type: AssetType.STOCK,
      currency: 'USD',
      symbol: 'AAPL',
      quantity: 10,
      average_cost: 100,
      book_value: 1000,
    });

    const pricedView = service.computePerformance(stock, 120, 31);
    expect(pricedView.nativeMarketValue).toBe(1200);
    expect(pricedView.baseMarketValue).toBe(37200);
    expect(pricedView.unrealizedPnl).toBe(6200);
    expect(pricedView.returnRate).toBeCloseTo(20, 6);
    expect(pricedView.totalPnl).toBeUndefined();

    const fallbackView = service.computePerformance(stock, 0, 31);
    expect(fallbackView.nativeMarketValue).toBe(1000);
    expect(fallbackView.baseMarketValue).toBe(31000);
    expect(fallbackView.unrealizedPnl).toBe(0);
  });

  it('replays transaction inventory to compute totalPnl and weighted avgExchangeRate including partial sells', () => {
    const stock = makeAsset({
      asset_type: AssetType.STOCK,
      currency: 'USD',
      symbol: 'NVDA',
      quantity: 15,
      average_cost: 100,
      book_value: 1500,
    });

    // Deliberately unordered to lock ascending date sorting in inventory replay.
    const txs: Transaction[] = [
      makeTx({
        id: 3,
        transaction_type: TransactionType.SELL,
        amount: 600,
        quantity_change: -5,
        exchange_rate: 32,
        transaction_date: '2026-03-01T00:00:00Z',
      }),
      makeTx({
        id: 2,
        transaction_type: TransactionType.BUY,
        amount: -1000,
        quantity_change: 10,
        exchange_rate: 32,
        source_amount: 32000,
        transaction_date: '2026-02-01T00:00:00Z',
      }),
      makeTx({
        id: 1,
        transaction_type: TransactionType.INITIAL,
        amount: 1000,
        quantity_change: 10,
        exchange_rate: 30,
        source_amount: 30000,
        transaction_date: '2026-01-01T00:00:00Z',
      }),
    ];

    // Remaining cost basis after buying (30000 + 32000 = 62000 for 20 shares) and selling 5 shares:
    // remaining base cost = 62000 * (15 / 20) = 46500.
    // Current base market value at price=120, rate=33: 15 * 120 * 33 = 59400.
    const view = service.computePerformance(stock, 120, 33, txs);

    expect(view.totalPnl).toBeCloseTo(12900, 6);
    expect(view.totalReturnRate).toBeCloseTo((12900 / 46500) * 100, 6);
    expect(view.avgExchangeRate).toBeCloseTo(46500 / 1500, 6);
  });

  it('returns undefined totalPnl when foreign market history lacks exchange rate and source_amount', () => {
    const stock = makeAsset({
      asset_type: AssetType.STOCK,
      currency: 'USD',
      symbol: 'MSFT',
      quantity: 5,
      average_cost: 200,
      book_value: 1000,
    });
    const txs: Transaction[] = [
      makeTx({
        id: 1,
        transaction_type: TransactionType.INITIAL,
        amount: 1000,
        quantity_change: 5,
        exchange_rate: 1.0,
        source_amount: undefined,
      }),
    ];

    const view = service.computePerformance(stock, 220, 31, txs);

    expect(view.unrealizedPnl).toBe(3100);
    expect(view.totalPnl).toBeUndefined();
    expect(view.totalReturnRate).toBeUndefined();
    expect(view.avgExchangeRate).toBeUndefined();
  });

  it('switches displayCurrency and displayAmount when showOriginalCurrency is false', () => {
    settingsStore.updateSettings({
      baseCurrency: 'TWD',
      showOriginalCurrency: false,
    });
    const usdStock = makeAsset({
      asset_type: AssetType.STOCK,
      currency: 'USD',
      symbol: 'SPY',
      quantity: 2,
      average_cost: 500,
      book_value: 1000,
    });

    const view = service.computePerformance(usdStock, 550, 32);

    expect(view.displayCurrency).toBe('TWD');
    expect(view.displayAmount).toBe(35200);
  });

  it('computes negative market value for cash-like liabilities and credit cards', () => {
    const card = makeAsset({
      asset_type: AssetType.CREDIT_CARD,
      currency: 'TWD',
      quantity: -12500,
      book_value: -12500,
      average_cost: 1,
      include_in_net_worth: true,
    });

    const view = service.computePerformance(card, 0, 1);

    expect(view.nativeMarketValue).toBe(-12500);
    expect(view.baseMarketValue).toBe(-12500);
    expect(view.unrealizedPnl).toBe(0);
    expect(view.returnRate).toBe(0);
    expect(view.displayAmount).toBe(-12500);
  });

  it('does not compute FX PnL for foreign credit cards, liabilities, or pending assets', () => {
    for (const type of [AssetType.CREDIT_CARD, AssetType.LIABILITY, AssetType.PENDING]) {
      const foreignItem = makeAsset({
        asset_type: type,
        currency: 'USD',
        quantity: -1000,
        book_value: -1000,
        average_cost: 1,
      });

      const view = service.computePerformance(foreignItem, 0, 32);

      expect(view.baseMarketValue).toBe(-32000);
      expect(view.unrealizedPnl).toBe(0);
      expect(view.returnRate).toBe(0);
      expect(view.totalPnl).toBe(0);
      expect(view.avgExchangeRate).toBeUndefined();
    }
  });

  it('returns null base valuations and fxUnavailable when foreign rateToBase is null', () => {
    settingsStore.updateSettings({
      baseCurrency: 'TWD',
      showOriginalCurrency: false,
    });
    const usdStock = makeAsset({
      asset_type: AssetType.STOCK,
      currency: 'USD',
      symbol: 'AAPL',
      quantity: 5,
      average_cost: 100,
      book_value: 500,
    });

    const view = service.computePerformance(usdStock, 120, null);

    expect(view.fxUnavailable).toBe(true);
    expect(view.exchangeRate).toBeNull();
    expect(view.baseMarketValue).toBeNull();
    expect(view.baseBookValue).toBeNull();
    expect(view.displayAmount).toBeNull();
    expect(view.unrealizedPnl).toBeNull();
  });
});
