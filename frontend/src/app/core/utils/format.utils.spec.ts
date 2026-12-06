import { AssetType } from '../models/asset.model';
import { UserRole } from '../models/user.model';
import {
  ASSET_TYPE_LABELS,
  USER_ROLE_LABELS,
  formatCurrencyAmount,
  formatSignedNumber,
  getAssetTypeLabel,
  getPolaritySymbol,
  getUserRoleLabel,
} from './format.utils';

describe('format.utils', () => {
  describe('getAssetTypeLabel', () => {
    it('translates all defined AssetType enum values into Traditional Chinese', () => {
      expect(getAssetTypeLabel(AssetType.STOCK)).toBe('股票');
      expect(getAssetTypeLabel(AssetType.CASH)).toBe('現金');
      expect(getAssetTypeLabel(AssetType.CRYPTO)).toBe('加密貨幣');
      expect(getAssetTypeLabel(AssetType.GOLD)).toBe('黃金');
      expect(getAssetTypeLabel(AssetType.LIABILITY)).toBe('負債');
      expect(getAssetTypeLabel(AssetType.CREDIT_CARD)).toBe('信用卡');
      expect(getAssetTypeLabel(AssetType.PENDING)).toBe('待結清');
      expect(Object.keys(ASSET_TYPE_LABELS).length).toBe(7);
    });

    it('normalizes lowercase type keys and preserves unknown values safely', () => {
      expect(getAssetTypeLabel('stock')).toBe('股票');
      expect(getAssetTypeLabel('UNKNOWN_TYPE')).toBe('UNKNOWN_TYPE');
      expect(getAssetTypeLabel('')).toBe('');
    });
  });

  describe('getUserRoleLabel', () => {
    it('translates all defined UserRole enum values into Traditional Chinese', () => {
      expect(getUserRoleLabel(UserRole.OWNER)).toBe('擁有者');
      expect(getUserRoleLabel(UserRole.ADMIN)).toBe('管理員');
      expect(getUserRoleLabel(UserRole.FRIEND)).toBe('小G之友');
      expect(getUserRoleLabel(UserRole.PAID)).toBe('進階會員');
      expect(getUserRoleLabel(UserRole.USER)).toBe('一般會員');
      expect(Object.keys(USER_ROLE_LABELS).length).toBe(5);
    });

    it('normalizes lowercase role keys and preserves unknown values safely', () => {
      expect(getUserRoleLabel('admin')).toBe('管理員');
      expect(getUserRoleLabel('GUEST')).toBe('GUEST');
      expect(getUserRoleLabel('')).toBe('');
    });
  });

  describe('formatCurrencyAmount', () => {
    it('formats zero-decimal currencies (TWD, JPY, KRW) with 0 fraction digits by default', () => {
      expect(formatCurrencyAmount(12500.6, 'TWD')).toBe('$12,501');
      expect(formatCurrencyAmount(9800, 'JPY')).toBe('¥9,800');
      expect(formatCurrencyAmount(50000, 'KRW')).toMatch(/^[₩￦]50,000$/);
    });

    it('formats USD and EUR with 2 fraction digits by default', () => {
      expect(formatCurrencyAmount(1234.5, 'USD')).toBe('US$1,234.50');
      expect(formatCurrencyAmount(1234.567, 'EUR')).toBe('€1,234.57');
    });

    it('respects explicit fraction digits and showSign options', () => {
      expect(formatCurrencyAmount(1500, 'TWD', { showSign: true })).toBe('+$1,500');
      expect(formatCurrencyAmount(-1500, 'TWD', { showSign: true })).toBe('-$1,500');
      expect(formatCurrencyAmount(0, 'TWD', { showSign: true })).toBe('$0');
      expect(
        formatCurrencyAmount(12.3456, 'USD', { minimumFractionDigits: 4, maximumFractionDigits: 4 }),
      ).toBe('US$12.3456');
    });

    it('handles non-finite numbers and non-ISO currency codes gracefully', () => {
      expect(formatCurrencyAmount(Number.NaN, 'TWD')).toBe('--');
      expect(formatCurrencyAmount(Number.POSITIVE_INFINITY, 'USD')).toBe('--');
      expect(formatCurrencyAmount(1.5, 'USDT', { maximumFractionDigits: 2 })).toBe('1.50 USDT');
    });
  });

  describe('formatSignedNumber', () => {
    it('adds explicit + / - signs and keeps zero unsigned', () => {
      expect(formatSignedNumber(12.345)).toBe('+12.35');
      expect(formatSignedNumber(-3.4)).toBe('-3.40');
      expect(formatSignedNumber(0)).toBe('0.00');
      expect(formatSignedNumber(-0.0001, 2)).toBe('0.00');
      expect(formatSignedNumber(5, 0)).toBe('+5');
      expect(formatSignedNumber(Number.NaN)).toBe('--');
    });
  });

  describe('getPolaritySymbol', () => {
    it('returns directional symbols for positive, negative, zero, and non-finite inputs', () => {
      expect(getPolaritySymbol(0.01)).toBe('▲');
      expect(getPolaritySymbol(-0.01)).toBe('▼');
      expect(getPolaritySymbol(0)).toBe('');
      expect(getPolaritySymbol(-0)).toBe('');
      expect(getPolaritySymbol(Number.NaN)).toBe('');
    });
  });
});
