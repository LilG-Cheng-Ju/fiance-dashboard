import { computed, inject } from '@angular/core';
import { tapResponse } from '@ngrx/operators';
import {
  patchState,
  signalStore,
  withComputed,
  withMethods,
  withProps,
  withState,
} from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { pipe } from 'rxjs';
import { switchMap, tap } from 'rxjs/operators';
import { AssetSnapshot } from '../models/snapshot.model';
import { SnapshotService } from '../services/snapshot.service';
import {
  buildTrendSeriesData,
  ChartSeriesType,
  filterSnapshotsByRange,
  selectSmartTimeRange,
  TimeRange,
  TrendSeriesItem,
} from '../utils/snapshot-chart.utils';

export type { ChartSeriesType, TimeRange, TrendSeriesItem } from '../utils/snapshot-chart.utils';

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
  withProps(() => ({
    _runtime: { loadSeq: 0 },
  })),

  withComputed(({ allSnapshots, timeRange, visibleSeries }) => {
    const displayedSnapshots = computed(() =>
      filterSnapshotsByRange(allSnapshots(), timeRange()),
    );

    return {
      dates: computed(() => displayedSnapshots().map((s) => s.snapshot_date)),
      seriesData: computed<TrendSeriesItem[]>(() =>
        buildTrendSeriesData(displayedSnapshots(), visibleSeries()),
      ),
    };
  }),

  withMethods((store, snapshotService = inject(SnapshotService)) => ({
    setTimeRange(range: TimeRange): void {
      patchState(store, { timeRange: range, hasAutoFitted: true });
    },

    toggleSeries(type: ChartSeriesType): void {
      const current = store.visibleSeries();
      if (current.includes(type)) {
        if (current.length <= 1) {
          return;
        }
        patchState(store, { visibleSeries: current.filter((t) => t !== type) });
        return;
      }

      patchState(store, { visibleSeries: [...current, type] });
    },

    loadData: rxMethod<void>(
      pipe(
        tap(() => {
          store._runtime.loadSeq += 1;
          patchState(store, { isLoading: true });
        }),
        switchMap(() => {
          const seq = store._runtime.loadSeq;
          return snapshotService.getSnapshots('2026-01-01').pipe(
            tapResponse({
              next: (data) => {
                if (seq !== store._runtime.loadSeq) {
                  return;
                }
                patchState(store, { allSnapshots: data, isLoading: false });

                if (!store.hasAutoFitted()) {
                  patchState(store, {
                    timeRange: selectSmartTimeRange(data.length),
                    hasAutoFitted: true,
                  });
                }
              },
              error: (err: unknown) => {
                if (seq !== store._runtime.loadSeq) {
                  return;
                }
                console.error(err);
                patchState(store, { isLoading: false });
              },
            }),
          );
        }),
      ),
    ),

    reset(): void {
      store._runtime.loadSeq += 1;
      patchState(store, initialState);
    },
  })),
);
