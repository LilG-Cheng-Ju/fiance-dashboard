import { computed, inject } from '@angular/core';
import { tapResponse } from '@ngrx/operators';
import { patchState, signalStore, withComputed, withMethods, withState } from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { EMPTY, firstValueFrom, pipe } from 'rxjs';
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
  lastSuccessAt: Date | null;
}

const initialState: RateState = {
  rates: {},
  timestamps: {},
  isLoading: false,
  error: null,
  lastSuccessAt: null,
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
                  error: null,
                  rates: { ...state.rates, [rateKey]: data.rate },
                  timestamps: { ...state.timestamps, [rateKey]: Date.now() },
                  lastSuccessAt: new Date(),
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

    /**
     * Load exchange rates for a list of foreign currencies and confirm whether all succeeded.
     * Preserves previous lastSuccessAt if any lookup fails.
     */
    async loadRatesAsync(
      fromCurrencies: readonly string[],
      toCurr: string,
      force = false,
    ): Promise<boolean> {
      const normalizedTarget = toCurr.trim().toUpperCase();
      const uniqueTargets = Array.from(
        new Set(
          fromCurrencies
            .map((curr) => curr.trim().toUpperCase())
            .filter((curr) => curr.length > 0 && curr !== normalizedTarget),
        ),
      );

      if (uniqueTargets.length === 0) {
        patchState(store, { isLoading: false, error: null, lastSuccessAt: new Date() });
        return true;
      }

      const now = Date.now();
      const toFetch = uniqueTargets.filter((fromCurr) => {
        if (force) return true;
        const key = `${fromCurr}-${normalizedTarget}`;
        const cachedRate = store.rates()[key];
        const lastUpdate = store.timestamps()[key];
        return (
          cachedRate === undefined ||
          lastUpdate === undefined ||
          now - lastUpdate >= RATE_CACHE_DURATION_MS
        );
      });

      if (toFetch.length === 0) {
        patchState(store, { isLoading: false, error: null, lastSuccessAt: new Date() });
        return true;
      }

      patchState(store, { isLoading: true, error: null });

      const results = await Promise.allSettled(
        toFetch.map((fromCurr) => firstValueFrom(rateService.getExchangeRate(fromCurr, normalizedTarget))),
      );

      const nextRates = { ...store.rates() };
      const nextTimestamps = { ...store.timestamps() };
      const fetchedAt = Date.now();
      let firstError: unknown = null;
      let failedCount = 0;

      for (const result of results) {
        if (result.status === 'fulfilled') {
          const data = result.value;
          const rateKey = `${data.from}-${data.to}`;
          nextRates[rateKey] = data.rate;
          nextTimestamps[rateKey] = fetchedAt;
        } else {
          failedCount += 1;
          if (firstError === null) {
            firstError = result.reason;
          }
        }
      }

      if (failedCount === 0) {
        patchState(store, {
          rates: nextRates,
          timestamps: nextTimestamps,
          isLoading: false,
          error: null,
          lastSuccessAt: new Date(),
        });
        return true;
      }

      patchState(store, {
        rates: nextRates,
        timestamps: nextTimestamps,
        isLoading: false,
        error: extractErrorMessage(firstError, '無法更新匯率資料'),
      });
      return false;
    },
  })),
);
