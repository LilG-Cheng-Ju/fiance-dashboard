import { computed, inject } from '@angular/core';
import { tapResponse } from '@ngrx/operators';
import { patchState, signalStore, withComputed, withMethods, withState } from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { EMPTY, pipe } from 'rxjs';
import { mergeMap } from 'rxjs/operators';
import { SUPPORTED_CURRENCIES } from '../config/currency.config';
import { ExchangeRate } from '../models/market.model';
import { RateService } from '../services/exchange-rate.service';
import { extractErrorMessage } from '../utils/error.utils';

const RATE_CACHE_DURATION_MS = 30 * 60 * 1000;

interface RateState {
  rates: Record<string, number>;
  timestamps: Record<string, number>;
  isLoading: boolean;
  error: string | null;
}

const initialState: RateState = {
  rates: {},
  timestamps: {},
  isLoading: false,
  error: null,
};

export const RateStore = signalStore(
  { providedIn: 'root' },

  withState(initialState),

  withComputed((store) => ({
    rateMap: computed(() => store.rates()),
    rateTimestamps: computed(() => store.timestamps()),
    loading: computed(() => store.isLoading()),
    currencies: computed(() => SUPPORTED_CURRENCIES),
    foreignCurrencies: computed(() => SUPPORTED_CURRENCIES.filter((c) => c !== 'TWD')),
  })),

  withMethods((store, rateService = inject(RateService)) => ({
    loadRate: rxMethod<{ fromCurr: string; toCurr: string; force?: boolean }>(
      pipe(
        mergeMap(({ fromCurr, toCurr, force }) => {
          const key = `${fromCurr}-${toCurr}`;
          const cachedRate = store.rates()[key];
          const lastUpdate = store.timestamps()[key];
          const isFresh =
            cachedRate !== undefined &&
            lastUpdate !== undefined &&
            Date.now() - lastUpdate < RATE_CACHE_DURATION_MS;

          if (!force && isFresh) {
            return EMPTY;
          }

          patchState(store, { isLoading: true, error: null });
          return rateService.getExchangeRate(fromCurr, toCurr).pipe(
            tapResponse({
              next: (data: ExchangeRate) => {
                const rateKey = `${data.from}-${data.to}`;
                patchState(store, (state) => ({
                  isLoading: false,
                  rates: { ...state.rates, [rateKey]: data.rate },
                  timestamps: { ...state.timestamps, [rateKey]: Date.now() },
                }));
              },
              error: (err: unknown) =>
                patchState(store, {
                  isLoading: false,
                  error: extractErrorMessage(err, 'Failed to load exchange rate'),
                }),
            }),
          );
        }),
      ),
    ),
  })),
);
