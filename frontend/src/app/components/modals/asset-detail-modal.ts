import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { AssetView } from '../../core/models/asset.model';
import { Transaction } from '../../core/models/transaction.model';
import { AssetPerformanceService } from '../../core/services/asset-performance.service';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { ModalService } from '../../core/services/modal.service';
import { ToastService } from '../../core/services/toast.service';
import { AssetStore } from '../../core/store/asset.store';
import { SettingsStore } from '../../core/store/settings.store';
import { TransactionStore } from '../../core/store/transaction.store';
import { formatCurrencyAmount, getAssetTypeLabel } from '../../core/utils/format.utils';
import { isImeComposing } from '../../core/utils/ime.utils';
import { getTransactionTypeLabel } from '../forms/transaction-form.utils';
import { TransactionFormComponent, TransactionFormData } from '../forms/transaction-form';
import { TransactionCollectionComponent } from '../lists/transaction-collection';
import { AssetSummaryComponent } from '../widgets/asset-summary';
import { SettleModalComponent, SettleModalData } from './settle-modal';

@Component({
  selector: 'app-asset-detail-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    AssetSummaryComponent,
    TransactionCollectionComponent,
  ],
  templateUrl: './asset-detail-modal.html',
  styleUrls: ['./asset-detail-modal.scss'],
})
export class AssetDetailModalComponent implements OnInit, OnDestroy {
  readonly data = input.required<{ asset: AssetView }>();

  private readonly modalService = inject(ModalService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly toastService = inject(ToastService);
  private readonly assetStore = inject(AssetStore);
  private readonly performanceService = inject(AssetPerformanceService);
  readonly transactionStore = inject(TransactionStore);
  readonly settingsStore = inject(SettingsStore);

  private readonly renameInput = viewChild<ElementRef<HTMLInputElement>>('renameInput');
  private readonly editBtn = viewChild<ElementRef<HTMLButtonElement>>('editBtn');

  readonly isEditingName = signal(false);
  readonly nameControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required],
  });

  readonly asset = computed(() => {
    const initialView = this.data().asset;
    const id = initialView.id;
    const currentAsset = this.assetStore.activeAssets().find((a) => a.id === id) || initialView;
    const txs = this.transactionStore.transactions();

    return this.performanceService.computePerformance(
      currentAsset,
      initialView.marketPrice,
      initialView.exchangeRate,
      txs,
    );
  });

  readonly assetTypeLabel = computed(() => getAssetTypeLabel(this.asset().asset_type));

  ngOnInit(): void {
    if (this.data().asset.id) {
      this.transactionStore.loadTransactionsByAsset({ assetId: this.data().asset.id });
    }
  }

  ngOnDestroy(): void {
    this.transactionStore.clearState();
  }

  close(): void {
    this.modalService.close();
  }

  startEditName(): void {
    this.nameControl.setValue(this.asset().name);
    this.isEditingName.set(true);
    setTimeout(() => {
      const inputEl = this.renameInput()?.nativeElement;
      inputEl?.focus();
      inputEl?.select();
    }, 0);
  }

  onRenameEnter(event: Event): void {
    if (isImeComposing(event as KeyboardEvent)) {
      return;
    }
    event.preventDefault();
    this.saveName();
  }

  saveName(): void {
    if (!this.isEditingName()) {
      return;
    }

    const newName = this.nameControl.value.trim();
    if (!newName) {
      this.cancelEditName();
      return;
    }

    this.isEditingName.set(false);
    if (newName === this.asset().name) {
      return;
    }

    void this.assetStore.updateAsset({
      id: this.asset().id,
      data: { name: newName },
    });
  }

  cancelEditName(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.isEditingName.set(false);
    setTimeout(() => {
      this.editBtn()?.nativeElement.focus();
    }, 0);
  }

  onToggleNetWorth(event: Event): void {
    const target = event.target as HTMLInputElement;
    void this.assetStore.updateAsset({
      id: this.asset().id,
      data: { include_in_net_worth: target.checked },
    });
  }

  onTransactionAction(action: string): void {
    if (action === 'DIVIDEND') {
      this.toastService.info('股息紀錄功能即將推出');
      return;
    }
    this.modalService.open<TransactionFormData>(TransactionFormComponent, {
      asset: this.asset(),
      action,
    });
  }

  onSettleTransaction(tx: Transaction): void {
    this.modalService.open<SettleModalData>(SettleModalComponent, {
      asset: this.asset(),
      transaction: tx,
    });
  }

  async onDeleteTransaction(tx: Transaction): Promise<void> {
    const asset = this.asset();
    const typeLabel = getTransactionTypeLabel(tx.transaction_type, asset.asset_type);
    const dateLabel = tx.transaction_date.slice(0, 10);
    const amountLabel = formatCurrencyAmount(tx.amount, asset.currency, { showSign: true });

    const accepted = await this.confirmDialog.openConfirm({
      title: '刪除交易紀錄',
      message: `確定要刪除「${dateLabel} ${typeLabel}（${amountLabel}）」這筆交易嗎？相關的資產餘額與成本將會回滾，且無法復原。`,
      confirmText: '確認刪除',
      cancelText: '取消',
      tone: 'danger',
    });

    if (!accepted) {
      return;
    }

    void this.transactionStore.deleteTransaction(tx.id);
  }

  async onDeleteAsset(): Promise<void> {
    const accepted = await this.confirmDialog.openConfirm({
      title: '刪除資產',
      message: `確定要刪除「${this.asset().name}」嗎？此操作將一併移除相關交易紀錄且無法復原。`,
      confirmText: '確認刪除',
      cancelText: '取消',
      tone: 'danger',
    });

    if (accepted) {
      void this.assetStore.deleteAsset(this.asset().id);
      this.close();
    }
  }
}
