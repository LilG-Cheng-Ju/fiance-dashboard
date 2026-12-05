import { Component, Signal, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { map, startWith } from 'rxjs/operators';
import { getLocalISODate } from '../../core/helpers/date.helper';
import { AssetView } from '../../core/models/asset.model';
import { ModalService } from '../../core/services/modal.service';
import { AssetStore } from '../../core/store/asset.store';
import { RateStore } from '../../core/store/exchange-rate.store';
import { SettingsStore } from '../../core/store/settings.store';
import { TransactionStore } from '../../core/store/transaction.store';
import { estimateSourceAmount } from '../../core/utils/currency-fx.utils';
import {
  TransactionFormValue,
  buildTransactionPayload,
  computeAmountFromPriceAndQty,
  computePriceFromAmountAndQty,
  getTransactionUiConfig,
  isMarketAssetType,
  isPositiveTransactionAction,
} from './transaction-form.utils';

export interface TransactionFormData {
  asset: AssetView;
  action: string;
}

type TransactionFormControls = {
  date: FormControl<string>;
  price: FormControl<number | null>;
  quantity: FormControl<number | null>;
  amount: FormControl<number | null>;
  exchange_rate: FormControl<number | null>;
  source_asset_id: FormControl<number | null>;
  source_amount: FormControl<number | null>;
  note: FormControl<string>;
};

@Component({
  selector: 'app-transaction-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './transaction-form.html',
  styleUrls: ['./transaction-form.scss'],
})
export class TransactionFormComponent {
  private fb = inject(FormBuilder);
  private modalService = inject(ModalService);
  private assetStore = inject(AssetStore);
  private transactionStore = inject(TransactionStore);
  readonly rateStore = inject(RateStore);
  readonly settingsStore = inject(SettingsStore);

  data = input.required<TransactionFormData>();

  asset = computed(() => this.data().asset);
  action = computed(() => this.data().action);
  pendingDirection = signal<'RECEIVABLE' | 'PAYABLE'>('RECEIVABLE');
  fundingSources = this.assetStore.cashAssets;

  isPositiveAction = computed(() => isPositiveTransactionAction(this.action()));
  isMarketAsset = computed(() => isMarketAssetType(this.asset().asset_type));

  uiConfig = computed(() =>
    getTransactionUiConfig(this.action(), this.asset().name, this.pendingDirection()),
  );

  form: FormGroup<TransactionFormControls>;
  formValues: Signal<TransactionFormValue>;

  currentCurrency = computed(() => this.asset().currency);
  selectedSourceId = computed(() => this.formValues().source_asset_id);

  showExchangeRate = computed(() => {
    const isForeign = this.currentCurrency() !== this.settingsStore.baseCurrency();
    return isForeign && !this.selectedSourceId();
  });

  referenceRate = computed(() => {
    const currency = this.currentCurrency();
    const base = this.settingsStore.baseCurrency();
    if (currency === base) return null;
    return this.rateStore.rateMap()[`${currency}-${base}`] ?? null;
  });

  selectedSourceCurrency = computed(() => {
    const id = this.selectedSourceId();
    if (!id) return null;
    return this.fundingSources().find((a) => a.id === Number(id))?.currency ?? null;
  });

  estimatedCost = computed(() => {
    const amt = this.formValues().amount ?? 0;
    const rate = this.formValues().exchange_rate ?? 1;
    return Math.round(amt * rate);
  });

  maxSellQty = computed(() => (this.action() === 'SELL' ? this.asset().quantity : null));
  exceedsSellQty = computed(() => {
    const maxQty = this.maxSellQty();
    return maxQty !== null && (this.formValues().quantity ?? 0) > maxQty;
  });

  constructor() {
    const today = getLocalISODate();

    this.form = this.fb.group({
      date: this.fb.nonNullable.control(today, Validators.required),
      price: this.fb.control<number | null>(null),
      quantity: this.fb.control<number | null>(null),
      amount: this.fb.control<number | null>(null, [Validators.required, Validators.min(0)]),
      exchange_rate: this.fb.control<number | null>(null),
      source_asset_id: this.fb.control<number | null>(null),
      source_amount: this.fb.control<number | null>(null),
      note: this.fb.nonNullable.control(''),
    });

    this.formValues = toSignal(
      this.form.valueChanges.pipe(
        startWith(this.form.getRawValue()),
        map(() => this.form.getRawValue()),
      ),
      { initialValue: this.form.getRawValue() },
    );

    effect(() => {
      this.updateSourceAmountEstimate();
    });

    effect(() => {
      const curr = this.currentCurrency();
      const base = this.settingsStore.baseCurrency();
      if (curr && curr !== base) {
        this.rateStore.loadRate({ fromCurr: curr, toCurr: base });
      }
    });

    effect(() => {
      const autoFill = this.settingsStore.autoFillExchangeRate();
      const showRate = this.showExchangeRate();
      const refRate = this.referenceRate();
      const currentRate = untracked(() => this.form.controls.exchange_rate.value);

      if (autoFill && showRate && refRate !== null && currentRate === null) {
        this.form.patchValue({ exchange_rate: refRate });
      }
    });
  }

  private updateSourceAmountEstimate(): void {
    const sourceId = this.selectedSourceId();
    const amount = this.formValues().amount ?? 0;

    if (!sourceId || amount <= 0) {
      if (untracked(() => this.form.controls.source_amount.value) !== null && !sourceId) {
        this.form.patchValue({ source_amount: null }, { emitEvent: false });
      }
      return;
    }

    const sourceAsset = this.fundingSources().find((a) => a.id === Number(sourceId));
    if (!sourceAsset) return;

    const nextSourceAmt = estimateSourceAmount(
      amount,
      this.currentCurrency(),
      sourceAsset.currency,
      this.settingsStore.baseCurrency(),
      this.rateStore.rateMap(),
    );

    if (
      nextSourceAmt !== null &&
      untracked(() => this.form.controls.source_amount.value) !== nextSourceAmt
    ) {
      this.form.patchValue({ source_amount: nextSourceAmt }, { emitEvent: false });
    }
  }

  onPriceOrQtyChange(): void {
    if (!this.isMarketAsset()) {
      this.updateSourceAmountEstimate();
      return;
    }

    const calcAmount = computeAmountFromPriceAndQty(
      this.form.controls.price.value,
      this.form.controls.quantity.value,
    );
    if (calcAmount !== null) {
      this.form.patchValue({ amount: calcAmount }, { emitEvent: false });
    }
    this.updateSourceAmountEstimate();
  }

  onAmountChange(): void {
    if (!this.isMarketAsset()) {
      this.updateSourceAmountEstimate();
      return;
    }

    const price = computePriceFromAmountAndQty(
      this.form.controls.amount.value,
      this.form.controls.quantity.value,
    );
    if (price !== null) {
      this.form.patchValue({ price }, { emitEvent: false });
    }
    this.updateSourceAmountEstimate();
  }

  fillMaxAmount(): void {
    const currentBalance = this.asset().book_value;
    if (currentBalance >= 0) return;

    this.form.patchValue({ amount: Math.abs(currentBalance) });
    this.updateSourceAmountEstimate();
  }

  onRateFocus(): void {
    const currentVal = this.form.controls.exchange_rate.value;
    const ref = this.referenceRate();
    if (currentVal === null && ref !== null) {
      this.form.patchValue({ exchange_rate: ref });
    }
  }

  close(): void {
    this.modalService.close();
  }

  setPendingDirection(dir: 'RECEIVABLE' | 'PAYABLE'): void {
    this.pendingDirection.set(dir);
  }

  async submit(): Promise<void> {
    if (this.form.invalid || this.exceedsSellQty()) return;

    const payload = buildTransactionPayload({
      asset: this.asset(),
      action: this.action(),
      pendingDirection: this.pendingDirection(),
      isPositiveAction: this.isPositiveAction(),
      showExchangeRate: this.showExchangeRate(),
      formValue: this.form.getRawValue(),
      fundingSources: this.fundingSources(),
    });

    const created = await this.transactionStore.addTransaction(payload);
    if (created) {
      this.close();
    }
  }
}
