import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideEchartsCore } from 'ngx-echarts';
import { vi } from 'vitest';
import { AssetDetailModalComponent } from '../../components/modals/asset-detail-modal';
import { AssetTypePickerComponent } from '../../components/modals/asset-type-picker';
import { FriendCodePromptComponent } from '../../components/modals/friend-code-prompt';
import { Asset, AssetStatus, AssetType, AssetView } from '../../core/models/asset.model';
import { StockPrice } from '../../core/models/market.model';
import { User, UserProfile, UserRole } from '../../core/models/user.model';
import { ModalService } from '../../core/services/modal.service';
import { ReleaseNotesService } from '../../core/services/release-notes.service';
import { AssetStore } from '../../core/store/asset.store';
import { AuthStore } from '../../core/store/auth.store';
import { RateStore } from '../../core/store/exchange-rate.store';
import { MarketStore } from '../../core/store/market.store';
import { SettingsStore } from '../../core/store/settings.store';
import { SnapshotStore } from '../../core/store/snapshot.store';
import { DashboardComponent } from './dashboard';

function makeAsset(overrides: Partial<Asset> = {}): Asset {
  return {
    id: 1,
    name: 'TWD Cash',
    asset_type: AssetType.CASH,
    status: AssetStatus.ACTIVE,
    currency: 'TWD',
    quantity: 10000,
    book_value: 10000,
    average_cost: 1,
    include_in_net_worth: true,
    ...overrides,
  };
}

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

describe('DashboardComponent', () => {
  const originalResizeObserver = globalThis.ResizeObserver;
  let activeAssetsSignal: ReturnType<typeof signal<Asset[]>>;
  let assetsSignal: ReturnType<typeof signal<Asset[]>>;
  let assetErrorSignal: ReturnType<typeof signal<string | null>>;
  let hasPremiumSignal: ReturnType<typeof signal<boolean>>;
  let backendUserSignal: ReturnType<typeof signal<User | null>>;
  let modalServiceMock: {
    open: ReturnType<typeof vi.fn>;
    isOpen: ReturnType<typeof signal<boolean>>;
  };
  let assetStoreMock: {
    activeAssets: typeof activeAssetsSignal;
    assets: typeof assetsSignal;
    isLoading: ReturnType<typeof signal<boolean>>;
    error: typeof assetErrorSignal;
    loadAssets: ReturnType<typeof vi.fn>;
  };
  let marketStoreMock: {
    priceMap: ReturnType<typeof signal<Record<string, StockPrice>>>;
    error: ReturnType<typeof signal<string | null>>;
    lastSuccessAt: ReturnType<typeof signal<Date | null>>;
    startTracking: ReturnType<typeof vi.fn>;
    refreshPricesAsync: ReturnType<typeof vi.fn>;
  };
  let rateStoreMock: {
    rateMap: ReturnType<typeof signal<Record<string, number>>>;
    rateTimestamps: ReturnType<typeof signal<Record<string, number>>>;
    error: ReturnType<typeof signal<string | null>>;
    lastSuccessAt: ReturnType<typeof signal<Date | null>>;
    loadRate: ReturnType<typeof vi.fn>;
    loadRatesAsync: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver;
    localStorage.clear();
    activeAssetsSignal = signal([makeAsset({ id: 1, book_value: 10000, quantity: 10000 })]);
    assetsSignal = signal(activeAssetsSignal());
    assetErrorSignal = signal<string | null>(null);
    hasPremiumSignal = signal(true);
    backendUserSignal = signal<User | null>({
      uid: 'uid-1',
      email: 'clement@example.com',
      role: UserRole.FRIEND,
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      has_seen_friend_code_prompt: true,
    });

    modalServiceMock = {
      open: vi.fn(),
      isOpen: signal(false),
    };
    assetStoreMock = {
      activeAssets: activeAssetsSignal,
      assets: assetsSignal,
      isLoading: signal(false),
      error: assetErrorSignal,
      loadAssets: vi.fn().mockResolvedValue(undefined),
    };
    marketStoreMock = {
      priceMap: signal<Record<string, StockPrice>>({}),
      error: signal<string | null>(null),
      lastSuccessAt: signal<Date | null>(null),
      startTracking: vi.fn(),
      refreshPricesAsync: vi.fn().mockResolvedValue(true),
    };
    rateStoreMock = {
      rateMap: signal<Record<string, number>>({}),
      rateTimestamps: signal<Record<string, number>>({}),
      error: signal<string | null>(null),
      lastSuccessAt: signal<Date | null>(null),
      loadRate: vi.fn(),
      loadRatesAsync: vi.fn().mockResolvedValue(true),
    };

    TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideEchartsCore({ echarts: () => Promise.resolve(makeEchartsStub()) }),
        { provide: ModalService, useValue: modalServiceMock },
        { provide: AssetStore, useValue: assetStoreMock },
        { provide: MarketStore, useValue: marketStoreMock },
        { provide: RateStore, useValue: rateStoreMock },
        {
          provide: AuthStore,
          useValue: {
            user: signal<UserProfile | null>({
              uid: 'uid-1',
              email: 'clement@example.com',
              displayName: 'Clement',
              photoURL: '',
              isAnonymous: false,
            }),
            backendUser: backendUserSignal,
            role: signal(UserRole.FRIEND),
            isAdmin: signal(false),
            hasPremiumAccess: hasPremiumSignal,
            logout: vi.fn(),
          },
        },
        {
          provide: SnapshotStore,
          useValue: {
            dates: signal<string[]>([]),
            seriesData: signal([]),
            isLoading: signal(false),
            timeRange: signal('1M' as const),
            visibleSeries: signal(['NET_WORTH' as const]),
            loadData: vi.fn(),
            setTimeRange: vi.fn(),
            toggleSeries: vi.fn(),
          },
        },
        {
          provide: ReleaseNotesService,
          useValue: {
            hasUnseenRelease: signal(false),
          },
        },
        SettingsStore,
      ],
    });
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('aggregates totalWealth across included assets and opens AssetDetailModal on selection', async () => {
    activeAssetsSignal.set([
      makeAsset({ id: 1, name: 'Cash', book_value: 10000, quantity: 10000, include_in_net_worth: true }),
      makeAsset({
        id: 2,
        name: 'Excluded',
        book_value: 50000,
        quantity: 50000,
        include_in_net_worth: false,
      }),
    ]);
    assetsSignal.set(activeAssetsSignal());

    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.componentInstance.totalWealth()).toBe(10000);
    expect(document.documentElement.style.getPropertyValue('--theme-stock-rgb')).toBe('');
    expect(document.documentElement.style.getPropertyValue('--theme-cash-rgb')).toBe('');

    const view: AssetView = fixture.componentInstance.assetsWithMarketValue()[0];
    fixture.componentInstance.onSelectAsset(view);
    expect(modalServiceMock.open).toHaveBeenCalledWith(AssetDetailModalComponent, { asset: view });
  });

  it('enforces 5-asset limit for free USERs and opens AssetTypePicker for premium users', () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();

    hasPremiumSignal.set(false);
    assetsSignal.set([
      makeAsset({ id: 1 }),
      makeAsset({ id: 2 }),
      makeAsset({ id: 3 }),
      makeAsset({ id: 4 }),
      makeAsset({ id: 5 }),
    ]);

    fixture.componentInstance.onAddAsset();
    expect(modalServiceMock.open).toHaveBeenCalledWith(
      FriendCodePromptComponent,
      expect.objectContaining({ reason: expect.stringContaining('5 筆資產') }),
    );

    hasPremiumSignal.set(true);
    fixture.componentInstance.onAddAsset();
    expect(modalServiceMock.open).toHaveBeenLastCalledWith(AssetTypePickerComponent);
  });

  it('surfaces stale error banner with retry button when refresh fails', async () => {
    marketStoreMock.refreshPricesAsync.mockResolvedValue(false);

    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();

    await fixture.componentInstance.refreshDashboard();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.isStale()).toBe(true);
    expect(host.querySelector('.stale-banner')?.textContent).toContain('部分報價或匯率更新失敗');
    expect(host.querySelector('.retry-btn')).toBeTruthy();
  });

  it('excludes foreign assets with missing FX from totalWealth and surfaces missing-FX banner', () => {
    activeAssetsSignal.set([
      makeAsset({ id: 1, name: 'TWD Cash', currency: 'TWD', quantity: 10000, book_value: 10000 }),
      makeAsset({
        id: 2,
        name: 'USD Cash',
        currency: 'USD',
        quantity: 500,
        book_value: 500,
        average_cost: 31,
      }),
    ]);
    assetsSignal.set(activeAssetsSignal());
    rateStoreMock.rateMap.set({});

    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    expect(cmp.totalWealth()).toBe(10000);
    expect(cmp.missingFxCurrencies()).toEqual(['USD']);
    expect(cmp.effectiveBannerError()).toBe(
      '部分外幣匯率暫無法取得（USD），該外幣暫未計入總資產淨值。',
    );

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.stale-banner')?.textContent).toContain(
      '部分外幣匯率暫無法取得（USD），該外幣暫未計入總資產淨值。',
    );
  });
});
