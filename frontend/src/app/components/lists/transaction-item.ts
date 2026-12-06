import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { AssetType, TransactionType } from '../../core/models/asset.model';
import { Transaction } from '../../core/models/transaction.model';
import { SettingsStore } from '../../core/store/settings.store';
import { formatCurrencyAmount, getPolaritySymbol } from '../../core/utils/format.utils';
import { getTransactionTypeLabel } from '../forms/transaction-form.utils';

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
  readonly deleteTransaction = output<Transaction>();

  readonly settingsStore = inject(SettingsStore);

  readonly isMarketAsset = computed(() => {
    const type = this.assetType();
    return [AssetType.STOCK, AssetType.CRYPTO, AssetType.GOLD].includes(type);
  });

  readonly showSettleBtn = computed(
    () => this.assetType() === AssetType.PENDING && this.transaction().amount !== 0,
  );

  readonly typeLabel = computed(() =>
    getTransactionTypeLabel(this.transaction().transaction_type, this.assetType()),
  );

  readonly rowActionContext = computed(() => {
    const dateStr = this.transaction().transaction_date.slice(0, 10);
    return `${dateStr} ${this.typeLabel()}交易`;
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
