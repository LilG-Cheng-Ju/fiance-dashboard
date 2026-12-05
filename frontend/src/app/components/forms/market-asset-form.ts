import { Component, Signal, computed, effect, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { combineLatest, of } from 'rxjs';
import { debounceTime, distinctUntilChanged, map, startWith, switchMap } from 'rxjs/operators';
import { getAssetRgb } from '../../core/config/asset.config';
import { getLocalISODate } from '../../core/helpers/date.helper';
import { AssetType } from '../../core/models/asset.model';
import { MarketService } from '../../core/services/market.service';
import { ModalService } from '../../core/services/modal.service';
import { AssetStore } from '../../core/store/asset.store';
import { RateStore } from '../../core/store/exchange-rate.store';
import { SettingsStore } from '../../core/store/settings.store';
import { computeImpliedExchangeRate, estimateSourceAmount } from '../../core/utils/currency-fx.utils';
import { InfoTooltipComponent } from '../widgets/info-tooltip';
import {
  MarketAssetFormValue,
  buildMarketAssetPayload,
  getCurrencyForStockRegion,
  isMarketCurrencyLocked,
} from './asset-form.utils';
import { SimpleAssetFormData } from './simple-asset-form';

interface MarketFormConfig {
  title: string;
  nameExample: string;
}

type MarketAssetFormControls = {
  name: FormControl<string>;
  symbol: FormControl<string>;
  region: FormControl<string>;
  currency: FormControl<string>;
  gold_unit: FormControl<string>;
  price: FormControl<number | null>;
  quantity: FormControl<number | null>;
  total_native_cost: FormControl<number | null>;
  source_asset_id: FormControl<number | null>;
  source_amount: FormControl<number | null>;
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
  imports: [CommonModule, ReactiveFormsModule, InfoTooltipComponent],
  templateUrl: './market-asset-form.html',
  styleUrls: ['./simple-asset-form.scss'],
})
export class MarketAssetFormComponent {
  private fb = inject(FormBuilder);
  private modalService = inject(ModalService);
  private assetStore = inject(AssetStore);
  private marketService = inject(MarketService);

  readonly rateStore = inject(RateStore);
  readonly settingsStore = inject(SettingsStore);

  data = input<SimpleAssetFormData>({ assetType: 'STOCK' });
  assetType: Signal<string> = computed(() => this.data().assetType);
  fundingSources = this.assetStore.cashAssets;
  themeColor = computed(() => getAssetRgb(this.assetType()));

  config = computed(() => MARKET_CONFIG_MAP[this.assetType()] || MARKET_CONFIG_MAP['STOCK']);

  form: FormGroup<MarketAssetFormControls>;
  formValues: Signal<MarketAssetFormValue>;
  referencePrice = signal<number | null>(null);

  currentCurrency = computed(() => this.formValues().currency || 'USD');
  selectedSourceId = computed(() => this.formValues().source_asset_id);
  sourceAmountValue = computed(() => this.formValues().source_amount);
  totalNativeCostValue = computed(() => this.formValues().total_native_cost ?? 0);

  isCurrencyLocked = computed(() =>
    isMarketCurrencyLocked(this.assetType(), this.formValues().region),
  );

  selectedSourceCurrency = computed(() => {
    const id = this.selectedSourceId();
    if (!id) return null;
    return this.fundingSources().find((a) => a.id === Number(id))?.currency ?? null;
  });

  impliedExchangeRate = computed(() =>
    computeImpliedExchangeRate(
      this.sourceAmountValue(),
      this.totalNativeCostValue(),
      this.selectedSourceCurrency(),
      this.currentCurrency(),
    ),
  );

  constructor() {
    const today = getLocalISODate();

    this.form = this.fb.group({
      name: this.fb.nonNullable.control('', Validators.required),
      symbol: this.fb.nonNullable.control(''),
      region: this.fb.nonNullable.control('TW'),
      currency: this.fb.nonNullable.control('TWD', Validators.required),
      gold_unit: this.fb.nonNullable.control('gram'),
      price: this.fb.control<number | null>(null, [Validators.min(0)]),
      quantity: this.fb.control<number | null>(null, [
        Validators.required,
        Validators.min(0.000001),
      ]),
      total_native_cost: this.fb.control<number | null>(null, [
        Validators.required,
        Validators.min(0),
      ]),
      source_asset_id: this.fb.control<number | null>(null),
      source_amount: this.fb.control<number | null>(null),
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
      .subscribe((price) => {
        const qty = this.form.controls.quantity.value;
        if (price !== null && qty !== null) {
          this.form.patchValue({ total_native_cost: price * qty }, { emitEvent: false });
          this.updateSourceAmountEstimate();
        }
      });

    this.form.controls.quantity.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((qty) => {
        const price = this.form.controls.price.value;
        if (price !== null && qty !== null) {
          this.form.patchValue({ total_native_cost: price * qty }, { emitEvent: false });
          this.updateSourceAmountEstimate();
        } else if (qty !== null && price === null) {
          const total = this.form.controls.total_native_cost.value;
          if (total !== null && qty > 0) {
            this.form.patchValue({ price: total / qty }, { emitEvent: false });
            this.updateSourceAmountEstimate();
          }
        }
      });

    this.form.controls.total_native_cost.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((total) => {
        const qty = this.form.controls.quantity.value;
        if (total !== null && qty !== null && qty > 0) {
          this.form.patchValue({ price: total / qty }, { emitEvent: false });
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
    const nativeCost = this.form.controls.total_native_cost.value ?? 0;

    if (!sourceId || nativeCost <= 0) {
      if (!sourceId && this.form.controls.source_amount.value !== null) {
        this.form.patchValue({ source_amount: null });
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

    if (nextSourceAmt !== null && this.form.controls.source_amount.value !== nextSourceAmt) {
      this.form.patchValue({ source_amount: nextSourceAmt });
    }
  }

  onSourceAssetChange(): void {
    this.updateSourceAmountEstimate();
  }

  onPriceFocus(): void {
    const currentVal = this.form.controls.price.value;
    const ref = this.referencePrice();
    if (currentVal === null && ref !== null) {
      this.form.patchValue({ price: ref });
    }
  }

  close(): void {
    this.modalService.close();
  }

  submit(): void {
    if (this.form.invalid) return;

    const payload = buildMarketAssetPayload(
      this.assetType() as AssetType,
      this.form.getRawValue(),
      this.fundingSources(),
    );

    void this.assetStore.addAsset(payload);
    this.close();
  }
}