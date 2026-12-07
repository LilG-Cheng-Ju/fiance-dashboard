import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AssetStatus, AssetType, AssetView } from '../../core/models/asset.model';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { ModalService } from '../../core/services/modal.service';
import { AssetStore } from '../../core/store/asset.store';
import { RateStore } from '../../core/store/exchange-rate.store';
import { SettingsStore } from '../../core/store/settings.store';
import { SimpleAssetFormComponent } from './simple-asset-form';

function makeFundingBank(): AssetView {
  return {
    id: 5,
    name: '薪轉帳戶',
    asset_type: AssetType.CASH,
    status: AssetStatus.ACTIVE,
    currency: 'TWD',
    quantity: 50000,
    book_value: 50000,
    average_cost: 1,
    include_in_net_worth: true,
    marketPrice: 1,
    nativeMarketValue: 50000,
    baseMarketValue: 50000,
    displayCurrency: 'TWD',
    displayAmount: 50000,
    exchangeRate: 1,
    unrealizedPnl: 0,
    returnRate: 0,
  };
}

describe('SimpleAssetFormComponent', () => {
  let assetStoreMock: {
    cashAssets: ReturnType<typeof signal<AssetView[]>>;
    error: ReturnType<typeof signal<string | null>>;
    addAsset: ReturnType<typeof vi.fn>;
  };
  let modalServiceMock: {
    close: ReturnType<typeof vi.fn>;
    requestClose: ReturnType<typeof vi.fn>;
    registerCloseGuard: ReturnType<typeof vi.fn>;
  };

  let rateMapSignal: ReturnType<typeof signal<Record<string, number>>>;

  beforeEach(() => {
    rateMapSignal = signal<Record<string, number>>({ 'USD-TWD': 31.5 });
    assetStoreMock = {
      cashAssets: signal([makeFundingBank()]),
      error: signal<string | null>(null),
      addAsset: vi.fn().mockResolvedValue(undefined),
    };
    modalServiceMock = {
      close: vi.fn(),
      requestClose: vi.fn().mockResolvedValue(true),
      registerCloseGuard: vi.fn(() => () => {}),
    };

    TestBed.configureTestingModule({
      imports: [SimpleAssetFormComponent],
      providers: [
        { provide: AssetStore, useValue: assetStoreMock },
        { provide: ModalService, useValue: modalServiceMock },
        { provide: ConfirmDialogService, useValue: { openConfirm: vi.fn().mockResolvedValue(true) } },
        {
          provide: RateStore,
          useValue: {
            currencies: signal(['TWD', 'USD', 'JPY']),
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

  it('prevents invalid submission and focuses invalid field', async () => {
    const fixture = TestBed.createComponent(SimpleAssetFormComponent);
    fixture.componentRef.setInput('data', { assetType: AssetType.CASH });
    fixture.detectChanges();

    await fixture.componentInstance.submit();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('請檢查並修正');
    expect(host.querySelector('#simple-name')?.getAttribute('aria-invalid')).toBe('true');
    expect(assetStoreMock.addAsset).not.toHaveBeenCalled();
  });

  it('submits negative-signed liability balance when assetType is CREDIT_CARD', async () => {
    const fixture = TestBed.createComponent(SimpleAssetFormComponent);
    fixture.componentRef.setInput('data', { assetType: AssetType.CREDIT_CARD });
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    cmp.form.patchValue({ name: '中信卡', amount: '4,200' });
    cmp.onNumericBlur('amount');
    fixture.detectChanges();

    await cmp.submit();

    expect(assetStoreMock.addAsset).toHaveBeenCalledWith(
      expect.objectContaining({
        name: '中信卡',
        asset_type: AssetType.CREDIT_CARD,
        initial_quantity: -4200,
        initial_total_cost: -4200,
      }),
    );
    expect(modalServiceMock.close).toHaveBeenCalledTimes(1);
  });

  it('shows FX unavailable text for estimatedCost and blocks submit with submitError when foreign rate is missing', async () => {
    rateMapSignal.set({});
    const fixture = TestBed.createComponent(SimpleAssetFormComponent);
    fixture.componentRef.setInput('data', { assetType: AssetType.CASH });
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    cmp.form.patchValue({ name: 'USD Account', currency: 'USD', amount: '100', exchange_rate: '' });
    fixture.detectChanges();

    expect(cmp.estimatedCost()).toBeNull();
    expect(cmp.formattedEstimatedCost()).toBe('匯率暫無法取得');

    await cmp.submit();
    fixture.detectChanges();

    expect(cmp.submitError()).toBe('匯率暫無法取得，請手動輸入有效匯率。');
    expect(assetStoreMock.addAsset).not.toHaveBeenCalled();
  });
});
