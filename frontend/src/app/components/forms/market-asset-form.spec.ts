import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { AssetStatus, AssetType, AssetView } from '../../core/models/asset.model';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { MarketService } from '../../core/services/market.service';
import { ModalService } from '../../core/services/modal.service';
import { AssetStore } from '../../core/store/asset.store';
import { RateStore } from '../../core/store/exchange-rate.store';
import { SettingsStore } from '../../core/store/settings.store';
import { MarketAssetFormComponent } from './market-asset-form';

function makeCashAsset(overrides: Partial<AssetView> = {}): AssetView {
  return {
    id: 10,
    name: 'TWD Main Bank',
    asset_type: AssetType.CASH,
    status: AssetStatus.ACTIVE,
    currency: 'TWD',
    quantity: 100000,
    book_value: 100000,
    average_cost: 1,
    include_in_net_worth: true,
    marketPrice: 1,
    nativeMarketValue: 100000,
    baseMarketValue: 100000,
    displayCurrency: 'TWD',
    displayAmount: 100000,
    exchangeRate: 1,
    unrealizedPnl: 0,
    returnRate: 0,
    ...overrides,
  };
}

describe('MarketAssetFormComponent (Signal Forms)', () => {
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

  beforeEach(() => {
    assetStoreMock = {
      cashAssets: signal([makeCashAsset()]),
      error: signal<string | null>(null),
      addAsset: vi.fn().mockResolvedValue(undefined),
    };
    modalServiceMock = {
      close: vi.fn(),
      requestClose: vi.fn().mockResolvedValue(true),
      registerCloseGuard: vi.fn(() => () => {}),
    };

    TestBed.configureTestingModule({
      imports: [MarketAssetFormComponent],
      providers: [
        { provide: AssetStore, useValue: assetStoreMock },
        { provide: ModalService, useValue: modalServiceMock },
        { provide: ConfirmDialogService, useValue: { openConfirm: vi.fn().mockResolvedValue(true) } },
        { provide: MarketService, useValue: { fetchBatchPrices: vi.fn(() => of({})) } },
        {
          provide: RateStore,
          useValue: {
            currencies: signal(['TWD', 'USD', 'JPY']),
            rateMap: signal<Record<string, number>>({ 'USD-TWD': 32 }),
            loadRate: vi.fn(),
          },
        },
        {
          provide: SettingsStore,
          useValue: {
            baseCurrency: signal('TWD'),
          },
        },
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('shows validation errors on empty submit without pre-disabling submit and focuses invalid field', async () => {
    const fixture = TestBed.createComponent(MarketAssetFormComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const submitBtn = host.querySelector<HTMLButtonElement>('button[type="submit"]');
    expect(submitBtn?.disabled).toBe(false);

    await fixture.componentInstance.submit();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(host.querySelector('[role="alert"]')?.textContent).toContain('請檢查並修正');
    expect(host.querySelector('#market-name')?.getAttribute('aria-invalid')).toBe('true');
    expect(assetStoreMock.addAsset).not.toHaveBeenCalled();
  });

  it('auto-locks stock currency by region, computes total cost, and submits MarketAsset payload', async () => {
    const fixture = TestBed.createComponent(MarketAssetFormComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const nameInput = host.querySelector<HTMLInputElement>('#market-name')!;
    const regionSelect = host.querySelector<HTMLSelectElement>('#market-region')!;
    const symbolInput = host.querySelector<HTMLInputElement>('#market-symbol')!;
    const qtyInput = host.querySelector<HTMLInputElement>('#market-quantity')!;
    const priceInput = host.querySelector<HTMLInputElement>('#market-price')!;
    const sourceSelect = host.querySelector<HTMLSelectElement>('#market-source-asset')!;

    nameInput.value = 'Apple';
    nameInput.dispatchEvent(new Event('input'));

    regionSelect.value = 'US';
    regionSelect.dispatchEvent(new Event('change'));

    symbolInput.value = 'aapl';
    symbolInput.dispatchEvent(new Event('input'));

    qtyInput.value = '2';
    qtyInput.dispatchEvent(new Event('input'));

    priceInput.value = '150';
    priceInput.dispatchEvent(new Event('input'));

    sourceSelect.value = '10';
    sourceSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(fixture.componentInstance.currentCurrency()).toBe('USD');
    expect(fixture.componentInstance.isCurrencyLocked()).toBe(true);
    expect(fixture.componentInstance.model().total_native_cost).toBe('300');
    expect(fixture.componentInstance.model().source_amount).toBe('9600');

    await fixture.componentInstance.submit();
    expect(assetStoreMock.addAsset).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Apple',
        asset_type: AssetType.STOCK,
        symbol: 'AAPL',
        currency: 'USD',
        initial_quantity: 2,
        initial_total_cost: 300,
        source_asset_id: 10,
        source_amount: 9600,
      }),
    );
    expect(modalServiceMock.close).toHaveBeenCalledTimes(1);
  });
});
