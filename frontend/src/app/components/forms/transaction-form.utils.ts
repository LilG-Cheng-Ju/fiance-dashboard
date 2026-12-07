import { Asset, AssetType, AssetView, TransactionType } from '../../core/models/asset.model';
import { TransactionCreate } from '../../core/models/transaction.model';

/** Map a backend TransactionType + AssetType to a localized Traditional Chinese label. */
export function getTransactionTypeLabel(type: TransactionType, assetType?: AssetType): string {
  if (assetType === AssetType.CREDIT_CARD) {
    if (type === TransactionType.WITHDRAW) return '消費';
    if (type === TransactionType.DEPOSIT) return '繳款';
  }

  switch (type) {
    case TransactionType.BUY:
      return '買入';
    case TransactionType.SELL:
      return '賣出';
    case TransactionType.DEPOSIT:
      return '存入';
    case TransactionType.WITHDRAW:
      return '提領';
    case TransactionType.DIVIDEND:
      return '股息';
    case TransactionType.INITIAL:
      return '初始';
    case TransactionType.TRANSFER_IN:
      return '轉入';
    case TransactionType.TRANSFER_OUT:
      return '轉出';
    case TransactionType.ADJUSTMENT:
      return '調整';
    case TransactionType.INTEREST:
      return '利息';
    default:
      return '其他';
  }
}

export interface TransactionUiConfig {
  title: string;
  label: string;
  btn: string;
}

export interface TransactionActionMapping {
  amountSign: 1 | -1;
  qtySign: 1 | -1;
  backendType: TransactionType;
}

export interface TransactionFormValue {
  date: string;
  price: number | null;
  quantity: number | null;
  amount: number | null;
  exchange_rate: number | null;
  source_asset_id: number | null;
  source_amount: number | null;
  note: string;
}

export interface BuildTransactionPayloadParams {
  asset: Pick<AssetView, 'id' | 'currency'>;
  action: string;
  pendingDirection: 'RECEIVABLE' | 'PAYABLE';
  isPositiveAction: boolean;
  showExchangeRate: boolean;
  referenceRate?: number | null;
  baseCurrency?: string;
  formValue: TransactionFormValue;
  fundingSources: readonly Asset[];
}

const POSITIVE_ACTIONS: readonly string[] = [
  'BUY',
  'DEPOSIT',
  'REPAY',
  'DIVIDEND',
  'PAY_BILL',
];

const MARKET_ASSET_TYPES: readonly AssetType[] = [
  AssetType.STOCK,
  AssetType.CRYPTO,
  AssetType.GOLD,
];

export function isPositiveTransactionAction(action: string): boolean {
  return POSITIVE_ACTIONS.includes(action);
}

export function isMarketAssetType(type: AssetType): boolean {
  return MARKET_ASSET_TYPES.includes(type);
}

export function getTransactionUiConfig(
  action: string,
  assetName: string,
  pendingDirection: 'RECEIVABLE' | 'PAYABLE',
): TransactionUiConfig {
  switch (action) {
    case 'BUY':
      return { title: `買入 - ${assetName}`, label: '買入總金額', btn: '確認買入' };
    case 'SELL':
      return { title: `賣出 - ${assetName}`, label: '賣出總金額', btn: '確認賣出' };
    case 'DEPOSIT':
      return { title: `存入 - ${assetName}`, label: '存入金額', btn: '確認存入' };
    case 'WITHDRAW':
      return { title: `提款 - ${assetName}`, label: '提款金額', btn: '確認提款' };
    case 'REPAY':
      return { title: `還款 - ${assetName}`, label: '還款金額', btn: '確認還款' };
    case 'DIVIDEND':
      return { title: `領息 - ${assetName}`, label: '領取金額', btn: '確認領息' };
    case 'ADD_EXPENSE':
      return { title: `新增消費 - ${assetName}`, label: '消費金額', btn: '確認消費' };
    case 'PAY_BILL':
      return { title: `繳卡費 - ${assetName}`, label: '繳費金額', btn: '確認繳費' };
    case 'ADD_ITEM': {
      const isPayable = pendingDirection === 'PAYABLE';
      return {
        title: isPayable ? '新增應付帳款' : '新增應收帳款',
        label: '金額',
        btn: '確認新增',
      };
    }
    default:
      return { title: '新增交易', label: '金額', btn: '送出' };
  }
}

export function computeAmountFromPriceAndQty(
  price: number | null | undefined,
  quantity: number | null | undefined,
): number | null {
  if (price === null || price === undefined || quantity === null || quantity === undefined) {
    return null;
  }
  if (price <= 0 || quantity <= 0) {
    return null;
  }
  return parseFloat((price * quantity).toFixed(2));
}

export function computePriceFromAmountAndQty(
  amount: number | null | undefined,
  quantity: number | null | undefined,
): number | null {
  if (amount === null || amount === undefined || quantity === null || quantity === undefined) {
    return null;
  }
  if (amount <= 0 || quantity <= 0) {
    return null;
  }
  return amount / quantity;
}

export function resolveTransactionActionMapping(
  action: string,
  pendingDirection: 'RECEIVABLE' | 'PAYABLE',
): TransactionActionMapping {
  switch (action) {
    case 'BUY':
      return { amountSign: -1, qtySign: 1, backendType: TransactionType.BUY };
    case 'SELL':
      return { amountSign: 1, qtySign: -1, backendType: TransactionType.SELL };
    case 'DEPOSIT':
      return { amountSign: 1, qtySign: 1, backendType: TransactionType.DEPOSIT };
    case 'DIVIDEND':
      return { amountSign: 1, qtySign: 1, backendType: TransactionType.DIVIDEND };
    case 'WITHDRAW':
    case 'ADD_EXPENSE':
      return { amountSign: -1, qtySign: -1, backendType: TransactionType.WITHDRAW };
    case 'REPAY':
    case 'PAY_BILL':
      // Repaying a liability or credit card adds positive balance to offset negative debt.
      return { amountSign: 1, qtySign: 1, backendType: TransactionType.DEPOSIT };
    case 'ADD_ITEM':
      return pendingDirection === 'RECEIVABLE'
        ? { amountSign: 1, qtySign: 1, backendType: TransactionType.DEPOSIT }
        : { amountSign: -1, qtySign: -1, backendType: TransactionType.WITHDRAW };
    default:
      return { amountSign: 1, qtySign: 1, backendType: TransactionType.ADJUSTMENT };
  }
}

export function buildTransactionPayload(params: BuildTransactionPayloadParams): TransactionCreate {
  const {
    asset,
    action,
    pendingDirection,
    isPositiveAction,
    showExchangeRate,
    referenceRate,
    baseCurrency,
    formValue,
    fundingSources,
  } = params;

  const { amountSign, qtySign, backendType } = resolveTransactionActionMapping(
    action,
    pendingDirection,
  );

  const rawAmount = formValue.amount ?? 0;
  let finalAmount = rawAmount;
  let finalSourceAmount = formValue.source_amount ?? undefined;
  let finalExchangeRate: number | undefined;

  const sourceId =
    formValue.source_asset_id !== null && formValue.source_asset_id !== undefined
      ? Number(formValue.source_asset_id)
      : null;
  const sourceAsset = sourceId
    ? fundingSources.find((a) => a.id === sourceId)
    : undefined;

  const hasValidReferenceRate =
    referenceRate !== undefined &&
    referenceRate !== null &&
    Number.isFinite(referenceRate) &&
    referenceRate > 0;
  const hasValidFormRate =
    formValue.exchange_rate !== null &&
    Number.isFinite(formValue.exchange_rate) &&
    formValue.exchange_rate > 0;

  if (sourceId) {
    // Same-currency linked transfers treat source_amount as authoritative so fees are included.
    if (sourceAsset && sourceAsset.currency === asset.currency && formValue.source_amount != null) {
      finalAmount = formValue.source_amount;
    }

    const isCrossCurrency = Boolean(sourceAsset && sourceAsset.currency !== asset.currency);
    if (isCrossCurrency && formValue.source_amount != null && finalAmount > 0) {
      const impliedRate = formValue.source_amount / finalAmount;
      finalExchangeRate =
        Number.isFinite(impliedRate) && impliedRate > 0 ? impliedRate : undefined;
    } else if (hasValidFormRate) {
      finalExchangeRate = formValue.exchange_rate ?? undefined;
    } else if (hasValidReferenceRate) {
      finalExchangeRate = referenceRate;
    } else if (baseCurrency && asset.currency === baseCurrency) {
      finalExchangeRate = 1.0;
    }
  } else if (showExchangeRate) {
    if (hasValidFormRate) {
      finalExchangeRate = formValue.exchange_rate ?? undefined;
    } else if (hasValidReferenceRate) {
      finalExchangeRate = referenceRate;
    }
    if (finalExchangeRate !== undefined) {
      // Dual-track accounting expects source_amount in base currency for weighted cost basis.
      finalSourceAmount = Math.abs(finalAmount * finalExchangeRate);
    }
  } else if (!baseCurrency || asset.currency === baseCurrency) {
    finalExchangeRate = 1.0;
  }

  let finalNote = formValue.note;
  if (!finalNote && sourceAsset) {
    finalNote = isPositiveAction
      ? `扣款: ${sourceAsset.name}`
      : `入帳: ${sourceAsset.name}`;
  }

  return {
    asset_id: asset.id,
    transaction_type: backendType,
    amount: finalAmount * amountSign,
    quantity_change: (formValue.quantity || 0) * qtySign,
    price_at_transaction: formValue.price ?? undefined,
    transaction_date: `${formValue.date}T00:00:00`,
    note: finalNote,
    exchange_rate: finalExchangeRate,
    source_asset_id: sourceId,
    source_amount: finalSourceAmount,
    source_currency: sourceAsset?.currency,
  };
}
