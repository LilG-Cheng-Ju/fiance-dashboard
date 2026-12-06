import { AssetType } from '../models/asset.model';
import { UserRole } from '../models/user.model';

/** Display labels for asset categories (Traditional Chinese). */
export const ASSET_TYPE_LABELS: Readonly<Record<AssetType, string>> = {
  [AssetType.STOCK]: '股票',
  [AssetType.CASH]: '現金',
  [AssetType.CRYPTO]: '加密貨幣',
  [AssetType.GOLD]: '黃金',
  [AssetType.LIABILITY]: '負債',
  [AssetType.CREDIT_CARD]: '信用卡',
  [AssetType.PENDING]: '待結清',
};

/** Display labels for user roles (Traditional Chinese). */
export const USER_ROLE_LABELS: Readonly<Record<UserRole, string>> = {
  [UserRole.OWNER]: '擁有者',
  [UserRole.ADMIN]: '管理員',
  [UserRole.FRIEND]: '小G之友',
  [UserRole.PAID]: '進階會員',
  [UserRole.USER]: '一般會員',
};

const ZERO_DECIMAL_CURRENCIES = new Set(['TWD', 'JPY', 'KRW']);

/** Map an asset type enum key to its localized display label. */
export function getAssetTypeLabel(type: string): string {
  if (!type) {
    return '';
  }
  const labels = ASSET_TYPE_LABELS as Record<string, string>;
  return labels[type] ?? labels[type.toUpperCase()] ?? type;
}

/** Map a user role enum key to its localized display label. */
export function getUserRoleLabel(role: string): string {
  if (!role) {
    return '';
  }
  const labels = USER_ROLE_LABELS as Record<string, string>;
  return labels[role] ?? labels[role.toUpperCase()] ?? role;
}

/** Options controlling currency amount formatting. */
export interface CurrencyFormatOptions {
  maximumFractionDigits?: number;
  minimumFractionDigits?: number;
  showSign?: boolean;
}

/**
 * Format a numeric amount using Intl.NumberFormat with unit-aware default precision.
 * Falls back to "<number> <CODE>" if an unknown currency code is passed.
 */
export function formatCurrencyAmount(
  value: number,
  currency: string,
  options?: CurrencyFormatOptions,
): string {
  if (!Number.isFinite(value)) {
    return '--';
  }

  const normalizedCurrency = (currency || 'TWD').trim().toUpperCase();
  const defaultDigits = ZERO_DECIMAL_CURRENCIES.has(normalizedCurrency) ? 0 : 2;
  const maxDigits = options?.maximumFractionDigits ?? defaultDigits;
  const minDigits = Math.min(options?.minimumFractionDigits ?? defaultDigits, maxDigits);
  const signDisplay = options?.showSign ? 'exceptZero' : 'auto';
  const safeValue = Object.is(value, -0) ? 0 : value;

  try {
    return new Intl.NumberFormat('zh-TW', {
      style: 'currency',
      currency: normalizedCurrency,
      minimumFractionDigits: minDigits,
      maximumFractionDigits: maxDigits,
      signDisplay,
    }).format(safeValue);
  } catch {
    const formattedNumber = new Intl.NumberFormat('zh-TW', {
      minimumFractionDigits: minDigits,
      maximumFractionDigits: maxDigits,
      signDisplay,
    }).format(safeValue);
    return `${formattedNumber} ${normalizedCurrency}`;
  }
}

/** Format a signed numeric value without currency symbol (e.g. percentages or deltas). */
export function formatSignedNumber(value: number, fractionDigits = 2): string {
  if (!Number.isFinite(value)) {
    return '--';
  }

  const threshold = 0.5 * Math.pow(10, -fractionDigits);
  const normalized = Math.abs(value) < threshold ? 0 : value;

  return new Intl.NumberFormat('zh-TW', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
    signDisplay: 'exceptZero',
  }).format(normalized);
}

/** Return directional polarity marker independent of color. */
export function getPolaritySymbol(value: number): '▲' | '▼' | '' {
  if (!Number.isFinite(value) || value === 0) {
    return '';
  }
  return value > 0 ? '▲' : '▼';
}
