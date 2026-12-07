import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AssetStatus, AssetType, AssetView, TransactionType } from '../../core/models/asset.model';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { ModalService } from '../../core/services/modal.service';
import { AssetStore } from '../../core/store/asset.store';
import { RateStore } from '../../core/store/exchange-rate.store';
import { SettingsStore } from '../../core/store/settings.store';
import { TransactionStore } from '../../core/store/transaction.store';
import { TransactionFormComponent } from './transaction-form';

function makeStockAsset(overrides: Partial<AssetView> = {}): AssetView {
  return {
    id: 20,
    name: 'TSMC',
    asset_type: AssetType.STOCK,
    status: AssetStatus.ACTIVE,
    currency: 'TWD',
    symbol: '2330',
    quantity: 10,
    book_value: 5000,
    average_cost: 500,
    include_in_net_worth: true,
    marketPrice: 600,
    nativeMarketValue: 6000,
    baseMarketValue: 6000,
    displayCurrency: 'TWD',
    displayAmount: 6000,
    exchangeRate: 1,
    unrealizedPnl: 1000,
    returnRate: 20,
    ...overrides,
  };
}

describe('TransactionFormComponent', () => {
  let txStoreMock: {
    error: ReturnType<typeof signal<string | null>>;
    addTransaction: ReturnType<typeof vi.fn>;
  };
  let modalServiceMock: {
    close: ReturnType<typeof vi.fn>;
    requestClose: ReturnType<typeof vi.fn>;
    registerCloseGuard: ReturnType<typeof vi.fn>;
  };

  let rateMapSignal: ReturnType<typeof signal<Record<string, number>>>;
  let cashAssetsSignal: ReturnType<typeof signal<AssetView[]>>;

  beforeEach(() => {
    rateMapSignal = signal<Record<string, number>>({});
    cashAssetsSignal = signal<AssetView[]>([]);
    txStoreMock = {
      error: signal<string | null>(null),
      addTransaction: vi.fn().mockResolvedValue({ id: 101 }),
    };
    modalServiceMock = {
      close: vi.fn(),
      requestClose: vi.fn().mockResolvedValue(true),
      registerCloseGuard: vi.fn(() => () => {}),
    };

    TestBed.configureTestingModule({
      imports: [TransactionFormComponent],
      providers: [
        { provide: TransactionStore, useValue: txStoreMock },
        { provide: AssetStore, useValue: { cashAssets: cashAssetsSignal } },
        { provide: ModalService, useValue: modalServiceMock },
        { provide: ConfirmDialogService, useValue: { openConfirm: vi.fn().mockResolvedValue(true) } },
        {
          provide: RateStore,
          useValue: {
            rateMap: rateMapSignal,
            loadRate: vi.fn(),
          },
        },
        {
          provide: SettingsStore,
          useValue: {
            baseCurrency: signal('TWD'),
            autoFillExchangeRate: signal(true),
          },
        },
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('rejects SELL quantity exceeding held shares and keeps store uncalled', async () => {
    const fixture = TestBed.createComponent(TransactionFormComponent);
    fixture.componentRef.setInput('data', {
      asset: makeStockAsset({ quantity: 10 }),
      action: 'SELL',
    });
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    cmp.form.patchValue({ price: '700', quantity: '12', amount: '8400' });
    await cmp.submit();
    fixture.detectChanges();

    expect(cmp.fieldErrors()['quantity']).toContain('不可超過 10');
    expect(txStoreMock.addTransaction).not.toHaveBeenCalled();
  });

  it('computes BUY amount from price * quantity and submits signed payload', async () => {
    const fixture = TestBed.createComponent(TransactionFormComponent);
    fixture.componentRef.setInput('data', {
      asset: makeStockAsset(),
      action: 'BUY',
    });
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    cmp.form.patchValue({ price: '620', quantity: '5' });
    cmp.onPriceOrQtyChange();
    fixture.detectChanges();

    expect(cmp.form.controls.amount.value).toBe('3100');

    await cmp.submit();

    expect(txStoreMock.addTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        asset_id: 20,
        transaction_type: TransactionType.BUY,
        amount: -3100,
        quantity_change: 5,
      }),
    );
    expect(modalServiceMock.close).toHaveBeenCalledTimes(1);
  });

  it('returns null estimatedCost when FX rate is absent and forwards referenceRate on foreign sell into same-currency cash', async () => {
    const usdCash = makeStockAsset({
      id: 30,
      name: 'USD Cash',
      asset_type: AssetType.CASH,
      currency: 'USD',
      symbol: null,
      quantity: 0,
      book_value: 0,
      average_cost: 0,
    });
    cashAssetsSignal.set([usdCash]);

    const fixture = TestBed.createComponent(TransactionFormComponent);
    fixture.componentRef.setInput('data', {
      asset: makeStockAsset({ currency: 'USD', symbol: 'AAPL' }),
      action: 'SELL',
    });
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    cmp.form.patchValue({ price: '200', quantity: '2', amount: '400', exchange_rate: '' });
    fixture.detectChanges();

    expect(cmp.estimatedCost()).toBeNull();
    expect(cmp.formattedEstimatedCost()).toBe('匯率暫無法取得');

    rateMapSignal.set({ 'USD-TWD': 32.1 });
    cmp.form.patchValue({ source_asset_id: 30, source_amount: '400' });
    fixture.detectChanges();

    await cmp.submit();

    expect(txStoreMock.addTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        asset_id: 20,
        source_asset_id: 30,
        exchange_rate: 32.1,
      }),
    );
  });
});
