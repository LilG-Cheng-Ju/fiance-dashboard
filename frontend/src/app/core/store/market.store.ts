import { computed, inject } from '@angular/core';
import { tapResponse } from '@ngrx/operators';
import { patchState, signalStore, withComputed, withMethods, withState } from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { firstValueFrom, of, pipe, timer } from 'rxjs';
import { distinctUntilChanged, switchMap, tap } from 'rxjs/operators';
import { StockPrice } from '../models/market.model';
import { MarketService } from '../services/market.service';
import { extractErrorMessage } from '../utils/error.utils';

interface MarketState {
  prices: Record<string, StockPrice>;
  trackingSymbols: { ticker: string; region: string }[];
  isLoading: boolean;
  error: string | null;
  lastSuccessAt: Date | null;
}

const initialState: MarketState = {
  prices: {},
  trackingSymbols: [],
  isLoading: false,
  error: null,
  lastSuccessAt: null,
};

const FETCH_INTERVAL_MS = 120000;

function buildTrackingSignature(symbols: readonly { ticker: string; region: string }[]): string {
  return Array.from(
    new Set(
      symbols.map((item) => `${item.ticker.trim().toUpperCase()}:${item.region.trim().toUpperCase()}`),
    ),
  )
    .sort()
    .join('|');
}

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
              next: (newPrices) => {
                if (symbols.length === 0) {
                  patchState(store, { isLoading: false, error: null });
                  return;
                }

                if (Object.keys(newPrices).length === 0) {
                  patchState(store, {
                    isLoading: false,
                    error: isBackground ? null : '無法取得市場報價',
                  });
                  return;
                }

                patchState(store, (state) => ({
                  prices: { ...state.prices, ...newPrices },
                  isLoading: false,
                  error: null,
                  lastSuccessAt: new Date(),
                }));
              },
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
          distinctUntilChanged(
            (prev, curr) => buildTrackingSignature(prev) === buildTrackingSignature(curr),
          ),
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

      /**
       * Fetch all currently tracked symbols and return whether fresh quotes were confirmed.
       * Preserves previous lastSuccessAt when no symbols are tracked or all lookups fail.
       */
      async refreshPricesAsync(): Promise<boolean> {
        const symbols = store.trackingSymbols();
        if (symbols.length === 0) {
          patchState(store, { isLoading: false, error: null });
          return true;
        }

        patchState(store, { isLoading: true, error: null });

        try {
          const newPrices = await firstValueFrom(marketService.fetchBatchPrices(symbols));
          if (Object.keys(newPrices).length === 0) {
            patchState(store, {
              isLoading: false,
              error: '無法取得市場報價',
            });
            return false;
          }

          patchState(store, (state) => ({
            prices: { ...state.prices, ...newPrices },
            isLoading: false,
            error: null,
            lastSuccessAt: new Date(),
          }));
          return true;
        } catch (err: unknown) {
          patchState(store, {
            isLoading: false,
            error: extractErrorMessage(err, '無法取得市場報價'),
          });
          return false;
        }
      },
    };
  }),
);
