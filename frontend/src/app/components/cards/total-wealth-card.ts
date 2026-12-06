import { Component, OnDestroy, computed, effect, input, output, signal, untracked } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { AssetType, AssetView } from '../../core/models/asset.model';
import {
  formatCurrencyAmount,
  formatSignedNumber,
  getPolaritySymbol,
} from '../../core/utils/format.utils';

@Component({
  selector: 'app-total-wealth-card',
  standalone: true,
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
      .filter((a) => a.include_in_net_worth)
      .reduce((sum, a) => sum + (a.baseMarketValue || 0), 0);
  });

  readonly formattedNetWorth = computed(() =>
    formatCurrencyAmount(this.totalAmountDisplay(), this.baseCurrency()),
  );

  private isMarketAsset(asset: AssetView): boolean {
    return [AssetType.STOCK, AssetType.CRYPTO, AssetType.GOLD].includes(asset.asset_type);
  }

  private readonly marketStats = computed(() => {
    return this.assets().reduce(
      (acc, a) => {
        if (a.include_in_net_worth && this.isMarketAsset(a)) {
          const mv = Number(a.baseMarketValue || 0);
          const roi = Number(a.returnRate || 0);
          const divisor = 1 + roi / 100;
          const cost = divisor !== 0 ? mv / divisor : 0;

          acc.marketValue += mv;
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
      .filter((a) => a.asset_type === AssetType.PENDING)
      .reduce((sum, a) => sum + (a.baseMarketValue || 0), 0);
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
