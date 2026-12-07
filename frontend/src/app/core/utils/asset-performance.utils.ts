import { Asset, AssetType, AssetView } from '../models/asset.model';
import { Transaction } from '../models/transaction.model';

const CASH_LIKE_TYPES: readonly AssetType[] = [
  AssetType.CASH,
  AssetType.PENDING,
  AssetType.LIABILITY,
  AssetType.CREDIT_CARD,
];

/**
 * Replays chronological asset inventory to compute remaining base-currency cost basis.
 * Returns null if a foreign asset lacks exchange-rate history so callers omit misleading total PnL.
 */
export function calculateTotalBaseCost(
  transactions: readonly Transaction[],
  isForeign: boolean,
): number | null {
  let currentBaseCost = 0;
  let currentQty = 0;

  // Backend may return descending/unordered records; replay oldest-to-newest for weighted-avg cost.
  const sortedTxs = [...transactions].sort(
    (a, b) => new Date(a.transaction_date).getTime() - new Date(b.transaction_date).getTime(),
  );

  for (const tx of sortedTxs) {
    if (tx.quantity_change > 0) {
      // Legacy records or stock grants with default rate 1.0 and no source_amount lack true FX cost.
      if (isForeign && Math.abs(tx.exchange_rate - 1.0) < 0.0001 && !tx.source_amount) {
        return null;
      }

      // BUY amounts are recorded as negative cash outflows; use absolute native cost.
      const txCostBase = Math.abs(tx.amount) * tx.exchange_rate;
      currentBaseCost += txCostBase;
      currentQty += tx.quantity_change;
    } else if (tx.quantity_change < 0) {
      if (currentQty > 0) {
        const ratio = Math.abs(tx.quantity_change) / currentQty;
        const costRemoved = currentBaseCost * ratio;
        currentBaseCost -= costRemoved;
        currentQty += tx.quantity_change;
      }
    }
  }

  return currentBaseCost;
}

/**
 * Computes full valuation, unrealized price PnL, and optional transaction-backed total PnL.
 * Keeps base valuations null and marks fxUnavailable when a foreign asset lacks a valid rate.
 */
export function computeAssetPerformance(
  asset: Asset,
  marketPrice: number,
  rateToBase: number | null,
  baseCurrency: string,
  showOriginalCurrency: boolean,
  transactions?: readonly Transaction[],
): AssetView {
  const isBaseCurrency = asset.currency === baseCurrency;
  const isCashLike = CASH_LIKE_TYPES.includes(asset.asset_type);

  const validRate = isBaseCurrency
    ? 1.0
    : rateToBase !== null && Number.isFinite(rateToBase) && rateToBase > 0
      ? rateToBase
      : null;
  const fxUnavailable = !isBaseCurrency && validRate === null;

  const nativeMarketValue = isCashLike
    ? asset.quantity
    : marketPrice > 0
      ? asset.quantity * marketPrice
      : asset.book_value;

  const baseMarketValue = validRate !== null ? nativeMarketValue * validRate : null;
  const baseBookValue = validRate !== null ? asset.book_value * validRate : null;

  let unrealizedPnl: number | null;
  let returnRate: number;
  let totalPnl: number | undefined;
  let totalReturnRate: number | undefined;
  let avgExchangeRate: number | undefined;

  if (isCashLike) {
    // Only CASH tracks weighted FX cost basis in average_cost on the backend.
    if (asset.asset_type === AssetType.CASH && !isBaseCurrency) {
      const avgRate =
        Number.isFinite(asset.average_cost) && asset.average_cost > 0 ? asset.average_cost : null;
      if (avgRate !== null) {
        avgExchangeRate = avgRate;
      }
      if (avgRate !== null && validRate !== null) {
        unrealizedPnl = (validRate - avgRate) * asset.quantity;
        returnRate = ((validRate - avgRate) / avgRate) * 100;
      } else {
        unrealizedPnl = null;
        returnRate = 0;
      }
    } else {
      unrealizedPnl = 0;
      returnRate = 0;
    }

    totalPnl = unrealizedPnl ?? undefined;
    totalReturnRate = unrealizedPnl !== null ? returnRate : undefined;
  } else {
    const costNative = asset.book_value;
    const pnlNative = nativeMarketValue - costNative;

    unrealizedPnl = validRate !== null ? pnlNative * validRate : null;
    returnRate = costNative !== 0 ? (pnlNative / Math.abs(costNative)) * 100 : 0;

    if (transactions && transactions.length > 0) {
      const totalBaseCost = calculateTotalBaseCost(transactions, !isBaseCurrency);

      if (totalBaseCost !== null) {
        if (baseMarketValue !== null) {
          totalPnl = baseMarketValue - totalBaseCost;
          totalReturnRate =
            totalBaseCost !== 0
              ? (totalPnl / Math.abs(totalBaseCost)) * 100
              : totalPnl > 0
                ? Infinity
                : 0;
        }

        if (asset.book_value > 0.000001) {
          avgExchangeRate = totalBaseCost / asset.book_value;
        }
      }
    }
  }

  const displayCurrency = showOriginalCurrency ? asset.currency : baseCurrency;
  const displayAmount = showOriginalCurrency ? nativeMarketValue : baseMarketValue;

  return {
    ...asset,
    marketPrice,
    nativeMarketValue,
    baseMarketValue,
    baseBookValue,
    displayCurrency,
    displayAmount,
    exchangeRate: validRate,
    fxUnavailable,
    unrealizedPnl,
    returnRate,
    totalPnl,
    totalReturnRate,
    avgExchangeRate,
  };
}
