import { computed, inject } from '@angular/core';
import { tapResponse } from '@ngrx/operators';
import { patchState, signalStore, withComputed, withMethods, withState } from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { of, pipe, timer } from 'rxjs';
import { switchMap, tap } from 'rxjs/operators';
import { StockPrice } from '../models/market.model';
import { MarketService } from '../services/market.service';
import { extractErrorMessage } from '../utils/error.utils';

interface MarketState {
  prices: Record<string, StockPrice>;
  trackingSymbols: { ticker: string; region: string }[];
  isLoading: boolean;
  error: string | null;
}

const initialState: MarketState = {
  prices: {},
  trackingSymbols: [],
  isLoading: false,
  error: null,
};

const FETCH_INTERVAL_MS = 120000;

export const MarketStore = signalStore(
  { providedIn: 'root' },

  withState(initialState),

  withComputed((store) => ({
    priceMap: computed(() => store.prices()),
    hasPrices: computed(() => Object.keys(store.prices()).length > 0),
  })),

  withMethods((store, marketService = inject(MarketService)) => {
    const fetchPrices = rxMethod<{
      symbols: { ticker: string; region: string }[];
      isBackground: boolean;
    }>(
      pipe(
        tap(({ isBackground }) => {
          if (!isBackground) patchState(store, { isLoading: true });
        }),
        switchMap(({ symbols, isBackground }) =>
          marketService.fetchBatchPrices(symbols).pipe(
            tapResponse({
              next: (newPrices) =>
                patchState(store, (state) => ({
                  prices: { ...state.prices, ...newPrices },
                  isLoading: false,
                  error: null,
                })),
              error: (err: unknown) =>
                patchState(store, {
                  isLoading: false,
                  // Suppress background polling errors to avoid disrupting active user sessions.
                  error: isBackground ? null : extractErrorMessage(err, 'Failed to fetch quotes'),
                }),
            }),
          ),
        ),
      ),
    );

    return {
      fetchPrices,

      startTracking: rxMethod<{ ticker: string; region: string }[]>(
        pipe(
          tap((symbols) => patchState(store, { trackingSymbols: symbols })),
          switchMap((symbols) => {
            if (symbols.length === 0) return of(null);

            return timer(0, FETCH_INTERVAL_MS).pipe(
              tap(() => fetchPrices({ symbols, isBackground: true })),
            );
          }),
        ),
      ),

      refreshPrices: rxMethod<void>(
        pipe(
          tap(() => {
            const symbols = store.trackingSymbols();
            if (symbols.length > 0) {
              fetchPrices({ symbols, isBackground: false });
            }
          }),
        ),
      ),
    };
  }),
);