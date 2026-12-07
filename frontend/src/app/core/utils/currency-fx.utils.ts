import { Asset, AssetType } from '../models/asset.model';

export interface TrackedSymbol {
  ticker: string;
  region: string;
}

const CURRENCY_REGION_MAP: Record<string, string> = {
  USD: 'US',
  JPY: 'JP',
  TWD: 'TW',
};

function isValidPositiveRate(rate: unknown): rate is number {
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0;
}

/** Estimates the amount deducted from/credited to a funding account across currencies. */
export function estimateSourceAmount(
  targetAmount: number,
  targetCurrency: string,
  sourceCurrency: string,
  baseCurrency: string,
  rateMap: Record<string, number>,
): number | null {
  if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
    return null;
  }

  if (sourceCurrency === targetCurrency) {
    return Math.round(targetAmount);
  }

  const targetToBaseRate =
    targetCurrency === baseCurrency ? 1.0 : rateMap[`${targetCurrency}-${baseCurrency}`];
  if (!isValidPositiveRate(targetToBaseRate)) {
    return null;
  }
  const valueInBase = targetAmount * targetToBaseRate;

  if (sourceCurrency === baseCurrency) {
    return Math.round(valueInBase);
  }

  const sourceToBaseRate = rateMap[`${sourceCurrency}-${baseCurrency}`];
  if (!isValidPositiveRate(sourceToBaseRate)) {
    return null;
  }

  return Math.round(valueInBase / sourceToBaseRate);
}

/** Computes effective FX rate implied by differing source and target amounts. */
export function computeImpliedExchangeRate(
  sourceAmount: number | null | undefined,
  targetAmount: number | null | undefined,
  sourceCurrency: string | null | undefined,
  targetCurrency: string,
): number | null {
  if (
    !sourceAmount ||
    !targetAmount ||
    targetAmount <= 0 ||
    !sourceCurrency ||
    sourceCurrency === targetCurrency
  ) {
    return null;
  }

  return sourceAmount / targetAmount;
}

/** Extracts unique market symbols requiring live price polling from active assets. */
export function extractTrackedSymbols(assets: readonly Asset[]): TrackedSymbol[] {
  const seen = new Set<string>();
  const result: TrackedSymbol[] = [];

  for (const asset of assets) {
    const isMarketTracked =
      asset.asset_type === AssetType.STOCK ||
      asset.asset_type === AssetType.CRYPTO ||
      asset.asset_type === AssetType.GOLD;

    if (!isMarketTracked || !asset.symbol) {
      continue;
    }

    const region = asset.meta_data?.region || CURRENCY_REGION_MAP[asset.currency] || 'TW';
    const key = `${asset.symbol}:${region}`;
    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    result.push({ ticker: asset.symbol, region });
  }

  return result;
}

/** Collects distinct non-base currencies present across the given assets. */
export function extractForeignCurrencies(assets: readonly Asset[], baseCurrency: string): string[] {
  const currencies = new Set<string>();
  for (const asset of assets) {
    if (asset.currency && asset.currency !== baseCurrency) {
      currencies.add(asset.currency);
    }
  }
  return Array.from(currencies);
}
