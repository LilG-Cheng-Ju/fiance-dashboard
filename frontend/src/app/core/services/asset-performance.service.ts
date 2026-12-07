import { Injectable, inject } from '@angular/core';
import { Asset, AssetView } from '../models/asset.model';
import { Transaction } from '../models/transaction.model';
import { SettingsStore } from '../store/settings.store';
import { computeAssetPerformance } from '../utils/asset-performance.utils';

@Injectable({
  providedIn: 'root',
})
export class AssetPerformanceService {
  private settingsStore = inject(SettingsStore);

  /**
   * Computes asset valuation and PnL using current base currency and display settings.
   */
  computePerformance(
    asset: Asset,
    marketPrice: number,
    rateToBase: number | null,
    transactions?: Transaction[],
  ): AssetView {
    return computeAssetPerformance(
      asset,
      marketPrice,
      rateToBase,
      this.settingsStore.baseCurrency(),
      this.settingsStore.showOriginalCurrency(),
      transactions,
    );
  }
}
