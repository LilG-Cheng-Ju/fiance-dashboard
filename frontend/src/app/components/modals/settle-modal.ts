import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { CommonModule, DatePipe, DecimalPipe } from '@angular/common';
import { getLocalISODate } from '../../core/helpers/date.helper';
import { AssetView, TransactionType } from '../../core/models/asset.model';
import { Transaction, TransactionCreate } from '../../core/models/transaction.model';
import { ModalService } from '../../core/services/modal.service';
import { ToastService } from '../../core/services/toast.service';
import { AssetStore } from '../../core/store/asset.store';
import { RateStore } from '../../core/store/exchange-rate.store';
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
  imports: [CommonModule, DatePipe, DecimalPipe, InfoTooltipComponent],
  templateUrl: './settle-modal.html',
  styleUrls: ['./settle-modal.scss'],
})
export class SettleModalComponent {
  readonly data = input.required<SettleModalData>();

  private readonly modalService = inject(ModalService);
  private readonly toastService = inject(ToastService);
  private readonly assetStore = inject(AssetStore);
  private readonly transactionStore = inject(TransactionStore);
  readonly rateStore = inject(RateStore);

  readonly canonicalBaseCurrency = 'TWD';

  readonly selectedTargetId = signal<number | null>(null);
  readonly isSubmitting = signal(false);
  readonly errorMsg = signal<string | null>(null);
  readonly isFxError = signal(false);
  readonly hasCreatedLinkedTx = signal(false);
  private linkedTxCreatedForId: number | null = null;

  readonly tx = computed(() => this.data().transaction);
  readonly pendingAsset = computed(() => this.data().asset);
  readonly normalizedCurrency = computed(() => this.pendingAsset().currency.trim().toUpperCase());

  readonly availableTargets = computed(() => {
    const currency = this.normalizedCurrency();
    return this.assetStore
      .cashAssets()
      .filter((a) => a.currency.trim().toUpperCase() === currency);
  });

  readonly direction = computed(() => (this.tx().amount > 0 ? 'INFLOW' : 'OUTFLOW'));

  readonly isForeignToCanonicalBase = computed(
    () => this.normalizedCurrency() !== this.canonicalBaseCurrency,
  );

  readonly requiresCanonicalFxRate = computed(
    () =>
      this.isForeignToCanonicalBase() &&
      this.direction() === 'INFLOW' &&
      this.selectedTargetId() !== null,
  );

  readonly canonicalFxRate = computed<number | null>(() => {
    const currency = this.normalizedCurrency();
    if (currency === this.canonicalBaseCurrency) {
      return 1.0;
    }
    const rawRate = this.rateStore.rateMap()[`${currency}-${this.canonicalBaseCurrency}`];
    return typeof rawRate === 'number' && Number.isFinite(rawRate) && rawRate > 0
      ? rawRate
      : null;
  });

  readonly canonicalBaseCost = computed<number | null>(() => {
    const fxRate = this.canonicalFxRate();
    if (fxRate === null) {
      return null;
    }
    return Number((Math.abs(this.tx().amount) * fxRate).toFixed(4));
  });

  readonly formattedCanonicalBaseCost = computed(() => {
    const cost = this.canonicalBaseCost();
    if (cost === null) {
      return '匯率暫無法取得';
    }
    return formatCurrencyAmount(cost, this.canonicalBaseCurrency);
  });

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

  constructor() {
    effect(() => {
      const currency = this.normalizedCurrency();
      if (currency && currency !== this.canonicalBaseCurrency) {
        untracked(() => {
          this.rateStore.loadRate({
            fromCurr: currency,
            toCurr: this.canonicalBaseCurrency,
          });
        });
      }
    });

    effect(() => {
      const needsFx = this.requiresCanonicalFxRate();
      const fxRate = this.canonicalFxRate();
      if (this.isFxError() && (!needsFx || fxRate !== null)) {
        untracked(() => {
          this.isFxError.set(false);
          this.errorMsg.set(null);
        });
      }
    });
  }

  onTargetChange(event: Event): void {
    const raw = (event.target as HTMLSelectElement).value;
    if (!raw) {
      this.selectedTargetId.set(null);
    } else {
      const parsed = Number(raw);
      this.selectedTargetId.set(Number.isFinite(parsed) && parsed > 0 ? parsed : null);
    }

    if (this.isFxError()) {
      this.isFxError.set(false);
      this.errorMsg.set(null);
    }
  }

  reloadCanonicalRate(): void {
    const currency = this.normalizedCurrency();
    if (!currency || currency === this.canonicalBaseCurrency) {
      return;
    }
    this.rateStore.loadRate({
      fromCurr: currency,
      toCurr: this.canonicalBaseCurrency,
      force: true,
    });
  }

  close(): void {
    this.modalService.close();
  }

  async submitSettlement(): Promise<void> {
    if (this.isSubmitting()) {
      return;
    }

    this.errorMsg.set(null);
    this.isFxError.set(false);

    const targetId = this.selectedTargetId();
    const originalTx = this.tx();

    if (targetId && this.linkedTxCreatedForId !== originalTx.id) {
      const payload = this.buildCashFlowPayload(targetId, originalTx);
      if (!payload) {
        this.isFxError.set(true);
        this.errorMsg.set(
          `無法取得 ${this.normalizedCurrency()}/${this.canonicalBaseCurrency} 匯率，無法計算外幣現金平均成本；請重新取得匯率或改選「不連動」。`,
        );
        return;
      }

      this.isSubmitting.set(true);
      const created = await this.transactionStore.addTransaction(payload);
      if (!created) {
        this.isSubmitting.set(false);
        this.errorMsg.set('結清失敗，無法寫入連動帳戶紀錄，請稍後重試。');
        this.toastService.error('結清失敗，請稍後再試');
        return;
      }
      this.linkedTxCreatedForId = originalTx.id;
      this.hasCreatedLinkedTx.set(true);
    } else {
      this.isSubmitting.set(true);
    }

    const deleted = await this.transactionStore.deleteTransaction(originalTx.id);
    if (!deleted) {
      this.isSubmitting.set(false);
      this.errorMsg.set('結清失敗，無法更新待結清項目，請稍後重試。');
      this.toastService.error('結清失敗，請稍後再試');
      return;
    }

    this.isSubmitting.set(false);
    this.close();
  }

  private buildCashFlowPayload(
    targetAssetId: number,
    pendingTx: Transaction,
  ): TransactionCreate | null {
    const isInflow = this.direction() === 'INFLOW';
    const amount = Math.abs(pendingTx.amount);
    const note = `結清: ${this.pendingAsset().name} ${pendingTx.note ? '- ' + pendingTx.note : ''}`;
    const currency = this.normalizedCurrency();

    if (currency === this.canonicalBaseCurrency) {
      return {
        asset_id: targetAssetId,
        transaction_type: isInflow ? TransactionType.DEPOSIT : TransactionType.WITHDRAW,
        amount: isInflow ? amount : -amount,
        transaction_date: `${getLocalISODate()}T00:00:00`,
        note,
        exchange_rate: 1.0,
      };
    }

    const fxRate = this.canonicalFxRate();
    if (isInflow) {
      // Fail closed: backend apply_simple_transaction computes foreign CASH weighted average_cost
      // strictly from source_amount (TWD); omitting it triggers a 1:1 fallback that corrupts basis.
      if (fxRate === null) {
        return null;
      }

      return {
        asset_id: targetAssetId,
        transaction_type: TransactionType.DEPOSIT,
        amount,
        transaction_date: `${getLocalISODate()}T00:00:00`,
        note,
        exchange_rate: fxRate,
        source_amount: Number((amount * fxRate).toFixed(4)),
        source_currency: this.canonicalBaseCurrency,
      };
    }

    return {
      asset_id: targetAssetId,
      transaction_type: TransactionType.WITHDRAW,
      amount: -amount,
      transaction_date: `${getLocalISODate()}T00:00:00`,
      note,
      exchange_rate: fxRate ?? undefined,
    };
  }
}
