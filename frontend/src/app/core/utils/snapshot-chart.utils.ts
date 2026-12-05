import { getAssetRgb } from '../config/asset.config';
import { AssetSnapshot } from '../models/snapshot.model';

export type TimeRange = '1W' | '1M' | '3M' | '6M' | '1Y' | 'ALL';

export type ChartSeriesType =
  | 'NET_WORTH'
  | 'STOCK'
  | 'CASH'
  | 'CRYPTO'
  | 'GOLD'
  | 'LIABILITY'
  | 'CREDIT_CARD';

export interface TrendSeriesItem {
  name: string;
  type: 'line';
  smooth: boolean;
  showSymbol: boolean;
  data: number[];
  itemStyle: {
    color: string;
  };
  lineStyle: {
    width: number;
  };
  areaStyle?: {
    color: {
      type: 'linear';
      x: number;
      y: number;
      x2: number;
      y2: number;
      colorStops: { offset: number; color: string }[];
    };
  };
}

const SERIES_LABEL_MAP: Record<ChartSeriesType, string> = {
  NET_WORTH: '總資產',
  STOCK: '股票',
  CASH: '現金',
  CRYPTO: '加密貨幣',
  GOLD: '黃金',
  LIABILITY: '負債',
  CREDIT_CARD: '信用卡',
};

export function getSeriesLabel(type: ChartSeriesType): string {
  return SERIES_LABEL_MAP[type] || type;
}

export function getCutoffDate(range: TimeRange, referenceDate: Date = new Date()): Date {
  const date = new Date(referenceDate);

  switch (range) {
    case '1W':
      date.setDate(date.getDate() - 7);
      break;
    case '1M':
      date.setMonth(date.getMonth() - 1);
      break;
    case '3M':
      date.setMonth(date.getMonth() - 3);
      break;
    case '6M':
      date.setMonth(date.getMonth() - 6);
      break;
    case '1Y':
      date.setFullYear(date.getFullYear() - 1);
      break;
    case 'ALL':
      return new Date('2026-01-01');
  }

  return date;
}

export function filterSnapshotsByRange(
  snapshots: readonly AssetSnapshot[],
  range: TimeRange,
  referenceDate: Date = new Date(),
): AssetSnapshot[] {
  if (range === 'ALL') {
    return [...snapshots];
  }

  const cutoffStr = getCutoffDate(range, referenceDate).toISOString().split('T')[0];
  return snapshots.filter((d) => d.snapshot_date >= cutoffStr);
}

export function selectSmartTimeRange(snapshotCount: number): TimeRange {
  if (snapshotCount > 0) {
    if (snapshotCount <= 10) return '1W';
    if (snapshotCount <= 50) return '1M';
    if (snapshotCount <= 150) return '3M';
  }
  return '1Y';
}

export function buildTrendSeriesData(
  snapshots: readonly AssetSnapshot[],
  visibleSeries: readonly ChartSeriesType[],
): TrendSeriesItem[] {
  return visibleSeries.map((type) => {
    const isNetWorth = type === 'NET_WORTH';
    const colorRgb = isNetWorth ? '15, 40, 78' : getAssetRgb(type);

    return {
      name: getSeriesLabel(type),
      type: 'line',
      smooth: true,
      showSymbol: false,
      data: snapshots.map((d) => (isNetWorth ? d.total_net_worth : d.breakdown[type] || 0)),
      itemStyle: {
        color: `rgb(${colorRgb})`,
      },
      lineStyle: {
        width: isNetWorth ? 3 : 2,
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
                { offset: 0, color: `rgba(${colorRgb}, 0.2)` },
                { offset: 1, color: `rgba(${colorRgb}, 0.01)` },
              ],
            },
          }
        : undefined,
    };
  });
}
