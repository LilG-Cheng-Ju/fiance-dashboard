import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SettingsStore } from '../../core/store/settings.store';
import { readChartTokens, resolveChartSeriesColor } from '../../core/utils/chart-tokens.utils';
import {
  ChartSeriesType,
  MAX_VISIBLE_TREND_SERIES,
  TimeRange,
  TrendLineStyleType,
  TrendSeriesItem,
  getSeriesLabel,
  getSeriesLineStyle,
} from '../../core/utils/snapshot-chart.utils';
import { TrendChartComponent } from '../widgets/trend-chart';

interface ChipButton<T> {
  id: T;
  label: string;
}

interface SeriesChipButton extends ChipButton<ChartSeriesType> {
  lineType: TrendLineStyleType;
}

@Component({
  selector: 'app-trend-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, TrendChartComponent],
  templateUrl: './trend-card.html',
  styleUrls: ['./trend-card.scss'],
})
export class TrendCardComponent {
  readonly settingsStore = inject(SettingsStore);

  dates = input.required<string[]>();
  series = input.required<TrendSeriesItem[]>();
  isLoading = input<boolean>(false);
  timeRange = input.required<TimeRange>();
  visibleSeries = input.required<ChartSeriesType[]>();
  collapsed = input<boolean>(false);

  timeRangeChange = output<TimeRange>();
  seriesToggle = output<ChartSeriesType>();
  collapseToggle = output<void>();

  readonly maxVisibleSeries = MAX_VISIBLE_TREND_SERIES;
  readonly snapshotCurrency = 'TWD';

  readonly isNonTwdBaseCurrency = computed(
    () => this.settingsStore.baseCurrency().trim().toUpperCase() !== this.snapshotCurrency,
  );

  readonly timeButtons: ChipButton<TimeRange>[] = [
    { id: '1W', label: '1週' },
    { id: '1M', label: '1個月' },
    { id: '3M', label: '3個月' },
    { id: '6M', label: '6個月' },
    { id: '1Y', label: '1年' },
    { id: 'ALL', label: '全部' },
  ];

  readonly seriesButtons: SeriesChipButton[] = (
    [
      'NET_WORTH',
      'STOCK',
      'CASH',
      'CRYPTO',
      'GOLD',
      'LIABILITY',
      'CREDIT_CARD',
    ] as ChartSeriesType[]
  ).map((id) => ({
    id,
    label: getSeriesLabel(id),
    lineType: getSeriesLineStyle(id),
  }));

  private readonly chartTokens = computed(() => {
    this.settingsStore.resolvedTheme();
    this.settingsStore.marketConvention();
    return readChartTokens();
  });

  readonly isAtSeriesCap = computed(
    () => this.visibleSeries().length >= this.maxVisibleSeries,
  );

  isSeriesSelected(id: ChartSeriesType): boolean {
    return this.visibleSeries().includes(id);
  }

  getChipColor(type: ChartSeriesType): string {
    return resolveChartSeriesColor(type, this.chartTokens());
  }

  onToggleSeries(id: ChartSeriesType): void {
    if (!this.isSeriesSelected(id) && this.isAtSeriesCap()) {
      return;
    }
    this.seriesToggle.emit(id);
  }
}
