import { TestBed } from '@angular/core/testing';
import { provideEchartsCore } from 'ngx-echarts';
import { vi } from 'vitest';
import { SettingsStore } from '../../core/store/settings.store';
import { formatCurrencyAmount } from '../../core/utils/format.utils';
import { MAX_VISIBLE_TREND_SERIES, TrendSeriesItem } from '../../core/utils/snapshot-chart.utils';
import { TrendChartComponent } from './trend-chart';

function makeEchartsStub() {
  const instance = {
    setOption: vi.fn(),
    resize: vi.fn(),
    dispose: vi.fn(),
    showLoading: vi.fn(),
    hideLoading: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  };
  return {
    init: vi.fn(() => instance),
  };
}

function makeSeries(
  seriesType: TrendSeriesItem['seriesType'],
  name: string,
  data: number[],
  yAxisIndex: 0 | 1 = 0,
): TrendSeriesItem {
  return {
    seriesType,
    name,
    type: 'line',
    smooth: true,
    showSymbol: false,
    symbol: 'circle',
    yAxisIndex,
    data,
    itemStyle: { color: '#0F284E' },
    lineStyle: { width: 2, type: 'solid' },
  };
}

describe('TrendChartComponent', () => {
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver;
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [TrendChartComponent],
      providers: [provideEchartsCore({ echarts: () => Promise.resolve(makeEchartsStub()) })],
    });
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('shows loading skeleton, empty placeholder, and <4 snapshot summary fallback before full chart', () => {
    const fixture = TestBed.createComponent(TrendChartComponent);
    fixture.componentRef.setInput('dates', []);
    fixture.componentRef.setInput('series', []);
    fixture.componentRef.setInput('isLoading', true);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.chart-skeleton[aria-busy="true"]')).toBeTruthy();

    fixture.componentRef.setInput('isLoading', false);
    fixture.detectChanges();
    expect(host.querySelector('.empty-chart')?.textContent).toContain('尚無足夠的快照資料');

    fixture.componentRef.setInput('dates', ['2026-12-01', '2026-12-02']);
    fixture.componentRef.setInput('series', [makeSeries('NET_WORTH', '總資產', [10000, 12000])]);
    fixture.detectChanges();
    expect(host.querySelector('.summary-fallback')?.textContent).toContain('目前累積 2 筆快照');
    expect(host.querySelector('.summary-value')?.textContent).toContain('12,000');
  });

  it('caps series at 6, enables secondary debt axis, and masks values in privacyMode', () => {
    const fixture = TestBed.createComponent(TrendChartComponent);
    const dates = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
    const sevenSeries: TrendSeriesItem[] = [
      makeSeries('NET_WORTH', '總資產', [100, 110, 120, 130], 0),
      makeSeries('STOCK', '股票', [60, 70, 80, 90], 0),
      makeSeries('CASH', '現金', [40, 40, 40, 40], 0),
      makeSeries('CRYPTO', '加密貨幣', [10, 12, 14, 16], 0),
      makeSeries('GOLD', '黃金', [5, 5, 5, 5], 0),
      makeSeries('LIABILITY', '負債', [-20, -18, -16, -15], 1),
      makeSeries('CREDIT_CARD', '信用卡', [-5, -4, -3, -2], 1),
    ];

    fixture.componentRef.setInput('dates', dates);
    fixture.componentRef.setInput('series', sevenSeries);
    fixture.componentRef.setInput('privacyMode', true);
    fixture.detectChanges();

    expect(fixture.componentInstance.cappedSeries().length).toBe(MAX_VISIBLE_TREND_SERIES);

    const option = fixture.componentInstance.chartOption();
    const yAxes = option.yAxis as Array<{
      show?: boolean;
      axisLabel?: { formatter?: (val: number) => string };
    }>;
    expect(yAxes[1].show).toBe(true);
    expect(yAxes[0].axisLabel?.formatter?.(120000)).toBe('****');

    const tooltip = option.tooltip as { valueFormatter?: (val: unknown) => string };
    expect(tooltip.valueFormatter?.(120000)).toBe('已隱藏');
    expect(fixture.componentInstance.tableRows()[0].values.every((v) => v === '已隱藏')).toBe(true);

    const host = fixture.nativeElement as HTMLElement;
    const toggleBtn = host.querySelector<HTMLButtonElement>('.table-toggle-btn')!;
    toggleBtn.click();
    fixture.detectChanges();
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
  });

  it('defaults to canonical TWD currency even when SettingsStore.baseCurrency is non-TWD', () => {
    const settingsStore = TestBed.inject(SettingsStore);
    settingsStore.updateSettings({ baseCurrency: 'USD' });

    const fixture = TestBed.createComponent(TrendChartComponent);
    const dates = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
    fixture.componentRef.setInput('dates', dates);
    fixture.componentRef.setInput('series', [
      makeSeries('NET_WORTH', '總資產', [100000, 110000, 120000, 130000], 0),
    ]);
    fixture.detectChanges();

    expect(fixture.componentInstance.effectiveBaseCurrency()).toBe('TWD');
    const expectedTwd = formatCurrencyAmount(130000, 'TWD');
    const tooltip = fixture.componentInstance.chartOption().tooltip as {
      valueFormatter?: (val: unknown) => string;
    };
    expect(tooltip.valueFormatter?.(130000)).toBe(expectedTwd);
    expect(fixture.componentInstance.tableRows()[3].values[0]).toBe(expectedTwd);
  });
});
