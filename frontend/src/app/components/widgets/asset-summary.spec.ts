import { TestBed } from '@angular/core/testing';
import { Asset, AssetStatus, AssetType, TransactionType } from '../../core/models/asset.model';
import { Transaction } from '../../core/models/transaction.model';
import { computeAssetPerformance } from '../../core/utils/asset-performance.utils';
import { formatCurrencyAmount } from '../../core/utils/format.utils';
import { AssetSummaryComponent } from './asset-summary';

function makeAsset(overrides: Partial<Asset> = {}): Asset {
  return {
    id: 1,
    name: 'Test Asset',
    asset_type: AssetType.STOCK,
    status: AssetStatus.ACTIVE,
    currency: 'USD',
    symbol: 'AAPL',
    quantity: 10,
    average_cost: 100,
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
    amount: -1000,
    quantity_change: 10,
    balance_after: 1000,
    exchange_rate: 30,
    source_amount: 30000,
    transaction_date: '2026-01-10T00:00:00Z',
    ...overrides,
  };
}

describe('AssetSummaryComponent', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AssetSummaryComponent],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('formats foreign STOCK unrealizedPnl in baseCurrency even when showOriginalCurrency is true', () => {
    const stock = makeAsset({
      asset_type: AssetType.STOCK,
      currency: 'USD',
      quantity: 10,
      average_cost: 100,
      book_value: 1000,
    });
    const txs = [makeTx()];
    // nativeMarketValue = 1200 USD; pnlNative = 200 USD; unrealizedPnl = 200 * 32 = 6400 TWD.
    // totalPnl = 1200 * 32 - 30000 = 8400 TWD.
    const view = computeAssetPerformance(stock, 120, 32, 'TWD', true, txs);

    const fixture = TestBed.createComponent(AssetSummaryComponent);
    fixture.componentRef.setInput('asset', view);
    fixture.componentRef.setInput('baseCurrency', 'TWD');
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    expect(view.displayCurrency).toBe('USD');
    expect(cmp.formattedDisplayAmount()).toBe(formatCurrencyAmount(1200, 'USD'));
    expect(cmp.unrealizedPnlDisplay().amount).toBe(
      formatCurrencyAmount(6400, 'TWD', { showSign: true }),
    );
    expect(cmp.unrealizedPnlDisplay().amount).not.toContain('US');
    expect(cmp.totalPnlDisplay().amount).toBe(
      formatCurrencyAmount(8400, 'TWD', { showSign: true }),
    );

    const host = fixture.nativeElement as HTMLElement;
    const text = host.textContent ?? '';
    expect(text).toContain('目前市值 (USD)');
    expect(text).toContain('帳面損益 (價差) (TWD)');
    expect(text).toContain('總損益 (含匯差) (TWD)');
  });

  it('formats foreign CASH FX unrealizedPnl in baseCurrency when showOriginalCurrency is true', () => {
    const usdCash = makeAsset({
      asset_type: AssetType.CASH,
      currency: 'USD',
      symbol: undefined,
      quantity: 1000,
      average_cost: 30,
      book_value: 1000,
    });
    // FX PnL = (32 - 30) * 1000 = 2000 TWD.
    const view = computeAssetPerformance(usdCash, 0, 32, 'TWD', true);

    const fixture = TestBed.createComponent(AssetSummaryComponent);
    fixture.componentRef.setInput('asset', view);
    fixture.componentRef.setInput('baseCurrency', 'TWD');
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    expect(view.displayCurrency).toBe('USD');
    expect(cmp.formattedDisplayAmount()).toBe(formatCurrencyAmount(1000, 'USD'));
    expect(cmp.unrealizedPnlDisplay().amount).toBe(
      formatCurrencyAmount(2000, 'TWD', { showSign: true }),
    );
    expect(cmp.unrealizedPnlDisplay().amount).not.toContain('US');
    expect(cmp.unrealizedPnlLabel()).toBe('匯差損益 (TWD)');
  });

  it('formats unrealizedPnl in non-TWD baseCurrency when displaying a foreign asset in original currency', () => {
    const jpyStock = makeAsset({
      asset_type: AssetType.STOCK,
      currency: 'JPY',
      symbol: '7203.T',
      quantity: 100,
      average_cost: 2000,
      book_value: 200000,
    });
    // pnlNative = 50,000 JPY; rateToBase (JPY -> USD) = 0.0065 => unrealizedPnl = 325 USD.
    const view = computeAssetPerformance(jpyStock, 2500, 0.0065, 'USD', true);

    const fixture = TestBed.createComponent(AssetSummaryComponent);
    fixture.componentRef.setInput('asset', view);
    fixture.componentRef.setInput('baseCurrency', 'USD');
    fixture.detectChanges();

    expect(fixture.componentInstance.formattedDisplayAmount()).toBe(
      formatCurrencyAmount(250000, 'JPY'),
    );
    expect(fixture.componentInstance.unrealizedPnlDisplay().amount).toBe(
      formatCurrencyAmount(325, 'USD', { showSign: true }),
    );
  });

  it('renders fail-closed missing-FX message when unrealizedPnl is null and masks values in privacyMode', () => {
    const usdStock = makeAsset({
      asset_type: AssetType.STOCK,
      currency: 'USD',
      quantity: 10,
      average_cost: 100,
      book_value: 1000,
    });
    const missingFxView = computeAssetPerformance(usdStock, 120, null, 'TWD', true);

    const fixture = TestBed.createComponent(AssetSummaryComponent);
    fixture.componentRef.setInput('asset', missingFxView);
    fixture.componentRef.setInput('baseCurrency', 'TWD');
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('匯率暫無法取得');

    const pricedView = computeAssetPerformance(usdStock, 120, 32, 'TWD', true, [makeTx()]);
    fixture.componentRef.setInput('asset', pricedView);
    fixture.componentRef.setInput('privacyMode', true);
    fixture.detectChanges();

    expect(host.textContent).toContain('****');
    expect(host.textContent).toContain('已隱藏');
    expect(host.textContent).not.toContain('6,400');
    expect(host.textContent).not.toContain('8,400');
  });
});
