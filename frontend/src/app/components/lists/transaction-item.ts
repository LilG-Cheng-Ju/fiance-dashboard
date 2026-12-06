import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { AssetType, TransactionType } from '../../core/models/asset.model';
import { Transaction } from '../../core/models/transaction.model';
import { SettingsStore } from '../../core/store/settings.store';
import { formatCurrencyAmount, getPolaritySymbol } from '../../core/utils/format.utils';

@Component({
  selector: 'app-transaction-item',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  templateUrl: './transaction-item.html',
  styleUrls: ['./transaction-item.scss'],
})
export class TransactionItemComponent {
  readonly transaction = input.required<Transaction>();
  readonly currency = input.required<string>();
  readonly assetType = input.required<AssetType>();

  readonly settle = output<Transaction>();
  readonly deleteTransaction = output<number>();

  readonly settingsStore = inject(SettingsStore);

  readonly isMarketAsset = computed(() => {
    const type = this.assetType();
    return [AssetType.STOCK, AssetType.CRYPTO, AssetType.GOLD].includes(type);
  });

  readonly showSettleBtn = computed(
    () => this.assetType() === AssetType.PENDING && this.transaction().amount !== 0,
  );

  readonly typeLabel = computed(() => {
    const type = this.transaction().transaction_type;
    const assetType = this.assetType();

    if (assetType === AssetType.CREDIT_CARD) {
      if (type === TransactionType.WITHDRAW) return '消費';
      if (type === TransactionType.DEPOSIT) return '繳款';
    }

    switch (type) {
      case TransactionType.BUY:
        return '買入';
      case TransactionType.SELL:
        return '賣出';
      case TransactionType.DEPOSIT:
        return '存入';
      case TransactionType.WITHDRAW:
        return '提領';
      case TransactionType.DIVIDEND:
        return '股息';
      case TransactionType.INITIAL:
        return '初始';
      case TransactionType.TRANSFER_IN:
        return '轉入';
      case TransactionType.TRANSFER_OUT:
        return '轉出';
      case TransactionType.ADJUSTMENT:
        return '調整';
      case TransactionType.INTEREST:
        return '利息';
      default:
        return '其他';
    }
  });

  readonly isAccentType = computed(() => {
    const type = this.transaction().transaction_type;
    return (
      type === TransactionType.BUY ||
      type === TransactionType.DEPOSIT ||
      type === TransactionType.DIVIDEND ||
      type === TransactionType.TRANSFER_IN
    );
  });

  readonly signedMainQuantity = computed(() => {
    const qty = this.transaction().quantity_change;
    const symbol = getPolaritySymbol(qty);
    const formatted = new Intl.NumberFormat('zh-TW', {
      maximumFractionDigits: 6,
      signDisplay: 'exceptZero',
    }).format(Object.is(qty, -0) ? 0 : qty);
    return symbol ? `${symbol} ${formatted}` : formatted;
  });

  readonly signedMainAmount = computed(() => {
    const amt = this.transaction().amount;
    const symbol = getPolaritySymbol(amt);
    const formatted = formatCurrencyAmount(amt, this.currency(), { showSign: true });
    return symbol ? `${symbol} ${formatted}` : formatted;
  });

  readonly formattedSubAmount = computed(() =>
    formatCurrencyAmount(this.transaction().amount, this.currency(), { showSign: true }),
  );

  readonly formattedSourceAmount = computed(() => {
    const sourceAmt = this.transaction().source_amount;
    if (sourceAmt === undefined || sourceAmt === null) {
      return '';
    }
    return formatCurrencyAmount(
      sourceAmt,
      this.transaction().source_currency || this.currency(),
    );
  });
}
