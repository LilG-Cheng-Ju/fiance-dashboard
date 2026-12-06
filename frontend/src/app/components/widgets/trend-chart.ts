import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { EChartsOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';
import { SettingsStore } from '../../core/store/settings.store';
import {
  readChartTokens,
  resolveChartSeriesColor,
  withColorAlpha,
} from '../../core/utils/chart-tokens.utils';
import { formatCurrencyAmount } from '../../core/utils/format.utils';
import {
  MAX_VISIBLE_TREND_SERIES,
  TrendSeriesItem,
  isDebtSeries,
} from '../../core/utils/snapshot-chart.utils';

function formatCompactCurrency(value: number, currency: string): string {
  if (!Number.isFinite(value)) {
    return '--';
  }
  const normalizedCurrency = (currency || 'TWD').trim().toUpperCase();
  try {
    return new Intl.NumberFormat('zh-TW', {
      style: 'currency',
      currency: normalizedCurrency,
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(value);
  } catch {
    return new Intl.NumberFormat('zh-TW', {
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(value);
  }
}

@Component({
  selector: 'app-trend-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, NgxEchartsDirective],
  templateUrl: './trend-chart.html',
  styleUrls: ['./trend-chart.scss'],
})
export class TrendChartComponent {
  private readonly settingsStore = inject(SettingsStore);

  dates = input.required<string[]>();
  series = input.required<TrendSeriesItem[]>();
  isLoading = input<boolean>(false);
  baseCurrency = input<string | undefined>(undefined);
  privacyMode = input<boolean | undefined>(undefined);

  readonly showTable = signal(false);

  readonly effectiveBaseCurrency = computed(
    () => this.baseCurrency() ?? this.settingsStore.baseCurrency(),
  );
  readonly effectivePrivacyMode = computed(
    () => this.privacyMode() ?? this.settingsStore.privacyMode(),
  );

  private readonly chartTokens = computed(() => {
    this.settingsStore.resolvedTheme();
    this.settingsStore.marketConvention();
    return readChartTokens();
  });

  readonly cappedSeries = computed(() => this.series().slice(0, MAX_VISIBLE_TREND_SERIES));

  private readonly themedSeries = computed<TrendSeriesItem[]>(() => {
    const tokens = this.chartTokens();
    return this.cappedSeries().map((item) => {
      const seriesType = item.seriesType ?? 'NET_WORTH';
      const resolvedColor = resolveChartSeriesColor(seriesType, tokens);
      const isNetWorth = seriesType === 'NET_WORTH';
      const yAxisIndex: 0 | 1 =
        item.yAxisIndex ?? (isDebtSeries(seriesType) ? 1 : 0);

      return {
        ...item,
        yAxisIndex,
        itemStyle: {
          color: resolvedColor,
        },
        areaStyle: isNetWorth
          ? {
              color: {
                type: 'linear',
                x: 0,
                y: 0,
                x2: 0,
                y2: 1,
                colorStops: [
                  { offset: 0, color: withColorAlpha(resolvedColor, 0.16) },
                  { offset: 1, color: withColorAlpha(resolvedColor, 0.01) },
                ],
              },
            }
          : undefined,
      };
    });
  });

  readonly latestPointSummary = computed(() => {
    const dates = this.dates();
    const series = this.themedSeries();
    if (dates.length === 0 || series.length === 0) {
      return null;
    }

    const latestIndex = dates.length - 1;
    const primarySeries = series[0];
    const latestValue = primarySeries.data[latestIndex] ?? 0;
    const masked = this.effectivePrivacyMode();
    const currency = this.effectiveBaseCurrency();

    return {
      date: dates[latestIndex],
      label: primarySeries.name,
      formattedValue: masked ? '****' : formatCurrencyAmount(latestValue, currency),
    };
  });

  readonly tableRows = computed(() => {
    const dates = this.dates();
    const series = this.themedSeries();
    const masked = this.effectivePrivacyMode();
    const currency = this.effectiveBaseCurrency();

    return dates.map((date, idx) => ({
      date,
      values: series.map((s) =>
        masked ? '已隱藏' : formatCurrencyAmount(s.data[idx] ?? 0, currency),
      ),
    }));
  });

  readonly chartOption = computed<EChartsOption>(() => {
    const dates = this.dates();
    const series = this.themedSeries();
    const tokens = this.chartTokens();
    const currency = this.effectiveBaseCurrency();
    const masked = this.effectivePrivacyMode();
    const hasDebtAxis = series.some((item) => item.yAxisIndex === 1);

    return {
      grid: {
        top: 20,
        right: 16,
        bottom: 12,
        left: 8,
        containLabel: true,
      },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: tokens.surface,
        borderColor: tokens.border,
        borderWidth: 1,
        textStyle: {
          color: tokens.textPrimary,
          fontSize: 12,
          fontFamily: "'Inter', sans-serif",
        },
        extraCssText: 'font-variant-numeric: tabular-nums;',
        axisPointer: {
          type: 'line',
          lineStyle: {
            color: tokens.border,
          },
        },
        valueFormatter: (value) => {
          if (masked) {
            return '已隱藏';
          }
          if (typeof value === 'number') {
            return formatCurrencyAmount(value, currency);
          }
          return String(value ?? '');
        },
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: dates,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: tokens.text,
          fontSize: 11,
          fontFamily: "'Inter', sans-serif",
        },
      },
      yAxis: [
        {
          type: 'value',
          position: 'left',
          splitLine: { lineStyle: { type: 'dashed', color: tokens.border } },
          axisLabel: {
            color: tokens.text,
            fontSize: 11,
            fontFamily: "'Inter', sans-serif",
            formatter: (value: number) =>
              masked ? '****' : formatCompactCurrency(value, currency),
          },
        },
        {
          type: 'value',
          position: 'right',
          show: hasDebtAxis,
          splitLine: { show: false },
          axisLabel: {
            color: tokens.liability,
            fontSize: 11,
            fontFamily: "'Inter', sans-serif",
            formatter: (value: number) =>
              masked ? '****' : formatCompactCurrency(value, currency),
          },
        },
      ],
      series,
      dataZoom: [
        {
          type: 'inside',
          start: 0,
          end: 100,
          zoomLock: false,
        },
      ],
      animation: false,
    };
  });

  toggleTable(): void {
    this.showTable.update((v) => !v);
  }
}
