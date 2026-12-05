import { Component, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { getAssetRgb } from '../../core/config/asset.config';
import { ChartSeriesType, TimeRange, TrendSeriesItem } from '../../core/utils/snapshot-chart.utils';
import { TrendChartComponent } from '../widgets/trend-chart';

interface ChipButton<T> {
  id: T;
  label: string;
}

@Component({
  selector: 'app-trend-card',
  standalone: true,
  imports: [CommonModule, TrendChartComponent],
  templateUrl: './trend-card.html',
  styleUrls: ['./trend-card.scss'],
})
export class TrendCardComponent {
  dates = input.required<string[]>();
  series = input.required<TrendSeriesItem[]>();
  isLoading = input<boolean>(false);
  timeRange = input.required<TimeRange>();
  visibleSeries = input.required<ChartSeriesType[]>();
  collapsed = input<boolean>(false);

  timeRangeChange = output<TimeRange>();
  seriesToggle = output<ChartSeriesType>();
  collapseToggle = output<void>();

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
