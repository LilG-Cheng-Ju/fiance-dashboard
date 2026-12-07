import { Asset, AssetCreate, AssetMetadata, AssetType } from '../../core/models/asset.model';

export interface SimpleAssetFormConfig {
  title: string;
  nameExample: string;
  amountLabel: string;
  defaultNetWorth: boolean;
  isLiability: boolean;
}

export interface MarketAssetFormValue {
  name: string;
  symbol: string;
  region: string;
  currency: string;
  gold_unit: string;
  price: number | null;
  quantity: number | null;
  total_native_cost: number | null;
  source_asset_id: number | null;
  source_amount: number | null;
  date: string;
  include_in_net_worth: boolean;
  note: string;
}

export interface SimpleAssetFormValue {
  name: string;
  currency: string;
  amount: number | null;
  exchange_rate: number | null;
  date: string;
  include_in_net_worth: boolean;
  note: string;
  source_asset_id: number | null;
  source_amount: number | null;
}

export interface ParsedNumericInput {
  empty: boolean;
  valid: boolean;
  value: number | null;
}

export interface NumericFieldValidationOptions {
  label: string;
  required?: boolean;
  min?: number;
  minExclusive?: boolean;
  max?: number;
}

const REGION_CURRENCY_MAP: Record<string, string> = {
  TW: 'TWD',
  FUND_TW: 'TWD',
  US: 'USD',
  JP: 'JPY',
};

const LOCKED_STOCK_REGIONS: readonly string[] = ['TW', 'US', 'JP', 'FUND_TW'];

const SIMPLE_FORM_CONFIG_MAP: Record<string, SimpleAssetFormConfig> = {
  CASH: {
    title: '新增現金 / 存款',
    nameExample: '玉山銀行',
    amountLabel: '初始餘額',
    defaultNetWorth: true,
    isLiability: false,
  },
  PENDING: {
    title: '新增待結清款項',
    nameExample: '朋友飯錢',
    amountLabel: '待結算金額',
    defaultNetWorth: false,
    isLiability: false,
  },
  LIABILITY: {
    title: '新增負債 / 貸款',
    nameExample: '房貸 - 陶朱隱園',
    amountLabel: '剩餘本金',
    defaultNetWorth: false,
    isLiability: true,
  },
  CREDIT_CARD: {
    title: '新增信用卡',
    nameExample: '玉山星展聯名卡',
    amountLabel: '當期帳單金額',
    defaultNetWorth: false,
    isLiability: true,
  },
};

/**
 * Trim whitespace and strip grouping commas before parsing a numeric input string.
 * Rejects non-numeric suffixes instead of silently truncating via parseFloat.
 */
export function parseNormalizedNumber(raw: string | number | null | undefined): ParsedNumericInput {
  if (raw === null || raw === undefined) {
    return { empty: true, valid: true, value: null };
  }
  if (typeof raw === 'number') {
    return Number.isFinite(raw)
      ? { empty: false, valid: true, value: raw }
      : { empty: false, valid: false, value: null };
  }

  const normalized = raw.trim().replaceAll(',', '').replace(/\s+/g, '');
  if (!normalized) {
    return { empty: true, valid: true, value: null };
  }
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(normalized)) {
    return { empty: false, valid: false, value: null };
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) {
    return { empty: false, valid: false, value: null };
  }
  return { empty: false, valid: true, value: parsed };
}

/** Validate a normalized numeric input against required, min, and max bounds. */
export function validateNumericField(
  raw: string | number | null | undefined,
  options: NumericFieldValidationOptions,
): string | null {
  const parsed = parseNormalizedNumber(raw);
  if (parsed.empty) {
    return options.required ? `請輸入${options.label}` : null;
  }
  if (!parsed.valid || parsed.value === null) {
    return `${options.label}格式無效，請輸入數字`;
  }
  if (options.min !== undefined) {
    const tooSmall = options.minExclusive ? parsed.value <= options.min : parsed.value < options.min;
    if (tooSmall) {
      return options.minExclusive
        ? `${options.label}必須大於 ${options.min}`
        : `${options.label}不可小於 ${options.min}`;
    }
  }
  if (options.max !== undefined && parsed.value > options.max) {
    return `${options.label}不可超過 ${options.max}`;
  }
  return null;
}

export function getCurrencyForStockRegion(region: string): string | null {
  return REGION_CURRENCY_MAP[region] ?? null;
}

export function isMarketCurrencyLocked(assetType: string, region?: string | null): boolean {
  if (assetType === 'GOLD') {
    return true;
  }
  if (assetType === 'STOCK') {
    return Boolean(region && LOCKED_STOCK_REGIONS.includes(region));
  }
  return false;
}

export function getSimpleAssetFormConfig(
  assetType: string,
  pendingDirection: 'RECEIVABLE' | 'PAYABLE',
): SimpleAssetFormConfig {
  const cfg = SIMPLE_FORM_CONFIG_MAP[assetType] || SIMPLE_FORM_CONFIG_MAP['CASH'];

  if (assetType === 'PENDING') {
    const isPayable = pendingDirection === 'PAYABLE';
    return {
      ...cfg,
      amountLabel: isPayable ? '待支付金額' : '待收款金額',
      isLiability: isPayable,
      nameExample: isPayable ? '水電費' : '客戶尾款',
    };
  }

  return cfg;
}

export function buildMarketAssetPayload(
  assetType: AssetType,
  formValue: MarketAssetFormValue,
  fundingSources: readonly Asset[],
): AssetCreate {
  const nativeCost = formValue.total_native_cost ?? 0;
  let finalInitialCost = nativeCost;
  let finalRate: number | null = 1.0;
  let sourceCurrency: string | null = null;

  const sourceId =
    formValue.source_asset_id !== null && formValue.source_asset_id !== undefined
      ? Number(formValue.source_asset_id)
      : null;

  if (sourceId) {
    const sourceAsset = fundingSources.find((a) => a.id === sourceId);
    sourceCurrency = sourceAsset?.currency ?? null;

    if (sourceAsset && nativeCost > 0) {
      if (sourceAsset.currency === formValue.currency) {
        finalRate = sourceAsset.average_cost > 0 ? sourceAsset.average_cost : null;
        if (formValue.source_amount != null) {
          finalInitialCost = formValue.source_amount;
        }
      } else if (formValue.source_amount != null) {
        const impliedRate = formValue.source_amount / nativeCost;
        finalRate = Number.isFinite(impliedRate) && impliedRate > 0 ? impliedRate : null;
      }
    }
  }

  const metaData: AssetMetadata = { note: formValue.note };
  if (assetType === AssetType.STOCK) {
    metaData.region = formValue.region;
  }
  if (assetType === AssetType.GOLD) {
    metaData.unit = formValue.gold_unit;
  }

  return {
    name: formValue.name,
    asset_type: assetType,
    currency: formValue.currency,
    symbol: formValue.symbol ? formValue.symbol : null,
    initial_quantity: formValue.quantity ?? 0,
    initial_total_cost: finalInitialCost,
    source_asset_id: sourceId,
    source_amount: formValue.source_amount,
    source_currency: sourceCurrency,
    exchange_rate: finalRate,
    transaction_time: `${formValue.date}T00:00:00`,
    include_in_net_worth: formValue.include_in_net_worth,
    meta_data: metaData,
  };
}

export function buildSimpleAssetPayload(
  assetType: AssetType,
  formValue: SimpleAssetFormValue,
  isLiability: boolean,
  baseCurrency: string,
  referenceRate: number | null,
  rateMap: Record<string, number>,
  fundingSources: readonly Asset[],
): AssetCreate {
  const amount = formValue.amount ?? 0;
  const isBaseCurrency = formValue.currency === baseCurrency;
  const multiplier = isLiability ? -1 : 1;

  let finalTotalCost: number;
  let finalRate: number | null;
  let sourceCurrency: string | null = null;

  const sourceId =
    formValue.source_asset_id !== null && formValue.source_asset_id !== undefined
      ? Number(formValue.source_asset_id)
      : null;

  if (isBaseCurrency) {
    finalRate = 1.0;
    if (sourceId) {
      const sourceAsset = fundingSources.find((a) => a.id === sourceId);
      sourceCurrency = sourceAsset?.currency ?? null;
      finalTotalCost =
        sourceAsset?.currency === baseCurrency ? (formValue.source_amount ?? amount) : amount;
    } else {
      finalTotalCost = amount;
    }
  } else if (sourceId) {
    const sourceAsset = fundingSources.find((a) => a.id === sourceId);
    sourceCurrency = sourceAsset?.currency ?? null;
    const sourceAmt = formValue.source_amount ?? 0;

    if (sourceAsset?.currency === baseCurrency) {
      finalTotalCost = sourceAmt;
    } else {
      const sourceToBaseRate = sourceAsset?.currency
        ? rateMap[`${sourceAsset.currency}-${baseCurrency}`]
        : undefined;
      if (
        typeof sourceToBaseRate !== 'number' ||
        !Number.isFinite(sourceToBaseRate) ||
        sourceToBaseRate <= 0
      ) {
        throw new Error('匯率暫無法取得，請重試或改用本位幣資金帳戶。');
      }
      finalTotalCost = sourceAmt * sourceToBaseRate;
    }
    finalRate = amount > 0 ? finalTotalCost / amount : null;
  } else {
    const resolvedRate = formValue.exchange_rate ?? referenceRate;
    if (resolvedRate !== null && Number.isFinite(resolvedRate) && resolvedRate > 0) {
      finalRate = resolvedRate;
      finalTotalCost = amount * finalRate;
    } else if (amount === 0) {
      finalRate = null;
      finalTotalCost = 0;
    } else {
      throw new Error('匯率暫無法取得，請手動輸入有效匯率。');
    }
  }

  return {
    name: formValue.name,
    asset_type: assetType,
    currency: formValue.currency,
    initial_quantity: amount * multiplier,
    initial_total_cost: finalTotalCost * multiplier,
    source_asset_id: sourceId,
    source_amount: formValue.source_amount,
    source_currency: sourceCurrency,
    exchange_rate: finalRate,
    transaction_time: `${formValue.date}T00:00:00`,
    include_in_net_worth: formValue.include_in_net_worth,
    meta_data: { note: formValue.note },
  };
}
