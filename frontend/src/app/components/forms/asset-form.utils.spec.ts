import { Asset, AssetStatus, AssetType } from '../../core/models/asset.model';
import {
  buildMarketAssetPayload,
  buildSimpleAssetPayload,
  getCurrencyForStockRegion,
  getSimpleAssetFormConfig,
  isMarketCurrencyLocked,
  parseNormalizedNumber,
  validateNumericField,
} from './asset-form.utils';

function makeCashAsset(overrides: Partial<Asset> = {}): Asset {
  return {
    id: 1,
    name: 'Cash Account',
    asset_type: AssetType.CASH,
    status: AssetStatus.ACTIVE,
    currency: 'TWD',
    quantity: 100000,
    average_cost: 1,
    book_value: 100000,
    include_in_net_worth: true,
    ...overrides,
  };
}

describe('asset-form.utils', () => {
  it('normalizes whitespace and grouping commas in numeric input', () => {
    expect(parseNormalizedNumber(' 1,234.50 ')).toEqual({
      empty: false,
      valid: true,
      value: 1234.5,
    });
    expect(parseNormalizedNumber('   ')).toEqual({
      empty: true,
      valid: true,
      value: null,
    });
    expect(parseNormalizedNumber('120abc')).toEqual({
      empty: false,
      valid: false,
      value: null,
    });
  });

  it('validates numeric fields against required and bound constraints', () => {
    expect(validateNumericField('', { required: true, label: '金額' })).toBe('請輸入金額');
    expect(validateNumericField('', { required: false, label: '單價' })).toBeNull();
    expect(validateNumericField('0', { min: 0, minExclusive: true, label: '數量' })).toBe(
      '數量必須大於 0',
    );
    expect(validateNumericField('1,500', { required: true, min: 0, label: '金額' })).toBeNull();
  });

  it('resolves stock region currencies and lock states', () => {
    expect(getCurrencyForStockRegion('TW')).toBe('TWD');
    expect(getCurrencyForStockRegion('FUND_TW')).toBe('TWD');
    expect(getCurrencyForStockRegion('US')).toBe('USD');
    expect(getCurrencyForStockRegion('JP')).toBe('JPY');
    expect(getCurrencyForStockRegion('FUND_GLOBAL')).toBeNull();

    expect(isMarketCurrencyLocked('GOLD')).toBe(true);
    expect(isMarketCurrencyLocked('STOCK', 'US')).toBe(true);
    expect(isMarketCurrencyLocked('STOCK', 'FUND_GLOBAL')).toBe(false);
    expect(isMarketCurrencyLocked('CRYPTO')).toBe(false);
  });

  it('builds simple asset config including pending payable/receivable toggle', () => {
    expect(getSimpleAssetFormConfig('CREDIT_CARD', 'RECEIVABLE').isLiability).toBe(true);

    const payable = getSimpleAssetFormConfig('PENDING', 'PAYABLE');
    expect(payable.amountLabel).toBe('待支付金額');
    expect(payable.isLiability).toBe(true);
  });

  it('builds market asset payload with same-currency source average cost rate', () => {
    const usdBank = makeCashAsset({ id: 9, currency: 'USD', average_cost: 30.5 });

    const payload = buildMarketAssetPayload(
      AssetType.STOCK,
      {
        name: 'Apple',
        symbol: 'AAPL',
        region: 'US',
        currency: 'USD',
        gold_unit: 'gram',
        price: 200,
        quantity: 5,
        total_native_cost: 1000,
        source_asset_id: 9,
        source_amount: 1005,
        date: '2026-03-11',
        include_in_net_worth: true,
        note: 'With fee',
      },
      [usdBank],
    );

    expect(payload.initial_total_cost).toBe(1005);
    expect(payload.exchange_rate).toBe(30.5);
    expect(payload.source_currency).toBe('USD');
    expect(payload.meta_data).toEqual({ note: 'With fee', region: 'US' });
  });

  it('builds gold asset payload with unit metadata and empty symbol normalized to null', () => {
    const payload = buildMarketAssetPayload(
      AssetType.GOLD,
      {
        name: 'Gold Passbook',
        symbol: '',
        region: 'TW',
        currency: 'TWD',
        gold_unit: 'gram',
        price: 3000,
        quantity: 2,
        total_native_cost: 6000,
        source_asset_id: null,
        source_amount: null,
        date: '2026-03-11',
        include_in_net_worth: true,
        note: '',
      },
      [],
    );

    expect(payload.symbol).toBeNull();
    expect(payload.meta_data).toEqual({ note: '', unit: 'gram' });
  });

  it('builds simple liability payload with negative initial values', () => {
    const payload = buildSimpleAssetPayload(
      AssetType.LIABILITY,
      {
        name: 'Mortgage',
        currency: 'TWD',
        amount: 500000,
        exchange_rate: 1.0,
        date: '2026-03-11',
        include_in_net_worth: true,
        note: 'Home loan',
        source_asset_id: null,
        source_amount: null,
      },
      true,
      'TWD',
      null,
      {},
      [],
    );

    expect(payload.initial_quantity).toBe(-500000);
    expect(payload.initial_total_cost).toBe(-500000);
    expect(payload.exchange_rate).toBe(1.0);
  });

  it('builds foreign simple asset payload from reference rate when manual input is absent', () => {
    const payload = buildSimpleAssetPayload(
      AssetType.CASH,
      {
        name: 'USD Savings',
        currency: 'USD',
        amount: 1000,
        exchange_rate: null,
        date: '2026-03-11',
        include_in_net_worth: true,
        note: '',
        source_asset_id: null,
        source_amount: null,
      },
      false,
      'TWD',
      32.2,
      { 'USD-TWD': 32.2 },
      [],
    );

    expect(payload.exchange_rate).toBe(32.2);
    expect(payload.initial_total_cost).toBeCloseTo(32200, 6);
  });
});
