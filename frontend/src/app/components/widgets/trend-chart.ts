import { Component, computed, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { EChartsOption } from 'echarts';
import { NgxEchartsModule } from 'ngx-echarts';
import { TrendSeriesItem } from '../../core/utils/snapshot-chart.utils';

@Component({
  selector: 'app-trend-chart',
  standalone: true,
  imports: [CommonModule, NgxEchartsModule],
  templateUrl: './trend-chart.html',
  styleUrls: ['./trend-chart.scss'],
})
export class TrendChartComponent {
  dates = input.required<string[]>();
  series = input.required<TrendSeriesItem[]>();
  isLoading = input<boolean>(false);

  readonly chartOption = computed<EChartsOption>(() => {
    const dates = this.dates();
    const series = this.series();

    return {
      grid: { top: 30, right: 28, bottom: 20, left: 0, containLabel: true },
      tooltip: {
        trigger: 'axis',
        backgroundColor: 'rgba(15, 40, 78, 0.9)',
        borderColor: '#0f284e',
        textStyle: { color: '#fff' },
        axisPointer: {
          type: 'cross',
          label: { backgroundColor: '#6a7985' },
        },
        valueFormatter: (value) => {
          if (typeof value === 'number') {
            return new Intl.NumberFormat('en-US', {
              minimumFractionDigits: 0,
              maximumFractionDigits: 0,
            }).format(value);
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
        axisLabel: { color: '#94a3b8', fontSize: 10 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { type: 'dashed', color: '#e2e8f0' } },
        axisLabel: {
          color: '#94a3b8',
          fontSize: 10,
          formatter: (value: number) => {
            if (Math.abs(value) >= 1000000) return (value / 1000000).toFixed(1) + 'M';
            if (Math.abs(value) >= 1000) return (value / 1000).toFixed(0) + 'K';
            return value.toString();
          },
        },
      },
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
}
