import { computed, inject } from '@angular/core';
import {
  patchState,
  signalStore,
  withComputed,
  withMethods,
  withState,
  withHooks,
} from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { pipe } from 'rxjs';
import { switchMap, tap } from 'rxjs/operators';
import { SnapshotService, AssetSnapshot } from '../services/snapshot.service';
import { getAssetRgb } from '../config/asset.config';

export type TimeRange = '1W' | '1M' | '3M' | '6M' | '1Y' | 'ALL';

export type ChartSeriesType = 'NET_WORTH' | 'STOCK' | 'CASH' | 'CRYPTO' | 'GOLD' | 'LIABILITY' | 'CREDIT_CARD';

interface SnapshotState {
  allSnapshots: AssetSnapshot[];
  isLoading: boolean;
  timeRange: TimeRange;
  visibleSeries: ChartSeriesType[];
  hasAutoFitted: boolean;
}

const initialState: SnapshotState = {
  allSnapshots: [],
  isLoading: false,
  timeRange: 'ALL',
  visibleSeries: ['NET_WORTH'],
  hasAutoFitted: false,
};

export const SnapshotStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),

  withComputed(({ allSnapshots, timeRange, visibleSeries }) => {
    const displayedSnapshots = computed(() => {
      const data = allSnapshots();
      const range = timeRange();

      if (range === 'ALL') return data;

      const cutoffDate = getCutoffDate(range);
      const cutoffStr = cutoffDate.toISOString().split('T')[0];

      return data.filter((d) => d.snapshot_date >= cutoffStr);
    });

    return {
      dates: computed(() => displayedSnapshots().map((s) => s.snapshot_date)),

      seriesData: computed(() => {
        const data = displayedSnapshots();
        const visible = visibleSeries();

      return visible.map((type) => {
        const isNetWorth = type === 'NET_WORTH';
        const colorRgb = isNetWorth ? '15, 40, 78' : getAssetRgb(type);
        
        return {
          name: getSeriesLabel(type),
          type: 'line',
          smooth: true,
          showSymbol: false,
          data: data.map((d) => isNetWorth ? d.total_net_worth : (d.breakdown[type] || 0)),
          itemStyle: {
            color: `rgb(${colorRgb})`
          },
          lineStyle: {
            width: isNetWorth ? 3 : 2
          },
          areaStyle: isNetWorth ? {
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: `rgba(${colorRgb}, 0.2)` },
                { offset: 1, color: `rgba(${colorRgb}, 0.01)` }
              ]
            }
          } : undefined
        };
      });
      }),
    };
  }),

  withMethods((store, snapshotService = inject(SnapshotService)) => ({
    
    setTimeRange(range: TimeRange) {
      patchState(store, { timeRange: range, hasAutoFitted: true });
    },

    toggleSeries(type: ChartSeriesType) {
      const current = store.visibleSeries();
      const exists = current.includes(type);
      
      let newVisible: ChartSeriesType[];
      if (exists) {
        if (current.length > 1) {
          newVisible = current.filter(t => t !== type);
        } else {
          return;
        }
      } else {
        newVisible = [...current, type];
      }
      
      patchState(store, { visibleSeries: newVisible });
    },

    loadData: rxMethod<void>(
      pipe(
        tap(() => patchState(store, { isLoading: true })),
        switchMap(() => {
          return snapshotService.getSnapshots('2026-01-01').pipe(
            tapResponse({
              next: (data) => {
                patchState(store, { allSnapshots: data, isLoading: false });

                if (!store.hasAutoFitted()) {
                  const count = data.length;
                  let smartRange: TimeRange = '1Y';

                  if (count > 0) {
                    if (count <= 10) smartRange = '1W';
                    else if (count <= 50) smartRange = '1M';
                    else if (count <= 150) smartRange = '3M';
                  }
                  patchState(store, { timeRange: smartRange, hasAutoFitted: true });
                }
              },
              error: (err) => {
                console.error(err);
                patchState(store, { isLoading: false });
              },
            })
          );
        })
      )
    ),
  })),

  withHooks({
    onInit(store) {
      store.loadData();
    }
  })
);

// --- Helper Functions ---

function getSeriesLabel(type: ChartSeriesType): string {
  const map: Record<string, string> = {
    NET_WORTH: '總資產',
    STOCK: '股票',
    CASH: '現金',
    CRYPTO: '加密貨幣',
    GOLD: '黃金',
    LIABILITY: '負債',
    CREDIT_CARD: '信用卡'
  };
  return map[type] || type;
}

function getCutoffDate(range: TimeRange): Date {
  const now = new Date();
  const d = new Date(now);
  
  switch (range) {
    case '1W': d.setDate(d.getDate() - 7); break;
    case '1M': d.setMonth(d.getMonth() - 1); break;
    case '3M': d.setMonth(d.getMonth() - 3); break;
    case '6M': d.setMonth(d.getMonth() - 6); break;
    case '1Y': d.setFullYear(d.getFullYear() - 1); break;
    case 'ALL': return new Date('2026-01-01');
  }
  return d;
}
