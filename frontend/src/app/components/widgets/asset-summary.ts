import { Component, computed, input } from '@angular/core';
import { CommonModule, DecimalPipe } from '@angular/common';
import { AssetType, AssetView } from '../../core/models/asset.model';
import { getAssetRgb } from '../../core/config/asset.config';

@Component({
  selector: 'app-asset-summary',
  standalone: true,
  imports: [CommonModule, DecimalPipe],
  templateUrl: './asset-summary.html',
  styleUrls: ['./asset-summary.scss'],
})
export class AssetSummaryComponent {
  asset = input.required<AssetView>();
  baseCurrency = input<string>('TWD');

  themeColor = computed(() => getAssetRgb(this.asset().asset_type));

  isCashLike = computed(() => {
    const type = this.asset().asset_type;
    return [
      AssetType.CASH,
      AssetType.PENDING,
      AssetType.LIABILITY,
      AssetType.CREDIT_CARD,
    ].includes(type);
  });

  isForeign = computed(() => this.asset().currency !== this.baseCurrency());

  isMarketAsset = computed(() => {
    const type = this.asset().asset_type;
    return [AssetType.STOCK, AssetType.CRYPTO, AssetType.GOLD].includes(type);
  });

  showHoldings = computed(() => !this.isCashLike());

  avgCostLabel = computed(() => {
    if (this.isCashLike()) {
      return this.asset().asset_type === AssetType.CASH && this.isForeign()
        ? '平均匯率'
        : null;
    }
    return '平均成本';
  });

  showPnl = computed(() => {
    if (this.isCashLike()) {
      return this.asset().asset_type === AssetType.CASH && this.isForeign();
    }
    return true;
  });

  valueLabel = computed(() => {
    switch (this.asset().asset_type) {
      case AssetType.LIABILITY:
        return '待還餘額';
      case AssetType.CREDIT_CARD:
        return '待繳金額';
      case AssetType.PENDING:
        return '待結算金額';
      case AssetType.CASH:
        return '目前餘額';
      default:
        return '目前市值';
    }
  });

  marketPriceLabel = computed(() =>
    this.asset().asset_type === AssetType.GOLD ? '目前金價' : '目前市價',
  );
}
