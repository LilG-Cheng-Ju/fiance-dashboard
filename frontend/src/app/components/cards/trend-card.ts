import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SnapshotStore, TimeRange, ChartSeriesType } from '../../core/store/snapshot.store';
import { SettingsStore } from '../../core/store/settings.store';
import { TrendChartComponent } from '../widgets/trend-chart';
import { getAssetRgb } from '../../core/config/asset.config';

interface ChipButton<T> {
  id: T;
  label: string;
}

@Component({
  selector: 'app-trend-card',
  standalone: true,
  imports: [CommonModule, TrendChartComponent],
  templateUrl: './trend-card.html',
  styleUrls: ['./trend-card.scss']
})
export class TrendCardComponent {
  readonly store = inject(SnapshotStore);
  readonly settingsStore = inject(SettingsStore);

  readonly timeButtons: ChipButton<TimeRange>[] = [
    { id: '1W', label: '1週' },
    { id: '1M', label: '1個月' },
    { id: '3M', label: '3個月' },
    { id: '6M', label: '6個月' },
    { id: '1Y', label: '1年' },
    { id: 'ALL', label: '全部' },
  ];

  readonly seriesButtons: ChipButton<ChartSeriesType>[] = [
    { id: 'NET_WORTH', label: '總資產' },
    { id: 'STOCK', label: '股票' },
    { id: 'CASH', label: '現金' },
    { id: 'CRYPTO', label: '加密貨幣' },
    { id: 'GOLD', label: '黃金' },
    { id: 'LIABILITY', label: '負債' },
    { id: 'CREDIT_CARD', label: '信用卡' },
  ];

  getChipColor(type: ChartSeriesType): string {
    if (type === 'NET_WORTH') return '15, 40, 78';
    return getAssetRgb(type) || '100, 116, 139';
  }
}
