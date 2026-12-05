import { Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { CommonModule, DatePipe, DecimalPipe } from '@angular/common';
import { AssetType, AssetView } from '../../core/models/asset.model';

@Component({
  selector: 'app-total-wealth-card',
  standalone: true,
  imports: [CommonModule, DecimalPipe, DatePipe],
  templateUrl: './total-wealth-card.html',
  styleUrls: ['./total-wealth-card.scss'],
})
export class TotalWealthCard {
  assets = input.required<AssetView[]>();
  baseCurrency = input<string>('TWD');
  privacyMode = input<boolean>(false);
  isRefreshing = input<boolean>(false);
  lastUpdated = input<Date>(new Date());

  refreshRequested = output<void>();

  totalAmountDisplay = signal(0);

  constructor() {
    effect(() => {
      const target = this.netWorth();
      const start = untracked(() => this.totalAmountDisplay());

      if (Math.abs(target - start) > 1) {
        this.animateValue(start, target, 800);
      } else {
        this.totalAmountDisplay.set(target);
      }
    });
  }

  netWorth = computed(() => {
    return this.assets()
      .filter((a) => a.include_in_net_worth)
      .reduce((sum, a) => sum + (a.baseMarketValue || 0), 0);
  });

  private isMarketAsset(asset: AssetView): boolean {
    return [AssetType.STOCK, AssetType.CRYPTO, AssetType.GOLD].includes(asset.asset_type);
  }

  private marketStats = computed(() => {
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

  totalPnl = computed(() => {
    const stats = this.marketStats();
    return stats.marketValue - stats.cost;
  });

  totalRoi = computed(() => {
    const stats = this.marketStats();
    if (stats.cost === 0) return 0;
    return ((stats.marketValue - stats.cost) / Math.abs(stats.cost)) * 100;
  });

  netPending = computed(() => {
    return this.assets()
      .filter((a) => a.asset_type === AssetType.PENDING)
      .reduce((sum, a) => sum + (a.baseMarketValue || 0), 0);
  });

  private animateValue(start: number, end: number, duration: number): void {
    const startTime = performance.now();

    const frame = (currentTime: number) => {
      const elapsed = currentTime - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const easeProgress = 1 - Math.pow(1 - progress, 4);

      const current = start + (end - start) * easeProgress;
      this.totalAmountDisplay.set(current);

      if (progress < 1) {
        requestAnimationFrame(frame);
      } else {
        this.totalAmountDisplay.set(end);
      }
    };

    requestAnimationFrame(frame);
  }

  onRefresh(): void {
    this.refreshRequested.emit();
  }
}