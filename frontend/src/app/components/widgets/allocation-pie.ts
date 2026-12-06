import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { EChartsOption, PieSeriesOption } from 'echarts';
import { TopLevelFormatterParams } from 'echarts/types/dist/shared';
import { NgxEchartsDirective } from 'ngx-echarts';
import { SettingsStore } from '../../core/store/settings.store';
import {
  ChartTokens,
  getStockPaletteSteps,
  readChartTokens,
} from '../../core/utils/chart-tokens.utils';
import { formatCurrencyAmount } from '../../core/utils/format.utils';

export interface PieChartData {
  name: string;
  value: number;
  color?: string;
}

export interface PieTableRow {
  name: string;
  value: number;
  formattedValue: string;
  percentText: string;
  color: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

@Component({
  selector: 'app-allocation-pie',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, NgxEchartsDirective],
  templateUrl: './allocation-pie.html',
  styleUrls: ['./allocation-pie.scss'],
})
export class AllocationPieComponent {
  private readonly settingsStore = inject(SettingsStore);

  data = input.required<PieChartData[]>();
  seriesName = input<string>('數據分佈');
  baseCurrency = input<string>('TWD');
  privacyMode = input<boolean | undefined>(undefined);

  readonly showTable = signal(false);

  private readonly effectivePrivacyMode = computed(
    () => this.privacyMode() ?? this.settingsStore.privacyMode(),
  );

  private readonly chartTokens = computed(() => {
    this.settingsStore.resolvedTheme();
    this.settingsStore.marketConvention();
    return readChartTokens();
  });

  readonly tableRows = computed<PieTableRow[]>(() => {
    const items = this.data();
    const tokens = this.chartTokens();
    const steps = getStockPaletteSteps(tokens);
    const total = items.reduce((sum, item) => sum + Math.max(0, Number(item.value || 0)), 0);
    const masked = this.effectivePrivacyMode();
    const currency = this.baseCurrency();

    return items.map((item, idx) => {
      const value = Math.max(0, Number(item.value || 0));
      const percent = total > 0 ? (value / total) * 100 : 0;
      return {
        name: item.name,
        value,
        formattedValue: masked ? '已隱藏' : formatCurrencyAmount(value, currency),
        percentText: `${percent.toFixed(1)}%`,
        color: item.color ?? steps[idx % steps.length],
      };
    });
  });

  readonly chartOptions = computed<EChartsOption>(() => {
    const items = this.data();
    const tokens = this.chartTokens();
    const steps = getStockPaletteSteps(tokens);
    const currency = this.baseCurrency();
    const masked = this.effectivePrivacyMode();

    if (!items || items.length === 0) {
      return {};
    }

    const chartSeries: PieSeriesOption = {
      name: this.seriesName(),
      type: 'pie',
      radius: ['42%', '70%'],
      center: ['50%', '40%'],
      avoidLabelOverlap: true,
      itemStyle: {
        borderRadius: 6,
        borderColor: tokens.surface,
        borderWidth: 2,
      },
      labelLine: { show: false },
      label: { show: false },
      emphasis: {
        scale: true,
        scaleSize: 4,
        label: { show: false },
      },
      data: items.map((item, idx) => {
        const sliceColor = item.color ?? steps[idx % steps.length];
        return {
          name: item.name,
          value: item.value,
          itemStyle: {
            color: sliceColor,
          },
        };
      }),
    };

    return {
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: tokens.surface,
        borderColor: tokens.border,
        borderWidth: 1,
        padding: [8, 12],
        textStyle: {
          color: tokens.textPrimary,
          fontSize: 12,
          fontFamily: "'Inter', sans-serif",
        },
        extraCssText: 'font-variant-numeric: tabular-nums;',
        formatter: (params: TopLevelFormatterParams) =>
          this.formatTooltip(params, tokens, currency, masked),
      },
      legend: {
        type: 'scroll',
        bottom: 0,
        left: 'center',
        icon: 'circle',
        itemWidth: 10,
        itemHeight: 10,
        itemGap: 10,
        textStyle: {
          fontSize: 12,
          fontWeight: 500,
          color: tokens.text,
        },
      },
      series: [chartSeries],
    };
  });

  toggleTable(): void {
    this.showTable.update((v) => !v);
  }

  private formatTooltip(
    params: TopLevelFormatterParams,
    tokens: ChartTokens,
    currency: string,
    masked: boolean,
  ): string {
    const item = Array.isArray(params) ? params[0] : params;
    if (!item) return '';

    const numericValue = Number(item.value ?? 0);
    const valueText = masked ? '金額已隱藏' : formatCurrencyAmount(numericValue, currency);
    const safeName = escapeHtml(item.name ?? '');
    const marker = typeof item.marker === 'string' ? item.marker : '';
    const percent = Number(item.percent ?? 0).toFixed(1);

    return `
      <div style="font-weight: 600; margin-bottom: 4px; color: ${tokens.textPrimary};">${safeName}</div>
      <div style="font-size: 12px; color: ${tokens.text}; display: flex; align-items: center; justify-content: space-between; gap: 12px;">
        <span>${marker} ${escapeHtml(valueText)}</span>
        <span style="font-weight: 600; color: ${tokens.accentInk};">${percent}%</span>
      </div>
    `;
  }
}
