import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  Signal,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { map, startWith } from 'rxjs/operators';
import { getLocalISODate } from '../../core/helpers/date.helper';
import { AssetView } from '../../core/models/asset.model';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { ModalService } from '../../core/services/modal.service';
import { AssetStore } from '../../core/store/asset.store';
import { RateStore } from '../../core/store/exchange-rate.store';
import { SettingsStore } from '../../core/store/settings.store';
import { TransactionStore } from '../../core/store/transaction.store';
import { estimateSourceAmount } from '../../core/utils/currency-fx.utils';
import { formatCurrencyAmount } from '../../core/utils/format.utils';
import { isImeComposing } from '../../core/utils/ime.utils';
import { parseNormalizedNumber, validateNumericField } from './asset-form.utils';
import {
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

interface TransactionFormRawValue {
  date: string;
  price: string;
  quantity: string;
  amount: string;
  exchange_rate: string;
  source_asset_id: number | null;
  source_amount: string;
  note: string;
}

type TransactionFormControls = {
  date: FormControl<string>;
  price: FormControl<string>;
  quantity: FormControl<string>;
  amount: FormControl<string>;
  exchange_rate: FormControl<string>;
  source_asset_id: FormControl<number | null>;
  source_amount: FormControl<string>;
  note: FormControl<string>;
};

@Component({
  selector: 'app-transaction-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  templateUrl: './transaction-form.html',
  styleUrls: ['./transaction-form.scss'],
})
export class TransactionFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly modalService = inject(ModalService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly assetStore = inject(AssetStore);
  private readonly transactionStore = inject(TransactionStore);
  private readonly hostEl = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  readonly rateStore = inject(RateStore);
  readonly settingsStore = inject(SettingsStore);
  private isConfirmingClose = false;

  readonly data = input.required<TransactionFormData>();

  readonly asset = computed(() => this.data().asset);
  readonly action = computed(() => this.data().action);
  readonly pendingDirection = signal<'RECEIVABLE' | 'PAYABLE'>('RECEIVABLE');
  readonly fundingSources = this.assetStore.cashAssets;

  readonly isPositiveAction = computed(() => isPositiveTransactionAction(this.action()));
  readonly isMarketAsset = computed(() => isMarketAssetType(this.asset().asset_type));

  readonly uiConfig = computed(() =>
    getTransactionUiConfig(this.action(), this.asset().name, this.pendingDirection()),
  );

  readonly submitted = signal(false);
  readonly isSubmitting = signal(false);
  readonly submitError = signal<string | null>(null);
  readonly blurredFields = signal<ReadonlySet<string>>(new Set());

  readonly form: FormGroup<TransactionFormControls>;
  readonly formValues: Signal<TransactionFormRawValue>;

  readonly currentCurrency = computed(() => this.asset().currency);
  readonly selectedSourceId = computed(() => this.formValues().source_asset_id);

  readonly showExchangeRate = computed(() => {
    const isForeign = this.currentCurrency() !== this.settingsStore.baseCurrency();
    return isForeign && !this.selectedSourceId();
  });

  readonly referenceRate = computed(() => {
    const currency = this.currentCurrency();
    const base = this.settingsStore.baseCurrency();
    if (currency === base) return null;
    return this.rateStore.rateMap()[`${currency}-${base}`] ?? null;
  });

  readonly selectedSourceCurrency = computed(() => {
    const id = this.selectedSourceId();
    if (!id) return null;
    return this.fundingSources().find((a) => a.id === Number(id))?.currency ?? null;
  });

  readonly estimatedCost = computed<number | null>(() => {
    const amt = parseNormalizedNumber(this.formValues().amount).value ?? 0;
    const rate = parseNormalizedNumber(this.formValues().exchange_rate).value;
    if (rate === null || !Number.isFinite(rate) || rate <= 0) {
      return null;
    }
    return Math.round(amt * rate);
  });

  readonly formattedEstimatedCost = computed(() => {
    const cost = this.estimatedCost();
    if (cost === null) {
      return '匯率暫無法取得';
    }
    return formatCurrencyAmount(cost, this.settingsStore.baseCurrency());
  });

  readonly maxSellQty = computed(() => (this.action() === 'SELL' ? this.asset().quantity : null));

  readonly formattedMaxSellQty = computed(() => {
    const maxQty = this.maxSellQty();
    if (maxQty === null) return '';
    return new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 6 }).format(maxQty);
  });

  readonly fieldErrors = computed<Record<string, string | null>>(() => {
    const val = this.formValues();
    const maxSell = this.maxSellQty();
    return {
      date: val.date.trim() ? null : '請選擇交易日期',
      price: validateNumericField(val.price, { min: 0, label: '單價' }),
      quantity: validateNumericField(val.quantity, {
        min: 0,
        max: maxSell ?? undefined,
        label: '數量',
      }),
      amount: validateNumericField(val.amount, {
        required: true,
        min: 0,
        label: this.uiConfig().label,
      }),
      exchange_rate: this.showExchangeRate()
        ? validateNumericField(val.exchange_rate, {
            min: 0,
            minExclusive: true,
            label: '估值匯率',
          })
        : null,
      source_amount: this.selectedSourceId()
        ? validateNumericField(val.source_amount, { min: 0, label: '實際帳戶金額' })
        : null,
    };
  });

  readonly hasValidationErrors = computed(() =>
    Object.values(this.fieldErrors()).some((msg) => msg !== null),
  );

  constructor() {
    const today = getLocalISODate();

    this.form = this.fb.group({
      date: this.fb.nonNullable.control(today),
      price: this.fb.nonNullable.control(''),
      quantity: this.fb.nonNullable.control(''),
      amount: this.fb.nonNullable.control(''),
      exchange_rate: this.fb.nonNullable.control(''),
      source_asset_id: this.fb.control<number | null>(null),
      source_amount: this.fb.nonNullable.control(''),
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

      if (autoFill && showRate && refRate !== null && !currentRate.trim()) {
        this.form.patchValue({ exchange_rate: String(refRate) });
      }
    });

    const unregisterGuard = this.modalService.registerCloseGuard(() =>
      this.confirmDiscardIfDirty(),
    );
    this.destroyRef.onDestroy(() => unregisterGuard());
  }

  getError(fieldName: string): string | null {
    if (!this.submitted() && !this.blurredFields().has(fieldName)) {
      return null;
    }
    return this.fieldErrors()[fieldName] ?? null;
  }

  onNumericBlur(fieldName: keyof TransactionFormControls): void {
    const control = this.form.controls[fieldName];
    const raw = String(control.value ?? '');
    if (!raw.trim()) {
      return;
    }

    const parsed = parseNormalizedNumber(raw);
    if (parsed.valid && parsed.value !== null) {
      const normalizedStr = String(parsed.value);
      if (normalizedStr !== raw) {
        this.form.patchValue({ [fieldName]: normalizedStr } as Partial<TransactionFormRawValue>);
      }
    }

    this.markBlurred(fieldName);
  }

  onFieldBlur(fieldName: string, rawValue: unknown): void {
    if (String(rawValue ?? '').trim()) {
      this.markBlurred(fieldName);
    }
  }

  onInputEnter(event: Event): void {
    if (isImeComposing(event as KeyboardEvent)) {
      event.preventDefault();
    }
  }

  private markBlurred(fieldName: string): void {
    this.blurredFields.update((set) => {
      if (set.has(fieldName)) return set;
      const next = new Set(set);
      next.add(fieldName);
      return next;
    });
  }

  private updateSourceAmountEstimate(): void {
    const sourceId = this.selectedSourceId();
    const amount = parseNormalizedNumber(this.formValues().amount).value ?? 0;

    if (!sourceId || amount <= 0) {
      if (untracked(() => this.form.controls.source_amount.value) !== '' && !sourceId) {
        this.form.patchValue({ source_amount: '' }, { emitEvent: false });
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
      untracked(() => this.form.controls.source_amount.value) !== String(nextSourceAmt)
    ) {
      this.form.patchValue({ source_amount: String(nextSourceAmt) }, { emitEvent: false });
    }
  }

  onPriceOrQtyChange(): void {
    if (!this.isMarketAsset()) {
      this.updateSourceAmountEstimate();
      return;
    }

    const price = parseNormalizedNumber(this.form.controls.price.value).value;
    const qty = parseNormalizedNumber(this.form.controls.quantity.value).value;
    const calcAmount = computeAmountFromPriceAndQty(price, qty);
    if (calcAmount !== null) {
      this.form.patchValue({ amount: String(calcAmount) });
    }
    this.updateSourceAmountEstimate();
  }

  onAmountChange(): void {
    if (!this.isMarketAsset()) {
      this.updateSourceAmountEstimate();
      return;
    }

    const amount = parseNormalizedNumber(this.form.controls.amount.value).value;
    const qty = parseNormalizedNumber(this.form.controls.quantity.value).value;
    const price = computePriceFromAmountAndQty(amount, qty);
    if (price !== null) {
      this.form.patchValue({ price: String(price) });
    }
    this.updateSourceAmountEstimate();
  }

  fillMaxAmount(): void {
    const currentBalance = this.asset().book_value;
    if (currentBalance >= 0) return;

    this.form.patchValue({ amount: String(Math.abs(currentBalance)) });
    this.updateSourceAmountEstimate();
  }

  onRateFocus(): void {
    const currentVal = this.form.controls.exchange_rate.value;
    const ref = this.referenceRate();
    if (!currentVal.trim() && ref !== null) {
      this.form.patchValue({ exchange_rate: String(ref) });
    }
  }

  private async confirmDiscardIfDirty(): Promise<boolean> {
    if (!this.form.dirty || this.isSubmitting()) {
      return true;
    }
    if (this.isConfirmingClose) {
      return false;
    }
    this.isConfirmingClose = true;
    try {
      return await this.confirmDialog.openConfirm({
        title: '放棄未儲存的變更？',
        message: '您尚有未儲存的交易內容，確定要關閉並放棄編輯嗎？',
        confirmText: '放棄編輯',
        cancelText: '繼續編輯',
        tone: 'danger',
      });
    } finally {
      this.isConfirmingClose = false;
    }
  }

  close(): void {
    void this.modalService.requestClose();
  }

  setPendingDirection(dir: 'RECEIVABLE' | 'PAYABLE'): void {
    this.pendingDirection.set(dir);
  }

  async submit(): Promise<void> {
    if (this.isSubmitting()) {
      return;
    }

    this.submitted.set(true);
    this.submitError.set(null);

    if (this.hasValidationErrors()) {
      afterNextRender(
        () => {
          const firstInvalid = this.hostEl.nativeElement.querySelector(
            '[aria-invalid="true"]',
          ) as HTMLElement | null;
          firstInvalid?.focus();
        },
        { injector: this.injector },
      );
      return;
    }

    const raw = this.form.getRawValue();
    const payload = buildTransactionPayload({
      asset: this.asset(),
      action: this.action(),
      pendingDirection: this.pendingDirection(),
      isPositiveAction: this.isPositiveAction(),
      showExchangeRate: this.showExchangeRate(),
      referenceRate: this.referenceRate(),
      baseCurrency: this.settingsStore.baseCurrency(),
      formValue: {
        date: raw.date,
        price: parseNormalizedNumber(raw.price).value,
        quantity: parseNormalizedNumber(raw.quantity).value,
        amount: parseNormalizedNumber(raw.amount).value,
        exchange_rate: parseNormalizedNumber(raw.exchange_rate).value,
        source_asset_id: raw.source_asset_id,
        source_amount: parseNormalizedNumber(raw.source_amount).value,
        note: raw.note.trim(),
      },
      fundingSources: this.fundingSources(),
    });

    this.isSubmitting.set(true);
    const created = await this.transactionStore.addTransaction(payload);
    this.isSubmitting.set(false);

    if (created) {
      this.modalService.close();
      return;
    }

    this.submitError.set(this.transactionStore.error() || '交易送出失敗，請稍後再試。');
  }
}
