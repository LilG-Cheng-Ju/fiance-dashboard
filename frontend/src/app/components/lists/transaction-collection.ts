import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { AssetType, AssetView } from '../../core/models/asset.model';
import { Transaction } from '../../core/models/transaction.model';
import { TransactionItemComponent } from './transaction-item';

interface ActionButton {
  label: string;
  icon: string;
  action: string;
  variant: 'btn-primary' | 'btn-ghost';
}

@Component({
  selector: 'app-transaction-collection',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TransactionItemComponent],
  templateUrl: './transaction-collection.html',
  styleUrls: ['./transaction-collection.scss'],
})
export class TransactionCollectionComponent {
  readonly asset = input.required<AssetView>();
  readonly transactions = input.required<Transaction[]>();
  readonly loading = input<boolean>(false);

  readonly actionSelected = output<string>();
  readonly settleTransaction = output<Transaction>();
  readonly deleteTransaction = output<Transaction>();

  readonly buttons = computed<ActionButton[]>(() => {
    switch (this.asset().asset_type) {
      case AssetType.CASH:
        return [
          { label: '存入', icon: 'add', action: 'DEPOSIT', variant: 'btn-primary' },
          { label: '提款', icon: 'remove', action: 'WITHDRAW', variant: 'btn-ghost' },
        ];

      case AssetType.STOCK:
        return [
          { label: '買入', icon: 'add_shopping_cart', action: 'BUY', variant: 'btn-primary' },
          { label: '賣出', icon: 'sell', action: 'SELL', variant: 'btn-ghost' },
          { label: '領息', icon: 'savings', action: 'DIVIDEND', variant: 'btn-ghost' },
        ];

      case AssetType.CRYPTO:
      case AssetType.GOLD:
        return [
          { label: '買入', icon: 'add_shopping_cart', action: 'BUY', variant: 'btn-primary' },
          { label: '賣出', icon: 'sell', action: 'SELL', variant: 'btn-ghost' },
        ];

      case AssetType.PENDING:
        return [{ label: '新增款項', icon: 'post_add', action: 'ADD_ITEM', variant: 'btn-primary' }];

      case AssetType.CREDIT_CARD:
        return [
          { label: '新增消費', icon: 'credit_card', action: 'ADD_EXPENSE', variant: 'btn-primary' },
          { label: '繳卡費', icon: 'payments', action: 'PAY_BILL', variant: 'btn-ghost' },
        ];

      case AssetType.LIABILITY:
        return [{ label: '還款', icon: 'payments', action: 'REPAY', variant: 'btn-primary' }];

      default:
        return [];
    }
  });

  handleAction(action: string): void {
    this.actionSelected.emit(action);
  }

  handlePrimaryEmptyAction(): void {
    const primary = this.buttons()[0];
    if (primary) {
      this.actionSelected.emit(primary.action);
    }
  }

  handleSettle(tx: Transaction): void {
    this.settleTransaction.emit(tx);
  }

  handleDelete(tx: Transaction): void {
    this.deleteTransaction.emit(tx);
  }
}
