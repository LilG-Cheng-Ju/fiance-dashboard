import { Asset, AssetStatus, AssetType } from '../models/asset.model';
import {
  computeImpliedExchangeRate,
  estimateSourceAmount,
  extractForeignCurrencies,
  extractTrackedSymbols,
} from './currency-fx.utils';

function makeAsset(overrides: Partial<Asset> = {}): Asset {
  return {
    id: 1,
    name: 'Asset',
    asset_type: AssetType.CASH,
    status: AssetStatus.ACTIVE,
    currency: 'TWD',
    quantity: 100,
    average_cost: 1,
    book_value: 100,
    include_in_net_worth: true,
    ...overrides,
  };
}

describe('currency-fx.utils', () => {
  describe('estimateSourceAmount', () => {
    const rateMap = { 'USD-TWD': 32, 'JPY-TWD': 0.21 };

    it('returns rounded targetAmount when source and target share the same currency', () => {
      expect(estimateSourceAmount(100.6, 'USD', 'USD', 'TWD', rateMap)).toBe(101);
    });

    it('converts foreign target amount into base-currency source amount', () => {
      expect(estimateSourceAmount(100, 'USD', 'TWD', 'TWD', rateMap)).toBe(3200);
    });

    it('converts base-currency target amount into foreign-currency source amount', () => {
      expect(estimateSourceAmount(3200, 'TWD', 'USD', 'TWD', rateMap)).toBe(100);
    });

    it('cross-converts between two foreign currencies via base currency', () => {
      // 100 USD * 32 = 3200 TWD; 3200 / 0.21 = 15238.095 -> 15238 JPY.
      expect(estimateSourceAmount(100, 'USD', 'JPY', 'TWD', rateMap)).toBe(15238);
    });

    it('returns null for non-positive amounts or missing/invalid FX rates', () => {
      expect(estimateSourceAmount(0, 'USD', 'TWD', 'TWD', rateMap)).toBeNull();
      expect(estimateSourceAmount(-10, 'USD', 'TWD', 'TWD', rateMap)).toBeNull();
      expect(
        estimateSourceAmount(100, 'USD', 'JPY', 'TWD', { 'USD-TWD': 32, 'JPY-TWD': 0 }),
      ).toBeNull();
      expect(estimateSourceAmount(100, 'USD', 'TWD', 'TWD', {})).toBeNull();
      expect(estimateSourceAmount(100, 'USD', 'TWD', 'TWD', { 'USD-TWD': -5 })).toBeNull();
      expect(estimateSourceAmount(100, 'USD', 'TWD', 'TWD', { 'USD-TWD': Number.NaN })).toBeNull();
      expect(estimateSourceAmount(100, 'TWD', 'USD', 'TWD', {})).toBeNull();
      expect(
        estimateSourceAmount(100, 'USD', 'JPY', 'TWD', { 'USD-TWD': 32 }),
      ).toBeNull();
    });
  });

  describe('computeImpliedExchangeRate', () => {
    it('computes implied rate when source and target currencies differ', () => {
      expect(computeImpliedExchangeRate(3250, 100, 'TWD', 'USD')).toBeCloseTo(32.5, 6);
    });

    it('returns null when currencies match or inputs are missing', () => {
      expect(computeImpliedExchangeRate(100, 100, 'USD', 'USD')).toBeNull();
      expect(computeImpliedExchangeRate(null, 100, 'TWD', 'USD')).toBeNull();
      expect(computeImpliedExchangeRate(3200, 0, 'TWD', 'USD')).toBeNull();
      expect(computeImpliedExchangeRate(3200, 100, null, 'USD')).toBeNull();
    });
  });

  describe('extractTrackedSymbols', () => {
    it('extracts unique ticker/region pairs for stocks, crypto, and gold with symbols', () => {
      const assets = [
        makeAsset({ id: 1, asset_type: AssetType.CASH, currency: 'USD' }),
        makeAsset({
          id: 2,
          asset_type: AssetType.STOCK,
          currency: 'USD',
          symbol: 'AAPL',
          meta_data: { region: 'US' },
        }),
        makeAsset({
          id: 3,
          asset_type: AssetType.STOCK,
          currency: 'USD',
          symbol: 'AAPL',
        }),
        makeAsset({
          id: 4,
          asset_type: AssetType.STOCK,
          currency: 'JPY',
          symbol: '7203',
        }),
        makeAsset({
          id: 5,
          asset_type: AssetType.GOLD,
          currency: 'TWD',
          symbol: undefined,
        }),
        makeAsset({
          id: 6,
          asset_type: AssetType.CRYPTO,
          currency: 'USD',
          symbol: 'BTC-USD',
        }),
      ];

      expect(extractTrackedSymbols(assets)).toEqual([
        { ticker: 'AAPL', region: 'US' },
        { ticker: '7203', region: 'JP' },
        { ticker: 'BTC-USD', region: 'US' },
      ]);
    });
  });

  describe('extractForeignCurrencies', () => {
    it('returns distinct currencies excluding the base currency', () => {
      const assets = [
        makeAsset({ currency: 'TWD' }),
        makeAsset({ currency: 'USD' }),
        makeAsset({ currency: 'USD' }),
        makeAsset({ currency: 'JPY' }),
      ];

      expect(extractForeignCurrencies(assets, 'TWD')).toEqual(['USD', 'JPY']);
    });
  });
});
