import { Component, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { getAssetRgb } from '../../core/config/asset.config';
import { AssetView } from '../../core/models/asset.model';
import { Transaction } from '../../core/models/transaction.model';
import { AssetPerformanceService } from '../../core/services/asset-performance.service';
import { ModalService } from '../../core/services/modal.service';
import { AssetStore } from '../../core/store/asset.store';
import { SettingsStore } from '../../core/store/settings.store';
import { TransactionStore } from '../../core/store/transaction.store';
import { TransactionFormComponent, TransactionFormData } from '../forms/transaction-form';
import { TransactionCollectionComponent } from '../lists/transaction-collection';
import { AssetSummaryComponent } from '../widgets/asset-summary';
import { SettleModalComponent, SettleModalData } from './settle-modal';

@Component({
  selector: 'app-asset-detail-modal',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, AssetSummaryComponent, TransactionCollectionComponent],
  templateUrl: './asset-detail-modal.html',
  styleUrls: ['./asset-detail-modal.scss'],
})
export class AssetDetailModalComponent implements OnInit, OnDestroy {
  data = input.required<{ asset: AssetView }>();

  private modalService = inject(ModalService);
  private assetStore = inject(AssetStore);
  private performanceService = inject(AssetPerformanceService);
  readonly transactionStore = inject(TransactionStore);
  readonly settingsStore = inject(SettingsStore);

  isEditingName = signal(false);
  nameControl = new FormControl('', { nonNullable: true, validators: [Validators.required] });

  asset = computed(() => {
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

  themeColor = computed(() => getAssetRgb(this.asset().asset_type));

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
  }

  saveName(): void {
    if (this.nameControl.invalid) return;

    const newName = this.nameControl.value.trim();
    if (newName === this.asset().name) {
      this.isEditingName.set(false);
      return;
    }

    void this.assetStore.updateAsset({
      id: this.asset().id,
      data: { name: newName },
    });
    this.isEditingName.set(false);
  }

  cancelEditName(): void {
    this.isEditingName.set(false);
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
      alert('Feature coming soon');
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

  onDeleteTransaction(id: number): void {
    const confirmDelete = confirm('確定要刪除這筆交易嗎？\n注意：相關的資產餘額與成本將會回滾。');
    if (!confirmDelete) return;

    void this.transactionStore.deleteTransaction(id);
  }

  onDeleteAsset(): void {
    const confirmed = confirm(`Are you sure you want to delete ${this.asset().name}?`);
    if (confirmed) {
      void this.assetStore.deleteAsset(this.asset().id);
      this.close();
    }
  }
}
