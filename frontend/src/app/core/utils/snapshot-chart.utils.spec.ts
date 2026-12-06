import { AssetSnapshot } from '../models/snapshot.model';
import { readChartTokens } from './chart-tokens.utils';
import {
  buildTrendSeriesData,
  ChartSeriesType,
  filterSnapshotsByRange,
  getSeriesLabel,
  MAX_VISIBLE_TREND_SERIES,
  selectSmartTimeRange,
} from './snapshot-chart.utils';

function makeSnapshot(
  date: string,
  netWorth: number,
  stock = 0,
  cash = 0,
  liability = 0,
): AssetSnapshot {
  return {
    snapshot_date: date,
    total_net_worth: netWorth,
    breakdown: {
      STOCK: stock,
      CASH: cash,
      LIABILITY: liability,
    },
  };
}

describe('snapshot-chart.utils', () => {
  it('filters snapshots relative to referenceDate and keeps all for ALL', () => {
    const snapshots = [
      makeSnapshot('2026-01-01', 100),
      makeSnapshot('2026-03-01', 200),
      makeSnapshot('2026-03-12', 300),
      makeSnapshot('2026-03-15', 350),
    ];
    const refDate = new Date('2026-03-16T12:00:00Z');

    const weekly = filterSnapshotsByRange(snapshots, '1W', refDate);
    expect(weekly.map((s) => s.snapshot_date)).toEqual(['2026-03-12', '2026-03-15']);

    const monthly = filterSnapshotsByRange(snapshots, '1M', refDate);
    expect(monthly.map((s) => s.snapshot_date)).toEqual(['2026-03-01', '2026-03-12', '2026-03-15']);

    expect(filterSnapshotsByRange(snapshots, 'ALL', refDate)).toHaveLength(4);
  });

  it('selects smart default range based on snapshot count thresholds', () => {
    expect(selectSmartTimeRange(0)).toBe('1Y');
    expect(selectSmartTimeRange(10)).toBe('1W');
    expect(selectSmartTimeRange(11)).toBe('1M');
    expect(selectSmartTimeRange(50)).toBe('1M');
    expect(selectSmartTimeRange(150)).toBe('3M');
    expect(selectSmartTimeRange(151)).toBe('1Y');
  });

  it('builds typed ECharts line series with distinct stroke patterns, dual Y-axis for debt, and NET_WORTH area', () => {
    const snapshots = [
      makeSnapshot('2026-03-01', 1000, 600, 400, 200),
      makeSnapshot('2026-03-02', 1200, 750, 450, 180),
    ];
    const tokens = readChartTokens(document.createElement('div'));

    const series = buildTrendSeriesData(
      snapshots,
      ['NET_WORTH', 'STOCK', 'CASH', 'LIABILITY', 'GOLD'],
      tokens,
    );

    expect(series).toHaveLength(5);
    expect(series[0].name).toBe('總資產');
    expect(series[0].data).toEqual([1000, 1200]);
    expect(series[0].lineStyle).toEqual({ width: 2.5, type: 'solid' });
    expect(series[0].yAxisIndex).toBe(0);
    expect(series[0].areaStyle).toBeDefined();

    expect(series[1].name).toBe('股票');
    expect(series[1].lineStyle).toEqual({ width: 2, type: 'dashed' });
    expect(series[1].itemStyle.color).not.toBe(series[0].itemStyle.color);
    expect(series[1].yAxisIndex).toBe(0);
    expect(series[1].areaStyle).toBeUndefined();

    expect(series[2].name).toBe('現金');
    expect(series[2].lineStyle).toEqual({ width: 2, type: 'dotted' });

    expect(series[3].name).toBe('負債');
    expect(series[3].yAxisIndex).toBe(1);
    expect(series[3].lineStyle).toEqual({ width: 2, type: 'dashed' });

    // Missing breakdown keys default cleanly to 0.
    expect(series[4].data).toEqual([0, 0]);
  });

  it('caps visible trend series at MAX_VISIBLE_TREND_SERIES (6)', () => {
    const snapshots = [makeSnapshot('2026-03-01', 1000, 500, 500, 100)];
    const allSeven: ChartSeriesType[] = [
      'NET_WORTH',
      'STOCK',
      'CASH',
      'CRYPTO',
      'GOLD',
      'LIABILITY',
      'CREDIT_CARD',
    ];

    const series = buildTrendSeriesData(snapshots, allSeven);
    expect(series).toHaveLength(MAX_VISIBLE_TREND_SERIES);
    expect(series.map((s) => s.seriesType)).not.toContain('CREDIT_CARD');
  });

  it('resolves Traditional Chinese labels for chart series types', () => {
    expect(getSeriesLabel('NET_WORTH')).toBe('總資產');
    expect(getSeriesLabel('CREDIT_CARD')).toBe('信用卡');
  });
});
