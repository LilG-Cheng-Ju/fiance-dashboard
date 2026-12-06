import { DecimalPipe } from '@angular/common';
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
import { FormField, form } from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';
import { getLocalISODate } from '../../core/helpers/date.helper';
import { AssetType } from '../../core/models/asset.model';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { MarketService } from '../../core/services/market.service';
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

export interface MarketAssetFormModel {
  name: string;
  symbol: string;
  region: string;
  currency: string;
  gold_unit: string;
  price: string;
  quantity: string;
  total_native_cost: string;
  source_asset_id: string;
  source_amount: string;
  date: string;
  include_in_net_worth: boolean;
  note: string;
}

type NumericMarketField = 'price' | 'quantity' | 'total_native_cost' | 'source_amount';

const MARKET_CONFIG_MAP: Record<string, MarketFormConfig> = {
  STOCK: { title: '新增股票 / 基金', nameExample: '台積電' },
  CRYPTO: { title: '新增加密貨幣', nameExample: 'Bitcoin' },
  GOLD: { title: '新增黃金 / 貴金屬', nameExample: '玉山黃金存摺' },
};

@Component({
  selector: 'app-market-asset-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, FormField, InfoTooltipComponent],
  templateUrl: './market-asset-form.html',
  styleUrls: ['./simple-asset-form.scss'],
})
export class MarketAssetFormComponent {
  private readonly modalService = inject(ModalService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly assetStore = inject(AssetStore);
  private readonly marketService = inject(MarketService);
  private readonly hostEl = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private isConfirmingClose = false;

  readonly rateStore = inject(RateStore);
  readonly settingsStore = inject(SettingsStore);

  readonly data = input<SimpleAssetFormData>({ assetType: 'STOCK' });
  readonly assetType: Signal<string> = computed(() => this.data().assetType);
  readonly fundingSources = this.assetStore.cashAssets;

  readonly config = computed(() => MARKET_CONFIG_MAP[this.assetType()] || MARKET_CONFIG_MAP['STOCK']);

  readonly model = signal<MarketAssetFormModel>({
    name: '',
    symbol: '',
    region: 'TW',
    currency: 'TWD',
    gold_unit: 'gram',
    price: '',
    quantity: '',
    total_native_cost: '',
    source_asset_id: '',
    source_amount: '',
    date: getLocalISODate(),
    include_in_net_worth: true,
    note: '',
  });
  readonly assetForm = form(this.model);

  readonly submitted = signal(false);
  readonly isSubmitting = signal(false);
  readonly submitError = signal<string | null>(null);
  readonly blurredFields = signal<ReadonlySet<string>>(new Set());
  readonly referencePrice = signal<number | null>(null);

  readonly currentCurrency = computed(() => this.model().currency || 'USD');
  readonly selectedSourceId = computed<number | null>(() => {
    const raw = this.model().source_asset_id;
    return raw ? Number(raw) : null;
  });
  readonly sourceAmountValue = computed(
    () => parseNormalizedNumber(this.model().source_amount).value,
  );
  readonly totalNativeCostValue = computed(
    () => parseNormalizedNumber(this.model().total_native_cost).value ?? 0,
  );

  readonly isCurrencyLocked = computed(() =>
    isMarketCurrencyLocked(this.assetType(), this.model().region),
  );

  readonly selectedSourceCurrency = computed(() => {
    const id = this.selectedSourceId();
    if (!id) return null;
    return this.fundingSources().find((a) => a.id === id)?.currency ?? null;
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
    const val = this.model();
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
        const sourceAsset = this.fundingSources().find((a) => a.id === sourceId);
        if (sourceAsset && sourceAsset.currency !== base) {
          this.rateStore.loadRate({ fromCurr: sourceAsset.currency, toCurr: base });
        }
      }
    });

    effect((onCleanup) => {
      const type = this.assetType();
      const sym = this.model().symbol.trim();
      const region = this.model().region;

      if (type !== 'STOCK' || !sym || !['TW', 'US', 'JP'].includes(region)) {
        this.referencePrice.set(null);
        return;
      }

      let cancelled = false;
      const timer = setTimeout(() => {
        void firstValueFrom(this.marketService.fetchBatchPrices([{ ticker: sym, region }]))
          .then((res) => {
            if (!cancelled) {
              this.referencePrice.set(res[sym]?.price ?? null);
            }
          })
          .catch(() => {
            if (!cancelled) {
              this.referencePrice.set(null);
            }
          });
      }, 500);

      onCleanup(() => {
        cancelled = true;
        clearTimeout(timer);
      });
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

  onNumericBlur(fieldName: NumericMarketField): void {
    const raw = String(this.model()[fieldName] ?? '');
    if (!raw.trim()) {
      return;
    }

    const parsed = parseNormalizedNumber(raw);
    if (parsed.valid && parsed.value !== null) {
      const normalizedStr = String(parsed.value);
      if (normalizedStr !== raw) {
        this.model.update((m) => ({ ...m, [fieldName]: normalizedStr }));
      }
    }

    this.markBlurred(fieldName);
  }

  onInputEnter(event: Event): void {
    if (isImeComposing(event as KeyboardEvent)) {
      event.preventDefault();
    }
  }

  onRegionChange(event: Event): void {
    const region = (event.target as HTMLSelectElement).value;
    const nextCurrency = getCurrencyForStockRegion(region);
    if (nextCurrency) {
      this.model.update((m) => ({ ...m, region, currency: nextCurrency }));
      this.updateSourceAmountEstimate();
    }
  }

  onGoldUnitChange(event: Event): void {
    const unit = (event.target as HTMLSelectElement).value;
    const nextCurrency = unit === 'gram' ? 'TWD' : unit === 'oz' ? 'USD' : null;
    if (nextCurrency) {
      this.model.update((m) => ({ ...m, gold_unit: unit, currency: nextCurrency }));
      this.updateSourceAmountEstimate();
    }
  }

  onPriceInput(event: Event): void {
    const priceRaw = (event.target as HTMLInputElement).value;
    const price = parseNormalizedNumber(priceRaw).value;
    const qty = parseNormalizedNumber(this.model().quantity).value;
    if (price !== null && qty !== null) {
      const total = String(parseFloat((price * qty).toFixed(2)));
      this.model.update((m) => ({ ...m, price: priceRaw, total_native_cost: total }));
      this.updateSourceAmountEstimate();
    }
  }

  onQuantityInput(event: Event): void {
    const qtyRaw = (event.target as HTMLInputElement).value;
    const qty = parseNormalizedNumber(qtyRaw).value;
    const current = this.model();
    const price = parseNormalizedNumber(current.price).value;

    if (price !== null && qty !== null) {
      const total = String(parseFloat((price * qty).toFixed(2)));
      this.model.update((m) => ({ ...m, quantity: qtyRaw, total_native_cost: total }));
      this.updateSourceAmountEstimate();
    } else if (qty !== null && qty > 0 && price === null) {
      const total = parseNormalizedNumber(current.total_native_cost).value;
      if (total !== null) {
        this.model.update((m) => ({ ...m, quantity: qtyRaw, price: String(total / qty) }));
        this.updateSourceAmountEstimate();
      }
    }
  }

  onTotalCostInput(event: Event): void {
    const totalRaw = (event.target as HTMLInputElement).value;
    const total = parseNormalizedNumber(totalRaw).value;
    const qty = parseNormalizedNumber(this.model().quantity).value;
    if (total !== null && qty !== null && qty > 0) {
      this.model.update((m) => ({ ...m, total_native_cost: totalRaw, price: String(total / qty) }));
      this.updateSourceAmountEstimate();
    }
  }

  onSourceAssetChange(event: Event): void {
    const sourceAssetId = (event.target as HTMLSelectElement).value;
    this.model.update((m) => ({ ...m, source_asset_id: sourceAssetId }));
    this.updateSourceAmountEstimate();
  }

  onPriceFocus(): void {
    const currentVal = this.model().price;
    const ref = this.referencePrice();
    if (!currentVal.trim() && ref !== null) {
      this.model.update((m) => ({ ...m, price: String(ref) }));
      const qty = parseNormalizedNumber(this.model().quantity).value;
      if (qty !== null) {
        const total = String(parseFloat((ref * qty).toFixed(2)));
        this.model.update((m) => ({ ...m, total_native_cost: total }));
        this.updateSourceAmountEstimate();
      }
    }
  }

  close(): void {
    void this.modalService.requestClose();
  }

  async submit(event?: Event): Promise<void> {
    event?.preventDefault();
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

    const raw = this.model();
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
        source_asset_id: raw.source_asset_id ? Number(raw.source_asset_id) : null,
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

  private markBlurred(fieldName: string): void {
    this.blurredFields.update((set) => {
      if (set.has(fieldName)) return set;
      const next = new Set(set);
      next.add(fieldName);
      return next;
    });
  }

  private updateSourceAmountEstimate(): void {
    const current = untracked(() => this.model());
    const sourceId = current.source_asset_id ? Number(current.source_asset_id) : null;
    const nativeCost = parseNormalizedNumber(current.total_native_cost).value ?? 0;

    if (!sourceId || nativeCost <= 0) {
      if (!sourceId && current.source_amount !== '') {
        this.model.update((m) => ({ ...m, source_amount: '' }));
      }
      return;
    }

    const sourceAsset = this.fundingSources().find((a) => a.id === sourceId);
    if (!sourceAsset) return;

    const nextSourceAmt = estimateSourceAmount(
      nativeCost,
      current.currency,
      sourceAsset.currency,
      this.settingsStore.baseCurrency(),
      this.rateStore.rateMap(),
    );

    if (nextSourceAmt !== null && current.source_amount !== String(nextSourceAmt)) {
      this.model.update((m) => ({ ...m, source_amount: String(nextSourceAmt) }));
    }
  }

  private async confirmDiscardIfDirty(): Promise<boolean> {
    if (!this.assetForm().dirty() || this.isSubmitting()) {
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
}
