import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { forkJoin, of, Observable } from 'rxjs';
import { map, catchError } from 'rxjs/operators';
import { StockPrice } from '../models/market.model';

export type PriceMap = Record<string, StockPrice>;

@Injectable({
  providedIn: 'root',
})
export class MarketService {
  private http = inject(HttpClient);
  private readonly API_BASE = '/api/market';

  /**
   * Batch fetches stock prices for the given ticker/region pairs.
   * Failed individual lookups resolve to null so the remaining quotes still render.
   */
  fetchBatchPrices(targets: { ticker: string; region: string }[]): Observable<PriceMap> {
    if (targets.length === 0) return of({});

    const requests = targets.map((target) =>
      this.http
        .get<StockPrice>(`${this.API_BASE}/stock/${target.ticker}`, {
          params: { region: target.region },
        })
        .pipe(
          catchError((err: unknown) => {
            console.warn(`[MarketService] Failed to fetch quote for ${target.ticker}`, err);
            return of(null);
          }),
        ),
    );

    return forkJoin(requests).pipe(
      map((results) => {
        const priceMap: PriceMap = {};
        results.forEach((res, index) => {
          if (res) {
            const originalTicker = targets[index].ticker;
            priceMap[originalTicker] = res;
          }
        });
        return priceMap;
      }),
    );
  }
}
