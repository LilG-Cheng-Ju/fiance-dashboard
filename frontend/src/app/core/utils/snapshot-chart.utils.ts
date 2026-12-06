import { getAssetRgb } from '../config/asset.config';
import { AssetSnapshot } from '../models/snapshot.model';
import { ChartTokens, resolveChartSeriesColor, withColorAlpha } from './chart-tokens.utils';
import { getAssetTypeLabel } from './format.utils';

export type TimeRange = '1W' | '1M' | '3M' | '6M' | '1Y' | 'ALL';

export type ChartSeriesType =
  | 'NET_WORTH'
  | 'STOCK'
  | 'CASH'
  | 'CRYPTO'
  | 'GOLD'
  | 'LIABILITY'
  | 'CREDIT_CARD';

export type TrendLineStyleType = 'solid' | 'dashed' | 'dotted';

export const MAX_VISIBLE_TREND_SERIES = 6;

export interface TrendSeriesItem {
  seriesType: ChartSeriesType;
  name: string;
  type: 'line';
  smooth: boolean;
  showSymbol: boolean;
  symbol: string;
  yAxisIndex: 0 | 1;
  data: number[];
  itemStyle: {
    color: string;
  };
  lineStyle: {
    width: number;
    type: TrendLineStyleType;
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

const SERIES_LINE_STYLE_MAP: Record<ChartSeriesType, TrendLineStyleType> = {
  NET_WORTH: 'solid',
  STOCK: 'dashed',
  CASH: 'dotted',
  CRYPTO: 'dotted',
  GOLD: 'dashed',
  LIABILITY: 'dashed',
  CREDIT_CARD: 'dotted',
};

const SERIES_SYMBOL_MAP: Record<ChartSeriesType, string> = {
  NET_WORTH: 'circle',
  STOCK: 'rect',
  CASH: 'triangle',
  CRYPTO: 'diamond',
  GOLD: 'roundRect',
  LIABILITY: 'pin',
  CREDIT_CARD: 'arrow',
};

const DEBT_SERIES_TYPES = new Set<ChartSeriesType>(['LIABILITY', 'CREDIT_CARD']);

/** Return the localized display name for a trend chart series type. */
export function getSeriesLabel(type: ChartSeriesType): string {
  if (type === 'NET_WORTH') {
    return '總資產';
  }
  return getAssetTypeLabel(type);
}

/** Return the non-color stroke style for a trend series so lines remain distinguishable in grayscale. */
export function getSeriesLineStyle(type: ChartSeriesType): TrendLineStyleType {
  return SERIES_LINE_STYLE_MAP[type] ?? 'solid';
}

/** Return whether the series represents debt and should be plotted on the secondary Y-axis. */
export function isDebtSeries(type: ChartSeriesType): boolean {
  return DEBT_SERIES_TYPES.has(type);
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

/**
 * Build typed ECharts line series items capped at 6 series, with distinct stroke patterns
 * and secondary Y-axis assignment for liability/credit-card debt series.
 */
export function buildTrendSeriesData(
  snapshots: readonly AssetSnapshot[],
  visibleSeries: readonly ChartSeriesType[],
  tokens?: ChartTokens,
): TrendSeriesItem[] {
  const cappedSeries = visibleSeries.slice(0, MAX_VISIBLE_TREND_SERIES);

  return cappedSeries.map((type) => {
    const isNetWorth = type === 'NET_WORTH';
    const fallbackRgb = isNetWorth ? '15, 40, 78' : getAssetRgb(type);
    const resolvedColor = tokens ? resolveChartSeriesColor(type, tokens) : `rgb(${fallbackRgb})`;
    const yAxisIndex: 0 | 1 = isDebtSeries(type) ? 1 : 0;

    return {
      seriesType: type,
      name: getSeriesLabel(type),
      type: 'line',
      smooth: true,
      showSymbol: false,
      symbol: SERIES_SYMBOL_MAP[type] ?? 'circle',
      yAxisIndex,
      data: snapshots.map((d) => (isNetWorth ? d.total_net_worth : d.breakdown[type] || 0)),
      itemStyle: {
        color: resolvedColor,
      },
      lineStyle: {
        width: isNetWorth ? 2.5 : 2,
        type: getSeriesLineStyle(type),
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
}
