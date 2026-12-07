import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, input, output, signal, untracked } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { AssetType, AssetView } from '../../core/models/asset.model';
import {
  formatCurrencyAmount,
  formatSignedNumber,
  getPolaritySymbol,
} from '../../core/utils/format.utils';

export type HeroAllocationKey = 'stock' | 'cash' | 'other' | 'liability';

export interface WealthAllocationSlice {
  key: HeroAllocationKey;
  label: string;
  percent: number;
  formattedPercent: string;
}

const ALLOCATION_LABELS: Record<HeroAllocationKey, string> = {
  stock: '股票',
  cash: '現金',
  other: '其他',
  liability: '負債',
};

/** Compute proportional category shares from assets included in net worth. */
export function computeWealthAllocationSlices(
  assets: readonly AssetView[],
): WealthAllocationSlice[] {
  const totals: Record<HeroAllocationKey, number> = {
    stock: 0,
    cash: 0,
    other: 0,
    liability: 0,
  };

  for (const asset of assets) {
    if (!asset.include_in_net_worth || asset.baseMarketValue === null) continue;
    const val = Number(asset.baseMarketValue);

    switch (asset.asset_type) {
      case AssetType.STOCK:
        if (val > 0) totals.stock += val;
        break;
      case AssetType.CASH:
        if (val > 0) totals.cash += val;
        break;
      case AssetType.CRYPTO:
      case AssetType.GOLD:
        if (val > 0) totals.other += val;
        break;
      case AssetType.LIABILITY:
      case AssetType.CREDIT_CARD:
        if (val !== 0) totals.liability += Math.abs(val);
        break;
      case AssetType.PENDING:
        if (val > 0) {
          totals.other += val;
        } else if (val < 0) {
          totals.liability += Math.abs(val);
        }
        break;
    }
  }

  const orderedKeys: readonly HeroAllocationKey[] = ['stock', 'cash', 'other', 'liability'];
  const active = orderedKeys
    .map((key) => ({ key, value: totals[key] }))
    .filter((entry) => entry.value > 0);

  const totalExposure = active.reduce((sum, entry) => sum + entry.value, 0);
  if (totalExposure <= 0) {
    return [];
  }

  // Use largest-remainder rounding so displayed integer percentages sum cleanly to 100%.
  const drafts = active.map((entry, index) => {
    const exact = (entry.value / totalExposure) * 100;
    const floored = Math.floor(exact);
    return {
      key: entry.key,
      exact,
      rounded: floored,
      fraction: exact - floored,
      index,
    };
  });

  let remaining = 100 - drafts.reduce((sum, item) => sum + item.rounded, 0);
  const byFraction = [...drafts].sort((a, b) => b.fraction - a.fraction);
  for (const item of byFraction) {
    if (remaining <= 0) break;
    item.rounded += 1;
    remaining -= 1;
  }

  return drafts.map((item) => ({
    key: item.key,
    label: ALLOCATION_LABELS[item.key],
    percent: item.exact,
    formattedPercent: item.rounded === 0 ? '<1%' : `${item.rounded}%`,
  }));
}

@Component({
  selector: 'app-total-wealth-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, DatePipe],
  templateUrl: './total-wealth-card.html',
  styleUrls: ['./total-wealth-card.scss'],
})
export class TotalWealthCard implements OnDestroy {
  assets = input.required<AssetView[]>();
  baseCurrency = input<string>('TWD');
  privacyMode = input<boolean>(false);
  isRefreshing = input<boolean>(false);
  loading = input<boolean>(false);
  lastUpdated = input<Date | null>(null);
  isStale = input<boolean>(false);

  refreshRequested = output<void>();

  totalAmountDisplay = signal(0);
  private rafId: number | null = null;

  constructor() {
    effect(() => {
      const target = this.netWorth();
      const start = untracked(() => this.totalAmountDisplay());

      if (Math.abs(target - start) > 1) {
        this.animateValue(start, target, 450);
      } else {
        this.cancelAnimation();
        this.totalAmountDisplay.set(target);
      }
    });
  }

  ngOnDestroy(): void {
    this.cancelAnimation();
  }

  readonly netWorth = computed(() => {
    return this.assets()
      .filter((a) => a.include_in_net_worth && a.baseMarketValue !== null)
      .reduce((sum, a) => sum + (a.baseMarketValue ?? 0), 0);
  });

  readonly formattedNetWorth = computed(() =>
    formatCurrencyAmount(this.totalAmountDisplay(), this.baseCurrency()),
  );

  readonly allocationSlices = computed<WealthAllocationSlice[]>(() =>
    computeWealthAllocationSlices(this.assets()),
  );

  private isMarketAsset(asset: AssetView): boolean {
    return [AssetType.STOCK, AssetType.CRYPTO, AssetType.GOLD].includes(asset.asset_type);
  }

  private readonly marketStats = computed(() => {
    return this.assets().reduce(
      (acc, a) => {
        if (a.include_in_net_worth && this.isMarketAsset(a) && a.baseMarketValue !== null) {
          const cost =
            a.baseBookValue !== undefined && a.baseBookValue !== null
              ? a.baseBookValue
              : a.exchangeRate !== null &&
                  Number.isFinite(a.exchangeRate) &&
                  a.exchangeRate > 0
                ? a.book_value * a.exchangeRate
                : a.unrealizedPnl !== null
                  ? a.baseMarketValue - a.unrealizedPnl
                  : 0;

          acc.marketValue += a.baseMarketValue;
          acc.cost += cost;
        }
        return acc;
      },
      { marketValue: 0, cost: 0 },
    );
  });

  readonly totalPnl = computed(() => {
    const stats = this.marketStats();
    return stats.marketValue - stats.cost;
  });

  readonly totalRoi = computed(() => {
    const stats = this.marketStats();
    if (stats.cost === 0) return 0;
    return ((stats.marketValue - stats.cost) / Math.abs(stats.cost)) * 100;
  });

  readonly netPending = computed(() => {
    return this.assets()
      .filter((a) => a.asset_type === AssetType.PENDING && a.baseMarketValue !== null)
      .reduce((sum, a) => sum + (a.baseMarketValue ?? 0), 0);
  });

  readonly totalDebt = computed(() => {
    return this.assets()
      .filter(
        (a) =>
          a.include_in_net_worth &&
          a.baseMarketValue !== null &&
          (a.asset_type === AssetType.LIABILITY || a.asset_type === AssetType.CREDIT_CARD),
      )
      .reduce((sum, a) => sum + (a.baseMarketValue ?? 0), 0);
  });

  readonly formattedPnl = computed(() => {
    const pnl = this.totalPnl();
    return {
      symbol: getPolaritySymbol(pnl),
      amount: formatCurrencyAmount(pnl, this.baseCurrency(), { showSign: true }),
      roi: `${formatSignedNumber(this.totalRoi(), 2)}%`,
    };
  });

  readonly formattedPending = computed(() => {
    const pending = this.netPending();
    return {
      symbol: getPolaritySymbol(pending),
      amount: formatCurrencyAmount(pending, this.baseCurrency(), { showSign: true }),
    };
  });

  readonly formattedDebt = computed(() =>
    formatCurrencyAmount(this.totalDebt(), this.baseCurrency(), { showSign: true }),
  );

  private animateValue(start: number, end: number, duration: number): void {
    this.cancelAnimation();

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || typeof requestAnimationFrame !== 'function') {
      this.totalAmountDisplay.set(end);
      return;
    }

    const startTime = performance.now();

    const frame = (currentTime: number) => {
      const elapsed = currentTime - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const easeProgress = 1 - Math.pow(1 - progress, 4);

      this.totalAmountDisplay.set(start + (end - start) * easeProgress);

      if (progress < 1) {
        this.rafId = requestAnimationFrame(frame);
      } else {
        this.rafId = null;
        this.totalAmountDisplay.set(end);
      }
    };

    this.rafId = requestAnimationFrame(frame);
  }

  private cancelAnimation(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  onRefresh(): void {
    this.refreshRequested.emit();
  }
}
