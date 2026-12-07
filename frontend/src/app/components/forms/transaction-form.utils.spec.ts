import { Asset, AssetStatus, AssetType, TransactionType } from '../../core/models/asset.model';
import {
  buildTransactionPayload,
  computeAmountFromPriceAndQty,
  computePriceFromAmountAndQty,
  getTransactionUiConfig,
  isMarketAssetType,
  isPositiveTransactionAction,
  resolveTransactionActionMapping,
} from './transaction-form.utils';

function makeCashAsset(overrides: Partial<Asset> = {}): Asset {
  return {
    id: 10,
    name: 'TWD Bank',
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

describe('transaction-form.utils', () => {
  it('computes UI config labels including pending receivable/payable direction', () => {
    expect(getTransactionUiConfig('BUY', 'NVDA', 'RECEIVABLE')).toEqual({
      title: '買入 - NVDA',
      label: '買入總金額',
      btn: '確認買入',
    });
    expect(getTransactionUiConfig('ADD_ITEM', 'Friends', 'PAYABLE').title).toBe('新增應付帳款');
    expect(getTransactionUiConfig('ADD_ITEM', 'Friends', 'RECEIVABLE').title).toBe('新增應收帳款');
  });

  it('identifies positive actions and market asset types', () => {
    expect(isPositiveTransactionAction('BUY')).toBe(true);
    expect(isPositiveTransactionAction('PAY_BILL')).toBe(true);
    expect(isPositiveTransactionAction('SELL')).toBe(false);

    expect(isMarketAssetType(AssetType.STOCK)).toBe(true);
    expect(isMarketAssetType(AssetType.GOLD)).toBe(true);
    expect(isMarketAssetType(AssetType.CASH)).toBe(false);
  });

  it('handles triangular price/quantity/amount calculations', () => {
    expect(computeAmountFromPriceAndQty(12.345, 3)).toBe(37.04);
    expect(computeAmountFromPriceAndQty(null, 3)).toBeNull();
    expect(computeAmountFromPriceAndQty(10, 0)).toBeNull();

    expect(computePriceFromAmountAndQty(500, 4)).toBe(125);
    expect(computePriceFromAmountAndQty(500, 0)).toBeNull();
  });

  it('maps transaction actions to signed amounts, quantities, and backend types', () => {
    expect(resolveTransactionActionMapping('BUY', 'RECEIVABLE')).toEqual({
      amountSign: -1,
      qtySign: 1,
      backendType: TransactionType.BUY,
    });
    expect(resolveTransactionActionMapping('SELL', 'RECEIVABLE')).toEqual({
      amountSign: 1,
      qtySign: -1,
      backendType: TransactionType.SELL,
    });
    expect(resolveTransactionActionMapping('ADD_EXPENSE', 'RECEIVABLE')).toEqual({
      amountSign: -1,
      qtySign: -1,
      backendType: TransactionType.WITHDRAW,
    });
    expect(resolveTransactionActionMapping('ADD_ITEM', 'PAYABLE')).toEqual({
      amountSign: -1,
      qtySign: -1,
      backendType: TransactionType.WITHDRAW,
    });
  });

  it('builds cross-currency linked payload with implied FX rate and auto-generated note', () => {
    const sources = [makeCashAsset({ id: 10, name: '玉山台幣', currency: 'TWD' })];

    const payload = buildTransactionPayload({
      asset: { id: 5, currency: 'USD' },
      action: 'BUY',
      pendingDirection: 'RECEIVABLE',
      isPositiveAction: true,
      showExchangeRate: false,
      fundingSources: sources,
      formValue: {
        date: '2026-03-10',
        price: 100,
        quantity: 2,
        amount: 200,
        exchange_rate: null,
        source_asset_id: 10,
        source_amount: 6400,
        note: '',
      },
    });

    expect(payload).toEqual({
      asset_id: 5,
      transaction_type: TransactionType.BUY,
      amount: -200,
      quantity_change: 2,
      price_at_transaction: 100,
      transaction_date: '2026-03-10T00:00:00',
      note: '扣款: 玉山台幣',
      exchange_rate: 32,
      source_asset_id: 10,
      source_amount: 6400,
      source_currency: 'TWD',
    });
  });

  it('builds manual FX payload with base-currency source_amount for dual-track accounting', () => {
    const payload = buildTransactionPayload({
      asset: { id: 5, currency: 'USD' },
      action: 'DEPOSIT',
      pendingDirection: 'RECEIVABLE',
      isPositiveAction: true,
      showExchangeRate: true,
      fundingSources: [],
      formValue: {
        date: '2026-03-10',
        price: null,
        quantity: null,
        amount: 500,
        exchange_rate: 31.5,
        source_asset_id: null,
        source_amount: null,
        note: 'Wire',
      },
    });

    expect(payload.exchange_rate).toBe(31.5);
    expect(payload.source_amount).toBe(15750);
    expect(payload.source_asset_id).toBeNull();
  });

  it('leaves exchange_rate undefined when foreign FX rate is unknown instead of falling back to 1.0', () => {
    const payload = buildTransactionPayload({
      asset: { id: 5, currency: 'USD' },
      action: 'DEPOSIT',
      pendingDirection: 'RECEIVABLE',
      isPositiveAction: true,
      showExchangeRate: true,
      referenceRate: null,
      baseCurrency: 'TWD',
      fundingSources: [],
      formValue: {
        date: '2026-03-10',
        price: null,
        quantity: null,
        amount: 500,
        exchange_rate: null,
        source_asset_id: null,
        source_amount: null,
        note: 'Wire',
      },
    });

    expect(payload.exchange_rate).toBeUndefined();
    expect(payload.source_amount).toBeUndefined();
  });

  it('forwards referenceRate when selling foreign asset into same-currency foreign cash account', () => {
    const usdCash = makeCashAsset({ id: 12, name: 'USD Cash', currency: 'USD', quantity: 0, average_cost: 0 });

    const withRefRate = buildTransactionPayload({
      asset: { id: 5, currency: 'USD' },
      action: 'SELL',
      pendingDirection: 'RECEIVABLE',
      isPositiveAction: false,
      showExchangeRate: false,
      referenceRate: 32.5,
      baseCurrency: 'TWD',
      fundingSources: [usdCash],
      formValue: {
        date: '2026-03-10',
        price: 150,
        quantity: 2,
        amount: 300,
        exchange_rate: null,
        source_asset_id: 12,
        source_amount: 300,
        note: '',
      },
    });
    expect(withRefRate.exchange_rate).toBe(32.5);

    const withoutRefRate = buildTransactionPayload({
      asset: { id: 5, currency: 'USD' },
      action: 'SELL',
      pendingDirection: 'RECEIVABLE',
      isPositiveAction: false,
      showExchangeRate: false,
      referenceRate: null,
      baseCurrency: 'TWD',
      fundingSources: [usdCash],
      formValue: {
        date: '2026-03-10',
        price: 150,
        quantity: 2,
        amount: 300,
        exchange_rate: null,
        source_asset_id: 12,
        source_amount: 0,
        note: '',
      },
    });
    expect(withoutRefRate.amount).toBe(0);
    expect(withoutRefRate.exchange_rate).toBeUndefined();
  });
});
