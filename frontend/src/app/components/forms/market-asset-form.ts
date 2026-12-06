import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  Signal,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { combineLatest, of } from 'rxjs';
import { debounceTime, distinctUntilChanged, map, startWith, switchMap } from 'rxjs/operators';
import { getLocalISODate } from '../../core/helpers/date.helper';
import { AssetType } from '../../core/models/asset.model';
import { MarketService } from '../../core/services/market.service';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { ModalService } from '../../core/services/modal.service';
import { AssetStore } from '../../core/store/asset.store';
import { RateStore } from '../../core/store/exchange-rate.store';
import { SettingsStore } from '../../core/store/settings.store';
import { computeImpliedExchangeRate, estimateSourceAmount } from '../../core/utils/currency-fx.utils';
import { isImeComposing } from '../../core/utils/ime.utils';
import { InfoTooltipComponent } from '../widgets/info-tooltip';
import {
  buildMarketAssetPayload,
  getCurrencyForStockRegion,
  isMarketCurrencyLocked,
  parseNormalizedNumber,
  validateNumericField,
} from './asset-form.utils';
import { SimpleAssetFormData } from './simple-asset-form';

interface MarketFormConfig {
  title: string;
  nameExample: string;
}

interface MarketAssetFormRawValue {
  name: string;
  symbol: string;
  region: string;
  currency: string;
  gold_unit: string;
  price: string;
  quantity: string;
  total_native_cost: string;
  source_asset_id: number | null;
  source_amount: string;
  date: string;
  include_in_net_worth: boolean;
  note: string;
}

type MarketAssetFormControls = {
  name: FormControl<string>;
  symbol: FormControl<string>;
  region: FormControl<string>;
  currency: FormControl<string>;
  gold_unit: FormControl<string>;
  price: FormControl<string>;
  quantity: FormControl<string>;
  total_native_cost: FormControl<string>;
  source_asset_id: FormControl<number | null>;
  source_amount: FormControl<string>;
  date: FormControl<string>;
  include_in_net_worth: FormControl<boolean>;
  note: FormControl<string>;
};

const MARKET_CONFIG_MAP: Record<string, MarketFormConfig> = {
  STOCK: { title: '新增股票 / 基金', nameExample: '台積電' },
  CRYPTO: { title: '新增加密貨幣', nameExample: 'Bitcoin' },
  GOLD: { title: '新增黃金 / 貴金屬', nameExample: '玉山黃金存摺' },
};

@Component({
  selector: 'app-market-asset-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, ReactiveFormsModule, InfoTooltipComponent],
  templateUrl: './market-asset-form.html',
  styleUrls: ['./simple-asset-form.scss'],
})
export class MarketAssetFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly modalService = inject(ModalService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly assetStore = inject(AssetStore);
  private readonly marketService = inject(MarketService);
  private readonly hostEl = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  private isConfirmingClose = false;

  readonly rateStore = inject(RateStore);
  readonly settingsStore = inject(SettingsStore);

  readonly data = input<SimpleAssetFormData>({ assetType: 'STOCK' });
  readonly assetType: Signal<string> = computed(() => this.data().assetType);
  readonly fundingSources = this.assetStore.cashAssets;

  readonly config = computed(() => MARKET_CONFIG_MAP[this.assetType()] || MARKET_CONFIG_MAP['STOCK']);

  readonly submitted = signal(false);
  readonly isSubmitting = signal(false);
  readonly submitError = signal<string | null>(null);
  readonly blurredFields = signal<ReadonlySet<string>>(new Set());

  readonly form: FormGroup<MarketAssetFormControls>;
  readonly formValues: Signal<MarketAssetFormRawValue>;
  readonly referencePrice = signal<number | null>(null);

  readonly currentCurrency = computed(() => this.formValues().currency || 'USD');
  readonly selectedSourceId = computed(() => this.formValues().source_asset_id);
  readonly sourceAmountValue = computed(
    () => parseNormalizedNumber(this.formValues().source_amount).value,
  );
  readonly totalNativeCostValue = computed(
    () => parseNormalizedNumber(this.formValues().total_native_cost).value ?? 0,
  );

  readonly isCurrencyLocked = computed(() =>
    isMarketCurrencyLocked(this.assetType(), this.formValues().region),
  );

  readonly selectedSourceCurrency = computed(() => {
    const id = this.selectedSourceId();
    if (!id) return null;
    return this.fundingSources().find((a) => a.id === Number(id))?.currency ?? null;
  });

  readonly impliedExchangeRate = computed(() =>
    computeImpliedExchangeRate(
      this.sourceAmountValue(),
      this.totalNativeCostValue(),
      this.selectedSourceCurrency(),
      this.currentCurrency(),
    ),
  );

  readonly fieldErrors = computed<Record<string, string | null>>(() => {
    const val = this.formValues();
    return {
      name: val.name.trim() ? null : '請輸入資產名稱',
      currency: val.currency.trim() ? null : '請選擇計價幣別',
      price: validateNumericField(val.price, { min: 0, label: '買入單價' }),
      quantity: validateNumericField(val.quantity, {
        required: true,
        min: 0,
        minExclusive: true,
        label: '交易數量',
      }),
      total_native_cost: validateNumericField(val.total_native_cost, {
        required: true,
        min: 0,
        label: '資產總額',
      }),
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

    this.form = this.fb.group({
      name: this.fb.nonNullable.control(''),
      symbol: this.fb.nonNullable.control(''),
      region: this.fb.nonNullable.control('TW'),
      currency: this.fb.nonNullable.control('TWD'),
      gold_unit: this.fb.nonNullable.control('gram'),
      price: this.fb.nonNullable.control(''),
      quantity: this.fb.nonNullable.control(''),
      total_native_cost: this.fb.nonNullable.control(''),
      source_asset_id: this.fb.control<number | null>(null),
      source_amount: this.fb.nonNullable.control(''),
      date: this.fb.nonNullable.control(today),
      include_in_net_worth: this.fb.nonNullable.control(true),
      note: this.fb.nonNullable.control(''),
    });

    this.formValues = toSignal(
      this.form.valueChanges.pipe(
        startWith(this.form.getRawValue()),
        map(() => this.form.getRawValue()),
      ),
      { initialValue: this.form.getRawValue() },
    );

    this.setupFormSubscriptions();

    effect(() => {
      const curr = this.currentCurrency();
      const base = this.settingsStore.baseCurrency();
      if (curr && curr !== base) {
        this.rateStore.loadRate({ fromCurr: curr, toCurr: base });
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

  onNumericBlur(fieldName: keyof MarketAssetFormControls): void {
    const control = this.form.controls[fieldName];
    const raw = String(control.value ?? '');
    if (!raw.trim()) {
      return;
    }

    const parsed = parseNormalizedNumber(raw);
    if (parsed.valid && parsed.value !== null) {
      const normalizedStr = String(parsed.value);
      if (normalizedStr !== raw) {
        this.form.patchValue({ [fieldName]: normalizedStr } as Partial<MarketAssetFormRawValue>);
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

  private setupFormSubscriptions(): void {
    this.form.controls.region.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((region) => {
        const nextCurrency = getCurrencyForStockRegion(region);
        if (nextCurrency) {
          this.form.patchValue({ currency: nextCurrency });
        }
      });

    this.form.controls.gold_unit.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((unit) => {
        if (unit === 'gram') this.form.patchValue({ currency: 'TWD' });
        else if (unit === 'oz') this.form.patchValue({ currency: 'USD' });
      });

    this.form.controls.price.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((priceRaw) => {
        const price = parseNormalizedNumber(priceRaw).value;
        const qty = parseNormalizedNumber(this.form.controls.quantity.value).value;
        if (price !== null && qty !== null) {
          this.form.patchValue(
            { total_native_cost: String(parseFloat((price * qty).toFixed(2))) },
            { emitEvent: false },
          );
          this.updateSourceAmountEstimate();
        }
      });

    this.form.controls.quantity.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((qtyRaw) => {
        const qty = parseNormalizedNumber(qtyRaw).value;
        const price = parseNormalizedNumber(this.form.controls.price.value).value;
        if (price !== null && qty !== null) {
          this.form.patchValue(
            { total_native_cost: String(parseFloat((price * qty).toFixed(2))) },
            { emitEvent: false },
          );
          this.updateSourceAmountEstimate();
        } else if (qty !== null && price === null) {
          const total = parseNormalizedNumber(this.form.controls.total_native_cost.value).value;
          if (total !== null && qty > 0) {
            this.form.patchValue({ price: String(total / qty) }, { emitEvent: false });
            this.updateSourceAmountEstimate();
          }
        }
      });

    this.form.controls.total_native_cost.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((totalRaw) => {
        const total = parseNormalizedNumber(totalRaw).value;
        const qty = parseNormalizedNumber(this.form.controls.quantity.value).value;
        if (total !== null && qty !== null && qty > 0) {
          this.form.patchValue({ price: String(total / qty) }, { emitEvent: false });
          this.updateSourceAmountEstimate();
        }
      });

    combineLatest([
      this.form.controls.symbol.valueChanges.pipe(startWith(this.form.controls.symbol.value)),
      this.form.controls.region.valueChanges.pipe(startWith(this.form.controls.region.value)),
    ])
      .pipe(
        debounceTime(500),
        distinctUntilChanged((prev, curr) => prev[0] === curr[0] && prev[1] === curr[1]),
        switchMap(([symbol, region]) => {
          if (this.assetType() === 'STOCK' && symbol && ['TW', 'US', 'JP'].includes(region)) {
            return this.marketService.fetchBatchPrices([{ ticker: symbol, region }]);
          }
          return of(null);
        }),
        takeUntilDestroyed(),
      )
      .subscribe((res) => {
        const sym = this.form.controls.symbol.value;
        this.referencePrice.set(res && res[sym] ? res[sym].price : null);
      });
  }

  private updateSourceAmountEstimate(): void {
    const sourceId = this.form.controls.source_asset_id.value;
    const nativeCost = parseNormalizedNumber(this.form.controls.total_native_cost.value).value ?? 0;

    if (!sourceId || nativeCost <= 0) {
      if (!sourceId && this.form.controls.source_amount.value !== '') {
        this.form.patchValue({ source_amount: '' });
      }
      return;
    }

    const sourceAsset = this.fundingSources().find((a) => a.id === Number(sourceId));
    if (!sourceAsset) return;

    const nextSourceAmt = estimateSourceAmount(
      nativeCost,
      this.form.controls.currency.value,
      sourceAsset.currency,
      this.settingsStore.baseCurrency(),
      this.rateStore.rateMap(),
    );

    if (nextSourceAmt !== null && this.form.controls.source_amount.value !== String(nextSourceAmt)) {
      this.form.patchValue({ source_amount: String(nextSourceAmt) });
    }
  }

  onSourceAssetChange(): void {
    this.updateSourceAmountEstimate();
  }

  onPriceFocus(): void {
    const currentVal = this.form.controls.price.value;
    const ref = this.referencePrice();
    if (!currentVal.trim() && ref !== null) {
      this.form.patchValue({ price: String(ref) });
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

  async submit(): Promise<void> {
    if (this.isSubmitting()) {
      return;
    }

    this.submitted.set(true);
    this.submitError.set(null);

    if (this.hasValidationErrors()) {
      this.cdr.detectChanges();
      const firstInvalid = this.hostEl.nativeElement.querySelector(
        '[aria-invalid="true"]',
      ) as HTMLElement | null;
      firstInvalid?.focus();
      return;
    }

    const raw = this.form.getRawValue();
    const payload = buildMarketAssetPayload(
      this.assetType() as AssetType,
      {
        name: raw.name.trim(),
        symbol: raw.symbol.trim().toUpperCase(),
        region: raw.region,
        currency: raw.currency,
        gold_unit: raw.gold_unit,
        price: parseNormalizedNumber(raw.price).value,
        quantity: parseNormalizedNumber(raw.quantity).value,
        total_native_cost: parseNormalizedNumber(raw.total_native_cost).value,
        source_asset_id: raw.source_asset_id,
        source_amount: parseNormalizedNumber(raw.source_amount).value,
        date: raw.date,
        include_in_net_worth: raw.include_in_net_worth,
        note: raw.note.trim(),
      },
      this.fundingSources(),
    );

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
