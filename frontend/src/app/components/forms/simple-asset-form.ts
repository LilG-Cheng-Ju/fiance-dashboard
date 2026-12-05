import { Component, Signal, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { map, startWith } from 'rxjs/operators';
import { getAssetRgb } from '../../core/config/asset.config';
import { getLocalISODate } from '../../core/helpers/date.helper';
import { AssetType } from '../../core/models/asset.model';
import { ModalService } from '../../core/services/modal.service';
import { AssetStore } from '../../core/store/asset.store';
import { RateStore } from '../../core/store/exchange-rate.store';
import { SettingsStore } from '../../core/store/settings.store';
import { computeImpliedExchangeRate, estimateSourceAmount } from '../../core/utils/currency-fx.utils';
import { InfoTooltipComponent } from '../widgets/info-tooltip';
import {
  SimpleAssetFormValue,
  buildSimpleAssetPayload,
  getSimpleAssetFormConfig,
} from './asset-form.utils';

export interface SimpleAssetFormData {
  assetType: string;
}

type SimpleAssetFormControls = {
  name: FormControl<string>;
  currency: FormControl<string>;
  amount: FormControl<number | null>;
  exchange_rate: FormControl<number | null>;
  date: FormControl<string>;
  include_in_net_worth: FormControl<boolean>;
  note: FormControl<string>;
  source_asset_id: FormControl<number | null>;
  source_amount: FormControl<number | null>;
};

@Component({
  selector: 'app-simple-asset-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, InfoTooltipComponent],
  templateUrl: './simple-asset-form.html',
  styleUrls: ['./simple-asset-form.scss'],
})
export class SimpleAssetFormComponent {
  private fb = inject(FormBuilder);
  private modalService = inject(ModalService);
  private assetStore = inject(AssetStore);

  readonly rateStore = inject(RateStore);
  readonly settingsStore = inject(SettingsStore);

  data = input<SimpleAssetFormData>({ assetType: 'CASH' });
  assetType: Signal<string> = computed(() => this.data().assetType);
  pendingDirection = signal<'RECEIVABLE' | 'PAYABLE'>('RECEIVABLE');
  fundingSources = this.assetStore.cashAssets;
  themeColor = computed(() => getAssetRgb(this.assetType()));

  config = computed(() => getSimpleAssetFormConfig(this.assetType(), this.pendingDirection()));

  form: FormGroup<SimpleAssetFormControls>;
  formValues: Signal<SimpleAssetFormValue>;

  currentCurrency = computed(() => this.formValues().currency || this.settingsStore.baseCurrency());
  amountValue = computed(() => this.formValues().amount ?? 0);
  rateValue = computed(() => this.formValues().exchange_rate);
  selectedSourceId = computed(() => this.formValues().source_asset_id);
  sourceAmountValue = computed(() => this.formValues().source_amount);

  showExchangeRate = computed(
    () => this.currentCurrency() !== this.settingsStore.baseCurrency() && !this.selectedSourceId(),
  );

  selectedSourceCurrency = computed(() => {
    const id = this.selectedSourceId();
    if (!id) return null;
    return this.fundingSources().find((a) => a.id === Number(id))?.currency ?? null;
  });

  referenceRate = computed(() => {
    const currency = this.currentCurrency();
    const base = this.settingsStore.baseCurrency();
    if (currency === base) return null;
    return this.rateStore.rateMap()[`${currency}-${base}`] ?? null;
  });

  estimatedCost = computed(() => {
    const amt = this.amountValue();
    const rate = this.rateValue() ?? 1;
    return Math.round(amt * rate);
  });

  impliedExchangeRate = computed(() =>
    computeImpliedExchangeRate(
      this.sourceAmountValue(),
      this.amountValue(),
      this.selectedSourceCurrency(),
      this.currentCurrency(),
    ),
  );

  constructor() {
    const today = getLocalISODate();
    const baseCurr = this.settingsStore.baseCurrency();

    this.form = this.fb.group({
      name: this.fb.nonNullable.control('', Validators.required),
      currency: this.fb.nonNullable.control(baseCurr, Validators.required),
      amount: this.fb.control<number | null>(null, [Validators.required, Validators.min(0)]),
      exchange_rate: this.fb.control<number | null>(1.0, [Validators.min(0.000001)]),
      date: this.fb.nonNullable.control(today),
      include_in_net_worth: this.fb.nonNullable.control(true),
      note: this.fb.nonNullable.control(''),
      source_asset_id: this.fb.control<number | null>(null),
      source_amount: this.fb.control<number | null>(null),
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
          this.form.patchValue({ exchange_rate: null });
          this.rateStore.loadRate({ fromCurr: curr, toCurr: base });
        } else if (curr === base) {
          this.form.patchValue({ exchange_rate: 1.0 });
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
        if (untracked(() => this.form.controls.source_amount.value) !== null) {
          this.form.patchValue({ source_amount: null });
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
        untracked(() => this.form.controls.source_amount.value) !== nextSourceAmt
      ) {
        this.form.patchValue({ source_amount: nextSourceAmt });
      }
    });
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

  submit(): void {
    if (this.form.invalid) return;

    const payload = buildSimpleAssetPayload(
      this.assetType() as AssetType,
      this.form.getRawValue(),
      this.config().isLiability,
      this.settingsStore.baseCurrency(),
      this.referenceRate(),
      this.rateStore.rateMap(),
      this.fundingSources(),
    );

    void this.assetStore.addAsset(payload);
    this.close();
  }
}