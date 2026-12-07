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
import { DecimalPipe } from '@angular/common';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { map, startWith } from 'rxjs/operators';
import { getLocalISODate } from '../../core/helpers/date.helper';
import { AssetCreate, AssetType } from '../../core/models/asset.model';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { ModalService } from '../../core/services/modal.service';
import { AssetStore } from '../../core/store/asset.store';
import { RateStore } from '../../core/store/exchange-rate.store';
import { SettingsStore } from '../../core/store/settings.store';
import { computeImpliedExchangeRate, estimateSourceAmount } from '../../core/utils/currency-fx.utils';
import { formatCurrencyAmount } from '../../core/utils/format.utils';
import { isImeComposing } from '../../core/utils/ime.utils';
import { InfoTooltipComponent } from '../widgets/info-tooltip';
import {
  buildSimpleAssetPayload,
  getSimpleAssetFormConfig,
  parseNormalizedNumber,
  validateNumericField,
} from './asset-form.utils';

export interface SimpleAssetFormData {
  assetType: string;
}

interface SimpleAssetFormRawValue {
  name: string;
  currency: string;
  amount: string;
  exchange_rate: string;
  date: string;
  include_in_net_worth: boolean;
  note: string;
  source_asset_id: number | null;
  source_amount: string;
}

type SimpleAssetFormControls = {
  name: FormControl<string>;
  currency: FormControl<string>;
  amount: FormControl<string>;
  exchange_rate: FormControl<string>;
  date: FormControl<string>;
  include_in_net_worth: FormControl<boolean>;
  note: FormControl<string>;
  source_asset_id: FormControl<number | null>;
  source_amount: FormControl<string>;
};

@Component({
  selector: 'app-simple-asset-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, ReactiveFormsModule, InfoTooltipComponent],
  templateUrl: './simple-asset-form.html',
  styleUrls: ['./simple-asset-form.scss'],
})
export class SimpleAssetFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly modalService = inject(ModalService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly assetStore = inject(AssetStore);
  private readonly hostEl = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private isConfirmingClose = false;

  readonly rateStore = inject(RateStore);
  readonly settingsStore = inject(SettingsStore);

  readonly data = input<SimpleAssetFormData>({ assetType: 'CASH' });
  readonly assetType: Signal<string> = computed(() => this.data().assetType);
  readonly pendingDirection = signal<'RECEIVABLE' | 'PAYABLE'>('RECEIVABLE');
  readonly fundingSources = this.assetStore.cashAssets;

  readonly config = computed(() =>
    getSimpleAssetFormConfig(this.assetType(), this.pendingDirection()),
  );

  readonly submitted = signal(false);
  readonly isSubmitting = signal(false);
  readonly submitError = signal<string | null>(null);
  readonly blurredFields = signal<ReadonlySet<string>>(new Set());

  readonly form: FormGroup<SimpleAssetFormControls>;
  readonly formValues: Signal<SimpleAssetFormRawValue>;

  readonly currentCurrency = computed(
    () => this.formValues().currency || this.settingsStore.baseCurrency(),
  );
  readonly amountValue = computed(
    () => parseNormalizedNumber(this.formValues().amount).value ?? 0,
  );
  readonly rateValue = computed(
    () => parseNormalizedNumber(this.formValues().exchange_rate).value,
  );
  readonly selectedSourceId = computed(() => this.formValues().source_asset_id);
  readonly sourceAmountValue = computed(
    () => parseNormalizedNumber(this.formValues().source_amount).value,
  );

  readonly showExchangeRate = computed(
    () => this.currentCurrency() !== this.settingsStore.baseCurrency() && !this.selectedSourceId(),
  );

  readonly selectedSourceCurrency = computed(() => {
    const id = this.selectedSourceId();
    if (!id) return null;
    return this.fundingSources().find((a) => a.id === Number(id))?.currency ?? null;
  });

  readonly referenceRate = computed(() => {
    const currency = this.currentCurrency();
    const base = this.settingsStore.baseCurrency();
    if (currency === base) return null;
    return this.rateStore.rateMap()[`${currency}-${base}`] ?? null;
  });

  readonly estimatedCost = computed<number | null>(() => {
    const amt = this.amountValue();
    const rate = this.rateValue();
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

  readonly impliedExchangeRate = computed(() =>
    computeImpliedExchangeRate(
      this.sourceAmountValue(),
      this.amountValue(),
      this.selectedSourceCurrency(),
      this.currentCurrency(),
    ),
  );

  readonly fieldErrors = computed<Record<string, string | null>>(() => {
    const val = this.formValues();
    return {
      name: val.name.trim() ? null : '請輸入資產名稱',
      currency: val.currency.trim() ? null : '請選擇幣別',
      amount: validateNumericField(val.amount, {
        required: true,
        min: 0,
        label: this.config().amountLabel,
      }),
      exchange_rate: this.showExchangeRate()
        ? validateNumericField(val.exchange_rate, {
            min: 0,
            minExclusive: true,
            label: '估值匯率',
          })
        : null,
      source_amount: this.selectedSourceId()
        ? validateNumericField(val.source_amount, { min: 0, label: '實際扣款金額' })
        : null,
    };
  });

  readonly hasValidationErrors = computed(() =>
    Object.values(this.fieldErrors()).some((msg) => msg !== null),
  );

  constructor() {
    const today = getLocalISODate();
    const baseCurr = this.settingsStore.baseCurrency();

    this.form = this.fb.group({
      name: this.fb.nonNullable.control(''),
      currency: this.fb.nonNullable.control(baseCurr),
      amount: this.fb.nonNullable.control(''),
      exchange_rate: this.fb.nonNullable.control('1'),
      date: this.fb.nonNullable.control(today),
      include_in_net_worth: this.fb.nonNullable.control(true),
      note: this.fb.nonNullable.control(''),
      source_asset_id: this.fb.control<number | null>(null),
      source_amount: this.fb.nonNullable.control(''),
    });

    this.formValues = toSignal(
      this.form.valueChanges.pipe(
        startWith(this.form.getRawValue()),
        map(() => this.form.getRawValue()),
      ),
      { initialValue: this.form.getRawValue() },
    );

    this.form.controls.currency.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((curr) => {
        const base = this.settingsStore.baseCurrency();
        if (curr && curr !== base) {
          this.form.patchValue({ exchange_rate: '' });
          this.rateStore.loadRate({ fromCurr: curr, toCurr: base });
        } else if (curr === base) {
          this.form.patchValue({ exchange_rate: '1' });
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

    effect(() => {
      const sourceId = this.selectedSourceId();
      const base = this.settingsStore.baseCurrency();
      if (sourceId) {
        const sourceAsset = this.fundingSources().find((a) => a.id === Number(sourceId));
        if (sourceAsset && sourceAsset.currency !== base) {
          this.rateStore.loadRate({ fromCurr: sourceAsset.currency, toCurr: base });
        }
      }
    });

    effect(() => {
      const cfg = this.config();
      const control = this.form.controls.include_in_net_worth;
      if (control.pristine) {
        this.form.patchValue({ include_in_net_worth: cfg.defaultNetWorth }, { emitEvent: false });
      }
    });

    effect(() => {
      const sourceId = this.selectedSourceId();
      const amount = this.amountValue();
      const targetCurrency = this.currentCurrency();
      const baseCurrency = this.settingsStore.baseCurrency();

      if (!sourceId) {
        if (untracked(() => this.form.controls.source_amount.value) !== '') {
          this.form.patchValue({ source_amount: '' });
        }
        return;
      }

      const sourceAsset = this.fundingSources().find((a) => a.id === Number(sourceId));
      if (!sourceAsset) return;

      const nextSourceAmt =
        amount === 0
          ? 0
          : estimateSourceAmount(
              amount,
              targetCurrency,
              sourceAsset.currency,
              baseCurrency,
              this.rateStore.rateMap(),
            );

      if (
        nextSourceAmt !== null &&
        untracked(() => this.form.controls.source_amount.value) !== String(nextSourceAmt)
      ) {
        this.form.patchValue({ source_amount: String(nextSourceAmt) });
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

  onFieldBlur(fieldName: string, rawValue: unknown): void {
    if (String(rawValue ?? '').trim()) {
      this.markBlurred(fieldName);
    }
  }

  onNumericBlur(fieldName: keyof SimpleAssetFormControls): void {
    const control = this.form.controls[fieldName];
    const raw = String(control.value ?? '');
    if (!raw.trim()) {
      return;
    }

    const parsed = parseNormalizedNumber(raw);
    if (parsed.valid && parsed.value !== null) {
      const normalizedStr = String(parsed.value);
      if (normalizedStr !== raw) {
        this.form.patchValue({ [fieldName]: normalizedStr } as Partial<SimpleAssetFormRawValue>);
      }
    }

    this.markBlurred(fieldName);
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
        message: '您尚有未儲存的資產設定，確定要關閉並放棄編輯嗎？',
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
    let payload: AssetCreate;
    try {
      payload = buildSimpleAssetPayload(
        this.assetType() as AssetType,
        {
          name: raw.name.trim(),
          currency: raw.currency,
          amount: parseNormalizedNumber(raw.amount).value,
          exchange_rate: parseNormalizedNumber(raw.exchange_rate).value,
          date: raw.date,
          include_in_net_worth: raw.include_in_net_worth,
          note: raw.note.trim(),
          source_asset_id: raw.source_asset_id,
          source_amount: parseNormalizedNumber(raw.source_amount).value,
        },
        this.config().isLiability,
        this.settingsStore.baseCurrency(),
        this.referenceRate(),
        this.rateStore.rateMap(),
        this.fundingSources(),
      );
    } catch (err: unknown) {
      this.submitError.set(err instanceof Error ? err.message : '匯率暫無法取得，請確認後重試。');
      return;
    }

    this.isSubmitting.set(true);
    await this.assetStore.addAsset(payload);
    this.isSubmitting.set(false);

    const storeErr = this.assetStore.error();
    if (storeErr) {
      this.submitError.set(storeErr);
      return;
    }

    this.modalService.close();
  }
}
