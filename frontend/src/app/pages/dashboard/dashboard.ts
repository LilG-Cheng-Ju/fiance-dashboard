import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { AssetCollectionComponent } from '../../components/cards/asset-collection';
import { TotalWealthCard } from '../../components/cards/total-wealth-card';
import { TrendCardComponent } from '../../components/cards/trend-card';
import { WidgetCollectionComponent } from '../../components/cards/widget-collection';
import { AssetDetailModalComponent } from '../../components/modals/asset-detail-modal';
import { AssetTypePickerComponent } from '../../components/modals/asset-type-picker';
import { FriendCodePromptComponent } from '../../components/modals/friend-code-prompt';
import { DesktopHeaderComponent } from '../../components/widgets/desktop-header';
import { MobileNavComponent } from '../../components/widgets/mobile-nav';
import { AssetView } from '../../core/models/asset.model';
import { UserRole } from '../../core/models/user.model';
import { AssetPerformanceService } from '../../core/services/asset-performance.service';
import { ModalService } from '../../core/services/modal.service';
import { AssetStore } from '../../core/store/asset.store';
import { AuthStore } from '../../core/store/auth.store';
import { RateStore } from '../../core/store/exchange-rate.store';
import { MarketStore } from '../../core/store/market.store';
import { SettingsStore } from '../../core/store/settings.store';
import { SnapshotStore } from '../../core/store/snapshot.store';
import { extractForeignCurrencies, extractTrackedSymbols } from '../../core/utils/currency-fx.utils';

@Component({
  selector: 'app-dashboard',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    TotalWealthCard,
    AssetCollectionComponent,
    DesktopHeaderComponent,
    MobileNavComponent,
    WidgetCollectionComponent,
    TrendCardComponent,
  ],
  templateUrl: './dashboard.html',
  styleUrls: ['./dashboard.scss'],
})
export class DashboardComponent implements OnInit {
  private readonly route = inject(ActivatedRoute, { optional: true });
  readonly assetStore = inject(AssetStore);
  readonly marketStore = inject(MarketStore);
  readonly rateStore = inject(RateStore);
  readonly authStore = inject(AuthStore);
  readonly modalService = inject(ModalService);
  readonly settingsStore = inject(SettingsStore);
  readonly snapshotStore = inject(SnapshotStore);
  readonly performanceService = inject(AssetPerformanceService);

  private readonly RATE_CACHE_DURATION = 30 * 60 * 1000;
  readonly FREE_USER_ASSET_LIMIT = 5;

  readonly isRefreshing = signal(false);
  readonly lastUpdated = signal<Date | null>(null);
  readonly isStale = signal(false);
  readonly refreshError = signal<string | null>(null);

  constructor() {
    effect(() => {
      const assets = this.assetStore.activeAssets();
      if (assets.length === 0) return;

      const symbolsToTrack = extractTrackedSymbols(assets);
      this.marketStore.startTracking(symbolsToTrack);
    });

    effect(() => {
      const assets = this.assetStore.activeAssets();
      const baseCurr = this.settingsStore.baseCurrency();
      if (assets.length === 0) return;

      const foreignCurrencies = extractForeignCurrencies(assets, baseCurr);

      untracked(() => {
        const timestamps = this.rateStore.rateTimestamps();
        const now = Date.now();

        foreignCurrencies.forEach((currency) => {
          const rateKey = `${currency}-${baseCurr}`;
          const lastUpdate = timestamps[rateKey];
          const isStale = !lastUpdate || now - lastUpdate > this.RATE_CACHE_DURATION;

          if (isStale) {
            this.rateStore.loadRate({ fromCurr: currency, toCurr: baseCurr });
          }
        });
      });
    });

    effect(() => {
      const marketAt = this.marketStore.lastSuccessAt();
      const rateAt = this.rateStore.lastSuccessAt();
      const hasError = Boolean(
        this.assetStore.error() || this.marketStore.error() || this.rateStore.error(),
      );

      untracked(() => {
        if (this.isRefreshing()) return;

        if (hasError) {
          this.isStale.set(true);
          return;
        }

        const latest = [marketAt, rateAt]
          .filter((d): d is Date => d instanceof Date)
          .sort((a, b) => b.getTime() - a.getTime())[0];

        if (latest) {
          const current = this.lastUpdated();
          if (!current || latest.getTime() > current.getTime()) {
            this.lastUpdated.set(latest);
          }
          this.isStale.set(false);
        }
      });
    });

    effect(() => {
      const user = this.authStore.backendUser();

      if (
        user &&
        user.role === UserRole.USER &&
        !user.has_seen_friend_code_prompt &&
        !this.modalService.isOpen()
      ) {
        untracked(() => {
          const returnUrl = this.route?.snapshot.queryParamMap.get('returnUrl') ?? undefined;
          this.modalService.open(
            FriendCodePromptComponent,
            returnUrl ? { returnUrl } : undefined,
          );
        });
      }
    });
  }

  ngOnInit(): void {
    void this.loadInitialDashboard();
    this.snapshotStore.loadData();
  }

  /** Computes current dashboard AssetViews without loading per-asset transaction history. */
  readonly assetsWithMarketValue = computed<AssetView[]>(() => {
    const assets = this.assetStore.activeAssets();
    const prices = this.marketStore.priceMap();
    const rates = this.rateStore.rateMap();
    const baseCurr = this.settingsStore.baseCurrency();

    return assets.map((asset) => {
      const isBaseCurrency = asset.currency === baseCurr;
      const rawRate = rates[`${asset.currency}-${baseCurr}`];
      const rateToBase = isBaseCurrency
        ? 1.0
        : typeof rawRate === 'number' && Number.isFinite(rawRate) && rawRate > 0
          ? rawRate
          : null;

      let marketPrice = 0;
      if (asset.symbol) {
        marketPrice = prices[asset.symbol]?.price || 0;
      }

      // Omit transactions here to keep dashboard aggregation fast; detail modal computes totalPnl.
      return this.performanceService.computePerformance(asset, marketPrice, rateToBase);
    });
  });

  readonly totalWealth = computed(() => {
    return this.assetsWithMarketValue()
      .filter((a) => a.include_in_net_worth && a.baseMarketValue !== null)
      .reduce((sum, a) => sum + (a.baseMarketValue ?? 0), 0);
  });

  readonly missingFxCurrencies = computed<string[]>(() => {
    const missing = new Set<string>();
    for (const asset of this.assetsWithMarketValue()) {
      if (asset.fxUnavailable) {
        missing.add(asset.currency);
      }
    }
    return Array.from(missing);
  });

  readonly effectiveBannerError = computed<string | null>(() => {
    const directError = this.refreshError() || this.assetStore.error();
    if (directError) {
      return directError;
    }
    const missing = this.missingFxCurrencies();
    if (missing.length > 0) {
      return `部分外幣匯率暫無法取得（${missing.join('、')}），該外幣暫未計入總資產淨值。`;
    }
    return null;
  });

  private async loadInitialDashboard(): Promise<void> {
    await this.assetStore.loadAssets();
    if (this.assetStore.error()) {
      this.isStale.set(true);
      this.refreshError.set('資產資料載入失敗，請重試。');
      return;
    }

    const activeAssets = this.assetStore.activeAssets();
    const hasSymbols = extractTrackedSymbols(activeAssets).length > 0;
    const hasForeign =
      extractForeignCurrencies(activeAssets, this.settingsStore.baseCurrency()).length > 0;

    if (!hasSymbols && !hasForeign) {
      this.lastUpdated.set(new Date());
      this.isStale.set(false);
    }
  }

  async refreshDashboard(): Promise<void> {
    if (this.isRefreshing()) return;
    this.isRefreshing.set(true);
    this.refreshError.set(null);

    try {
      await this.assetStore.loadAssets();
      const assetsOk = !this.assetStore.error();
      const pricesOk = await this.marketStore.refreshPricesAsync();
      const foreignCurrencies = extractForeignCurrencies(
        this.assetStore.activeAssets(),
        this.settingsStore.baseCurrency(),
      );
      const ratesOk = await this.rateStore.loadRatesAsync(
        foreignCurrencies,
        this.settingsStore.baseCurrency(),
        true,
      );

      if (assetsOk && pricesOk && ratesOk) {
        this.lastUpdated.set(new Date());
        this.isStale.set(false);
        this.refreshError.set(null);
      } else {
        this.isStale.set(true);
        this.refreshError.set('部分報價或匯率更新失敗，目前顯示先前的快取資料。');
      }
    } catch (error: unknown) {
      console.error('Refresh failed', error);
      this.isStale.set(true);
      this.refreshError.set('資料更新失敗，請稍後重試。');
    } finally {
      this.isRefreshing.set(false);
    }
  }

  onSelectAsset(asset: AssetView): void {
    this.modalService.open(AssetDetailModalComponent, { asset });
  }

  onAddAsset(): void {
    const hasPremium = this.authStore.hasPremiumAccess();
    const currentCount = this.assetStore.assets().length;

    if (!hasPremium && currentCount >= this.FREE_USER_ASSET_LIMIT) {
      this.modalService.open(FriendCodePromptComponent, {
        reason: '一般會員最多可建立 5 筆資產，輸入小G之友序號即可解鎖無上限資產庫。',
      });
      return;
    }

    this.modalService.open(AssetTypePickerComponent);
  }
}
