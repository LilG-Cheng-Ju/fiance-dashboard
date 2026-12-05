import { Component, computed, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { getLocalISODate } from '../../core/helpers/date.helper';
import { AssetView, TransactionType } from '../../core/models/asset.model';
import { Transaction, TransactionCreate } from '../../core/models/transaction.model';
import { ModalService } from '../../core/services/modal.service';
import { AssetStore } from '../../core/store/asset.store';
import { TransactionStore } from '../../core/store/transaction.store';
import { InfoTooltipComponent } from '../widgets/info-tooltip';

export interface SettleModalData {
  transaction: Transaction;
  asset: AssetView;
}

@Component({
  selector: 'app-settle-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, InfoTooltipComponent],
  templateUrl: './settle-modal.html',
  styleUrls: ['./settle-modal.scss'],
})
export class SettleModalComponent {
  data = input.required<SettleModalData>();

  private modalService = inject(ModalService);
  private assetStore = inject(AssetStore);
  private transactionStore = inject(TransactionStore);

  selectedTargetId = signal<number | null>(null);
  isSubmitting = signal(false);

  tx = computed(() => this.data().transaction);
  pendingAsset = computed(() => this.data().asset);

  availableTargets = computed(() => {
    const currency = this.pendingAsset().currency;
    return this.assetStore.cashAssets().filter((a) => a.currency === currency);
  });

  direction = computed(() => (this.tx().amount > 0 ? 'INFLOW' : 'OUTFLOW'));

  actionLabel = computed(() => {
    const action = this.direction() === 'INFLOW' ? '去向' : '來源';
    return `資金${action}`;
  });

  close(): void {
    this.modalService.close();
  }

  async confirm(): Promise<void> {
    if (this.isSubmitting()) return;
    this.isSubmitting.set(true);

    const targetId = this.selectedTargetId();
    const originalTx = this.tx();

    if (targetId) {
      const created = await this.transactionStore.addTransaction(
        this.buildCashFlowPayload(targetId, originalTx),
      );
      if (!created) {
        this.isSubmitting.set(false);
        alert('結清失敗，請稍後再試');
        return;
      }
    }

    const deleted = await this.transactionStore.deleteTransaction(originalTx.id);
    if (!deleted) {
      this.isSubmitting.set(false);
      alert('結清失敗，請稍後再試');
      return;
    }

    this.close();
  }

  private buildCashFlowPayload(targetAssetId: number, pendingTx: Transaction): TransactionCreate {
    const isInflow = this.direction() === 'INFLOW';
    const amount = Math.abs(pendingTx.amount);
    const note = `結清: ${this.pendingAsset().name} ${pendingTx.note ? '- ' + pendingTx.note : ''}`;

    return {
      asset_id: targetAssetId,
      transaction_type: isInflow ? TransactionType.DEPOSIT : TransactionType.WITHDRAW,
      amount: isInflow ? amount : -amount,
      transaction_date: `${getLocalISODate()}T00:00:00`,
      note,
      exchange_rate: 1.0,
    };
  }
}
