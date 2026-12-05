import { AssetSnapshot } from '../models/snapshot.model';
import {
  buildTrendSeriesData,
  filterSnapshotsByRange,
  getSeriesLabel,
  selectSmartTimeRange,
} from './snapshot-chart.utils';

function makeSnapshot(date: string, netWorth: number, stock = 0, cash = 0): AssetSnapshot {
  return {
    snapshot_date: date,
    total_net_worth: netWorth,
    breakdown: {
      STOCK: stock,
      CASH: cash,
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

  it('builds typed ECharts line series with area gradient only for NET_WORTH', () => {
    const snapshots = [
      makeSnapshot('2026-03-01', 1000, 600, 400),
      makeSnapshot('2026-03-02', 1200, 750, 450),
    ];

    const series = buildTrendSeriesData(snapshots, ['NET_WORTH', 'STOCK', 'GOLD']);

    expect(series).toHaveLength(3);
    expect(series[0].name).toBe('總資產');
    expect(series[0].data).toEqual([1000, 1200]);
    expect(series[0].lineStyle.width).toBe(3);
    expect(series[0].areaStyle).toBeDefined();

    expect(series[1].name).toBe('股票');
    expect(series[1].data).toEqual([600, 750]);
    expect(series[1].lineStyle.width).toBe(2);
    expect(series[1].areaStyle).toBeUndefined();

    // Missing breakdown keys default cleanly to 0.
    expect(series[2].data).toEqual([0, 0]);
  });

  it('resolves Traditional Chinese labels for chart series types', () => {
    expect(getSeriesLabel('NET_WORTH')).toBe('總資產');
    expect(getSeriesLabel('CREDIT_CARD')).toBe('信用卡');
  });
});
