import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule, DOCUMENT } from '@angular/common';
import { AssetCollectionComponent } from '../../components/cards/asset-collection';
import { TotalWealthCard } from '../../components/cards/total-wealth-card';
import { TrendCardComponent } from '../../components/cards/trend-card';
import { WidgetCollectionComponent } from '../../components/cards/widget-collection';
import { AssetDetailModalComponent } from '../../components/modals/asset-detail-modal';
import { AssetTypePickerComponent } from '../../components/modals/asset-type-picker';
import { FriendCodePromptComponent } from '../../components/modals/friend-code-prompt';
import { DesktopHeaderComponent } from '../../components/widgets/desktop-header';
import { MobileNavComponent } from '../../components/widgets/mobile-nav';
import { ASSET_CONFIG } from '../../core/config/asset.config';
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
  standalone: true,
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
  private document = inject(DOCUMENT);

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
  readonly lastUpdated = signal(new Date());

  constructor() {
    effect(() => {
      const assets = this.assetStore.activeAssets();
      if (assets.length === 0) return;

      const symbolsToTrack = extractTrackedSymbols(assets);
      this.marketStore.startTracking(symbolsToTrack);
    });

    effect(() => {
      const assets = this.assetStore.assets();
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
      const user = this.authStore.backendUser();

      if (
        user &&
        user.role === UserRole.USER &&
        !user.has_seen_friend_code_prompt &&
        !this.modalService.isOpen()
      ) {
        untracked(() => {
          this.modalService.open(FriendCodePromptComponent);
        });
      }
    });
  }

  ngOnInit(): void {
    this.initThemeVariables();
    void this.assetStore.loadAssets();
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
      const rateToBase = isBaseCurrency ? 1.0 : rates[`${asset.currency}-${baseCurr}`] || 1.0;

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
      .filter((a) => a.include_in_net_worth)
      .reduce((sum, a) => sum + a.baseMarketValue, 0);
  });

  private initThemeVariables(): void {
    (Object.keys(ASSET_CONFIG) as Array<keyof typeof ASSET_CONFIG>).forEach((key) => {
      const config = ASSET_CONFIG[key];
      const type = key.toLowerCase();
      this.setVar(`--theme-${type}-rgb`, config.rgb);
    });
  }

  private setVar(name: string, value: string): void {
    this.document.documentElement.style.setProperty(name, value);
  }

  async refreshDashboard(): Promise<void> {
    if (this.isRefreshing()) return;
    this.isRefreshing.set(true);

    try {
      await this.assetStore.loadAssets();
      this.marketStore.refreshPrices();

      const foreignCurrencies = this.rateStore.foreignCurrencies();
      const base = this.settingsStore.baseCurrency();

      foreignCurrencies.forEach((curr) => {
        this.rateStore.loadRate({ fromCurr: curr, toCurr: base, force: true });
      });

      setTimeout(() => {
        this.lastUpdated.set(new Date());
        this.isRefreshing.set(false);
      }, 800);
    } catch (error: unknown) {
      console.error('Refresh failed', error);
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
      alert(
        `一般會員最多只能新增 ${this.FREE_USER_ASSET_LIMIT} 筆資產。\n請輸入好友序號或升級以解鎖無限制功能！`,
      );
      this.modalService.open(FriendCodePromptComponent);
      return;
    }

    this.modalService.open(AssetTypePickerComponent);
  }
}
