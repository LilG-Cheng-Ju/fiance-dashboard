import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CommonModule, DecimalPipe } from '@angular/common';
import { AssetType, AssetView } from '../../core/models/asset.model';
import { SettingsStore } from '../../core/store/settings.store';
import {
  formatCurrencyAmount,
  formatSignedNumber,
  getPolaritySymbol,
} from '../../core/utils/format.utils';

@Component({
  selector: 'app-asset-summary',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, DecimalPipe],
  templateUrl: './asset-summary.html',
  styleUrls: ['./asset-summary.scss'],
})
export class AssetSummaryComponent {
  private readonly settingsStore = inject(SettingsStore);

  asset = input.required<AssetView>();
  baseCurrency = input<string>('TWD');
  privacyMode = input<boolean | undefined>(undefined);

  readonly effectivePrivacyMode = computed(
    () => this.privacyMode() ?? this.settingsStore.privacyMode(),
  );

  readonly isCashLike = computed(() => {
    const type = this.asset().asset_type;
    return [
      AssetType.CASH,
      AssetType.PENDING,
      AssetType.LIABILITY,
      AssetType.CREDIT_CARD,
    ].includes(type);
  });

  readonly isForeign = computed(() => this.asset().currency !== this.baseCurrency());

  readonly isMarketAsset = computed(() => {
    const type = this.asset().asset_type;
    return [AssetType.STOCK, AssetType.CRYPTO, AssetType.GOLD].includes(type);
  });

  readonly showHoldings = computed(() => !this.isCashLike());

  readonly showPnl = computed(() => {
    if (this.isCashLike()) {
      return this.asset().asset_type === AssetType.CASH && this.isForeign();
    }
    return true;
  });

  readonly valueLabel = computed(() => {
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

  readonly marketPriceLabel = computed(() =>
    this.asset().asset_type === AssetType.GOLD ? '目前金價' : '目前市價',
  );

  readonly formattedDisplayAmount = computed(() => {
    const amount = this.asset().displayAmount;
    if (amount === null) {
      return '匯率暫無法取得';
    }
    return formatCurrencyAmount(amount, this.asset().displayCurrency);
  });

  readonly formattedAverageCost = computed(() =>
    formatCurrencyAmount(this.asset().average_cost, this.asset().currency, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }),
  );

  readonly formattedMarketPrice = computed(() =>
    formatCurrencyAmount(this.asset().marketPrice || 0, this.asset().currency, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }),
  );

  readonly unrealizedPnlLabel = computed(() => {
    const baseLabel = this.isCashLike() ? '匯差損益' : '帳面損益 (價差)';
    return this.isForeign() ? `${baseLabel} (${this.baseCurrency()})` : baseLabel;
  });

  readonly totalPnlLabel = computed(() => `總損益 (含匯差) (${this.baseCurrency()})`);

  readonly unrealizedPnlDisplay = computed(() => {
    const pnl = this.asset().unrealizedPnl ?? 0;
    const roi = this.asset().returnRate ?? 0;
    return {
      value: pnl,
      symbol: getPolaritySymbol(pnl),
      amount: formatCurrencyAmount(pnl, this.baseCurrency(), { showSign: true }),
      roi: `${formatSignedNumber(roi, 2)}%`,
    };
  });

  readonly totalPnlDisplay = computed(() => {
    const pnl = this.asset().totalPnl ?? 0;
    const roi = this.asset().totalReturnRate ?? 0;
    return {
      value: pnl,
      symbol: getPolaritySymbol(pnl),
      amount: formatCurrencyAmount(pnl, this.baseCurrency(), { showSign: true }),
      roi: `${formatSignedNumber(roi, 2)}%`,
    };
  });
}
