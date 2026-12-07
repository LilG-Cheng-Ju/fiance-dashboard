import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { CommonModule, DecimalPipe } from '@angular/common';
import { AssetView } from '../../core/models/asset.model';
import {
  formatCurrencyAmount,
  formatSignedNumber,
  getAssetTypeLabel,
  getPolaritySymbol,
} from '../../core/utils/format.utils';

@Component({
  selector: 'app-asset-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, DecimalPipe],
  templateUrl: './asset-card.html',
  styleUrls: ['./asset-card.scss'],
})
export class AssetCard {
  asset = input.required<AssetView>();
  privacyMode = input<boolean>(false);
  selectAsset = output<AssetView>();

  readonly marketPrice = computed(() => this.asset().marketPrice);
  readonly displayCurrency = computed(() => this.asset().displayCurrency);
  readonly displayAmount = computed(() => this.asset().displayAmount);
  readonly pnl = computed(() => this.asset().unrealizedPnl ?? 0);
  readonly hasValidPnl = computed(
    () => this.asset().unrealizedPnl !== null && !this.asset().fxUnavailable,
  );
  readonly roi = computed(() => this.asset().returnRate || 0);
  readonly exchangeRate = computed(() => this.asset().exchangeRate);

  readonly typeLabel = computed(() => getAssetTypeLabel(this.asset().asset_type));
  readonly formattedAmount = computed(() => {
    const amount = this.displayAmount();
    if (amount === null) {
      return '匯率暫無法取得';
    }
    return formatCurrencyAmount(amount, this.displayCurrency());
  });
  readonly formattedMarketPrice = computed(() =>
    formatCurrencyAmount(this.marketPrice() || 0, this.asset().currency, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }),
  );
  readonly pnlBadge = computed(() => ({
    symbol: getPolaritySymbol(this.pnl()),
    roi: `${formatSignedNumber(this.roi(), 2)}%`,
  }));

  openDetail(): void {
    this.selectAsset.emit(this.asset());
  }
}
