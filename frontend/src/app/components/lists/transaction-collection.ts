import { Component, computed, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AssetType, AssetView } from '../../core/models/asset.model';
import { Transaction } from '../../core/models/transaction.model';
import { TransactionItemComponent } from './transaction-item';

interface ActionButton {
  label: string;
  icon: string;
  action: string;
  class: 'btn-primary' | 'btn-secondary';
}

@Component({
  selector: 'app-transaction-collection',
  standalone: true,
  imports: [CommonModule, TransactionItemComponent],
  templateUrl: './transaction-collection.html',
  styleUrls: ['./transaction-collection.scss'],
})
export class TransactionCollectionComponent {
  asset = input.required<AssetView>();
  transactions = input.required<Transaction[]>();
  loading = input<boolean>(false);

  actionSelected = output<string>();
  settleTransaction = output<Transaction>();
  deleteTransaction = output<number>();

  buttons = computed<ActionButton[]>(() => {
    switch (this.asset().asset_type) {
      case AssetType.CASH:
        return [
          { label: '存入', icon: 'add', action: 'DEPOSIT', class: 'btn-primary' },
          { label: '提款', icon: 'remove', action: 'WITHDRAW', class: 'btn-secondary' },
        ];

      case AssetType.STOCK:
        return [
          { label: '買入', icon: 'add_shopping_cart', action: 'BUY', class: 'btn-primary' },
          { label: '賣出', icon: 'sell', action: 'SELL', class: 'btn-secondary' },
          { label: '領息', icon: 'savings', action: 'DIVIDEND', class: 'btn-secondary' },
        ];

      case AssetType.CRYPTO:
      case AssetType.GOLD:
        return [
          { label: '買入', icon: 'add_shopping_cart', action: 'BUY', class: 'btn-primary' },
          { label: '賣出', icon: 'sell', action: 'SELL', class: 'btn-secondary' },
        ];

      case AssetType.PENDING:
        return [{ label: '新增款項', icon: 'post_add', action: 'ADD_ITEM', class: 'btn-primary' }];

      case AssetType.CREDIT_CARD:
        return [
          { label: '新增消費', icon: 'credit_card', action: 'ADD_EXPENSE', class: 'btn-primary' },
          { label: '繳卡費', icon: 'payments', action: 'PAY_BILL', class: 'btn-secondary' },
        ];

      case AssetType.LIABILITY:
        return [{ label: '還款', icon: 'payments', action: 'REPAY', class: 'btn-primary' }];

      default:
        return [];
    }
  });

  handleAction(action: string): void {
    this.actionSelected.emit(action);
  }

  handleSettle(tx: Transaction): void {
    this.settleTransaction.emit(tx);
  }

  handleDelete(id: number): void {
    this.deleteTransaction.emit(id);
  }
}
