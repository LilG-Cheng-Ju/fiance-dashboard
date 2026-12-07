import { TestBed } from '@angular/core/testing';
import { provideEchartsCore } from 'ngx-echarts';
import { vi } from 'vitest';
import { AssetStatus, AssetType, AssetView } from '../../core/models/asset.model';
import { SettingsStore } from '../../core/store/settings.store';
import { WidgetStore } from '../../core/store/widget.store';
import { WidgetCollectionComponent } from './widget-collection';

function makeEchartsStub() {
  const instance = {
    setOption: vi.fn(),
    resize: vi.fn(),
    dispose: vi.fn(),
    showLoading: vi.fn(),
    hideLoading: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  };
  return {
    init: vi.fn(() => instance),
  };
}

function makeAssetView(overrides: Partial<AssetView> = {}): AssetView {
  return {
    id: 1,
    name: '新台幣現金',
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
    unrealizedPnl: 0,
    returnRate: 0,
    exchangeRate: 1,
    ...overrides,
  };
}

describe('WidgetCollectionComponent', () => {
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver;

    localStorage.clear();
    delete document.documentElement.dataset['theme'];
    delete document.documentElement.dataset['market'];

    TestBed.configureTestingModule({
      imports: [WidgetCollectionComponent],
      providers: [
        SettingsStore,
        WidgetStore,
        provideEchartsCore({ echarts: () => Promise.resolve(makeEchartsStub()) }),
      ],
    });
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('mounts detail toggle in widget card header actions and toggles sr-only summary table', () => {
    const fixture = TestBed.createComponent(WidgetCollectionComponent);
    fixture.componentRef.setInput('assets', [
      makeAssetView({ id: 1, name: '台積電', asset_type: AssetType.STOCK, baseMarketValue: 75000 }),
      makeAssetView({ id: 2, name: '新台幣現金', asset_type: AssetType.CASH, baseMarketValue: 25000 }),
    ]);
    fixture.componentRef.setInput('loading', false);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const actionBtn = host.querySelector<HTMLButtonElement>('.card-header .card-actions .card-action-btn');
    expect(actionBtn).not.toBeNull();
    expect(actionBtn!.textContent?.trim()).toBe('明細');
    expect(actionBtn!.getAttribute('aria-expanded')).toBe('false');

    const tableWrap = host.querySelector('#widget-table-PIE_ASSET');
    expect(tableWrap?.classList.contains('sr-only')).toBe(true);

    actionBtn!.click();
    fixture.detectChanges();

    expect(actionBtn!.textContent?.trim()).toBe('隱藏明細');
    expect(actionBtn!.getAttribute('aria-expanded')).toBe('true');
    expect(tableWrap?.classList.contains('sr-only')).toBe(false);
  });

  it('hides card header detail action button while loading or when chart data is empty', () => {
    const fixture = TestBed.createComponent(WidgetCollectionComponent);
    fixture.componentRef.setInput('assets', [makeAssetView()]);
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.card-action-btn')).toBeNull();

    fixture.componentRef.setInput('loading', false);
    fixture.componentRef.setInput('assets', [
      makeAssetView({ baseMarketValue: 0, nativeMarketValue: 0 }),
      makeAssetView({ id: 2, currency: 'USD', baseMarketValue: null, displayAmount: null, exchangeRate: null, fxUnavailable: true }),
    ]);
    fixture.detectChanges();

    expect(host.querySelector('.card-action-btn')).toBeNull();
    expect(fixture.componentInstance.assetPieData()).toEqual([]);
  });
});
