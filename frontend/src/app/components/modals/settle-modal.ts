import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { getLocalISODate } from '../../core/helpers/date.helper';
import { AssetView, TransactionType } from '../../core/models/asset.model';
import { Transaction, TransactionCreate } from '../../core/models/transaction.model';
import { ModalService } from '../../core/services/modal.service';
import { ToastService } from '../../core/services/toast.service';
import { AssetStore } from '../../core/store/asset.store';
import { TransactionStore } from '../../core/store/transaction.store';
import { formatCurrencyAmount, getPolaritySymbol } from '../../core/utils/format.utils';
import { InfoTooltipComponent } from '../widgets/info-tooltip';

export interface SettleModalData {
  transaction: Transaction;
  asset: AssetView;
}

@Component({
  selector: 'app-settle-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, DatePipe, InfoTooltipComponent],
  templateUrl: './settle-modal.html',
  styleUrls: ['./settle-modal.scss'],
})
export class SettleModalComponent {
  readonly data = input.required<SettleModalData>();

  private readonly modalService = inject(ModalService);
  private readonly toastService = inject(ToastService);
  private readonly assetStore = inject(AssetStore);
  private readonly transactionStore = inject(TransactionStore);

  readonly selectedTargetId = signal<number | null>(null);
  readonly isSubmitting = signal(false);
  readonly errorMsg = signal<string | null>(null);
  readonly hasCreatedLinkedTx = signal(false);
  private linkedTxCreatedForId: number | null = null;

  readonly tx = computed(() => this.data().transaction);
  readonly pendingAsset = computed(() => this.data().asset);

  readonly availableTargets = computed(() => {
    const currency = this.pendingAsset().currency;
    return this.assetStore.cashAssets().filter((a) => a.currency === currency);
  });

  readonly direction = computed(() => (this.tx().amount > 0 ? 'INFLOW' : 'OUTFLOW'));

  readonly actionLabel = computed(() => {
    const action = this.direction() === 'INFLOW' ? '去向' : '來源';
    return `資金${action}`;
  });

  readonly formattedAmount = computed(() => {
    const amt = this.tx().amount;
    const symbol = getPolaritySymbol(amt);
    const formatted = formatCurrencyAmount(amt, this.pendingAsset().currency, { showSign: true });
    return symbol ? `${symbol} ${formatted}` : formatted;
  });

  onTargetChange(event: Event): void {
    const raw = (event.target as HTMLSelectElement).value;
    if (!raw) {
      this.selectedTargetId.set(null);
      return;
    }
    const parsed = Number(raw);
    this.selectedTargetId.set(Number.isFinite(parsed) && parsed > 0 ? parsed : null);
  }

  close(): void {
    this.modalService.close();
  }

  async submitSettlement(): Promise<void> {
    if (this.isSubmitting()) {
      return;
    }

    this.errorMsg.set(null);
    this.isSubmitting.set(true);

    const targetId = this.selectedTargetId();
    const originalTx = this.tx();

    if (targetId && this.linkedTxCreatedForId !== originalTx.id) {
      const created = await this.transactionStore.addTransaction(
        this.buildCashFlowPayload(targetId, originalTx),
      );
      if (!created) {
        this.isSubmitting.set(false);
        this.errorMsg.set('結清失敗，無法寫入連動帳戶紀錄，請稍後重試。');
        this.toastService.error('結清失敗，請稍後再試');
        return;
      }
      this.linkedTxCreatedForId = originalTx.id;
      this.hasCreatedLinkedTx.set(true);
    }

    const deleted = await this.transactionStore.deleteTransaction(originalTx.id);
    if (!deleted) {
      this.isSubmitting.set(false);
      this.errorMsg.set('結清失敗，無法更新待結清項目，請稍後重試。');
      this.toastService.error('結清失敗，請稍後再試');
      return;
    }

    this.close();
  }

  private buildCashFlowPayload(targetAssetId: number, pendingTx: Transaction): TransactionCreate {
    const isInflow = this.direction() === 'INFLOW';
    const amount = Math.abs(pendingTx.amount);
    const note = `結清: ${this.pendingAsset().name} ${pendingTx.note ? '- ' + pendingTx.note : ''}`;

    const exchangeRate = this.pendingAsset().currency === 'TWD' ? 1.0 : undefined;

    return {
      asset_id: targetAssetId,
      transaction_type: isInflow ? TransactionType.DEPOSIT : TransactionType.WITHDRAW,
      amount: isInflow ? amount : -amount,
      transaction_date: `${getLocalISODate()}T00:00:00`,
      note,
      exchange_rate: exchangeRate,
    };
  }
}
