import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { MarketService } from '../services/market.service';
import { RateService } from '../services/exchange-rate.service';
import { MarketStore } from './market.store';
import { RateStore } from './exchange-rate.store';

describe('MarketStore and RateStore truthful freshness', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('MarketStore.refreshPricesAsync updates lastSuccessAt only when quotes succeed and preserves it on failure or empty tracking', async () => {
    let shouldFailEmpty = false;
    const fakeMarketService = {
      fetchBatchPrices: () =>
        shouldFailEmpty
          ? of({})
          : of({
              '2330.TW': {
                symbol: '2330.TW',
                price: 1050,
                currency: 'TWD',
                change: 10,
                change_percent: 0.96,
              },
            }),
    };

    TestBed.configureTestingModule({
      providers: [{ provide: MarketService, useValue: fakeMarketService }],
    });

    const store = TestBed.inject(MarketStore);
    expect(store.lastSuccessAt()).toBeNull();

    // No tracked symbols should not fabricate a fresh timestamp.
    const emptyOk = await store.refreshPricesAsync();
    expect(emptyOk).toBe(true);
    expect(store.lastSuccessAt()).toBeNull();

    store.startTracking([{ ticker: '2330.TW', region: 'TW' }]);
    // Let rxMethod's timer(0, FETCH_INTERVAL_MS) initial emission settle before asserting.
    await new Promise((resolve) => setTimeout(resolve, 20));

    const firstTimestamp = store.lastSuccessAt();
    expect(firstTimestamp).toBeInstanceOf(Date);

    shouldFailEmpty = true;
    const failedOk = await store.refreshPricesAsync();
    expect(failedOk).toBe(false);
    expect(store.error()).toBe('無法取得市場報價');
    expect(store.lastSuccessAt()).toBe(firstTimestamp);

    shouldFailEmpty = false;
    const recoveredOk = await store.refreshPricesAsync();
    expect(recoveredOk).toBe(true);
    expect(store.error()).toBeNull();
    expect(store.lastSuccessAt()).not.toBeNull();
  });

  it('MarketStore.startTracking does not re-emit fetchBatchPrices when called with an equivalent symbol list reference', async () => {
    let fetchCount = 0;
    const fakeMarketService = {
      fetchBatchPrices: () => {
        fetchCount += 1;
        return of({
          '2330': {
            symbol: '2330.TW',
            price: 1050,
            currency: 'TWD',
            change: 10,
            change_percent: 0.96,
          },
          '00679B': {
            symbol: '00679B.TWO',
            price: 29.85,
            currency: 'TWD',
            change: 0.1,
            change_percent: 0.34,
          },
        });
      },
    };

    TestBed.configureTestingModule({
      providers: [{ provide: MarketService, useValue: fakeMarketService }],
    });

    const store = TestBed.inject(MarketStore);

    store.startTracking([
      { ticker: '2330', region: 'TW' },
      { ticker: '00679B', region: 'TW' },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchCount).toBe(1);

    // Same symbols in a new array reference (and reversed order) must not restart timer(0, ...).
    store.startTracking([
      { ticker: '2330', region: 'TW' },
      { ticker: '00679B', region: 'TW' },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchCount).toBe(1);

    store.startTracking([
      { ticker: '00679B', region: 'TW' },
      { ticker: '2330', region: 'TW' },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchCount).toBe(1);

    // Adding a new symbol changes the signature and triggers a fresh fetch.
    store.startTracking([
      { ticker: '2330', region: 'TW' },
      { ticker: '00679B', region: 'TW' },
      { ticker: 'AAPL', region: 'US' },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchCount).toBe(2);
  });

  it('RateStore.loadRatesAsync updates lastSuccessAt only on fresh fetch and preserves it on cache hit or partial failure', async () => {
    const failCurrencies = new Set<string>();
    const fakeRateService = {
      getExchangeRate: (fromCurr: string, toCurr: string) => {
        if (failCurrencies.has(fromCurr)) {
          return throwError(() => ({ error: { detail: 'Rate unavailable' } }));
        }
        return of({ from: fromCurr, to: toCurr, rate: fromCurr === 'USD' ? 32.5 : 0.21 });
      },
    };

    TestBed.configureTestingModule({
      providers: [{ provide: RateService, useValue: fakeRateService }],
    });

    const store = TestBed.inject(RateStore);
    expect(store.lastSuccessAt()).toBeNull();

    const ok = await store.loadRatesAsync(['USD'], 'TWD', true);
    expect(ok).toBe(true);
    const savedAt = store.lastSuccessAt();
    expect(savedAt).toBeInstanceOf(Date);
    expect(store.rateMap()['USD-TWD']).toBe(32.5);

    // Cache hit (force=false) must preserve the previous lastSuccessAt instead of fabricating a new one.
    const cacheHitOk = await store.loadRatesAsync(['USD'], 'TWD', false);
    expect(cacheHitOk).toBe(true);
    expect(store.lastSuccessAt()).toBe(savedAt);

    failCurrencies.add('JPY');
    const partialOk = await store.loadRatesAsync(['USD', 'JPY'], 'TWD', true);
    expect(partialOk).toBe(false);
    expect(store.lastSuccessAt()).toBe(savedAt);
    expect(store.error()).toBe('Rate unavailable');
  });
});
