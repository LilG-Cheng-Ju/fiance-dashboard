import { AssetType, TransactionType } from '../../core/models/asset.model';
import { Transaction } from '../../core/models/transaction.model';
import {
  extractTransactionTypeOptions,
  filterTransactions,
  groupTransactionsByMonth,
} from './transaction-list.utils';

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 1,
    asset_id: 10,
    transaction_type: TransactionType.DEPOSIT,
    amount: 1000,
    quantity_change: 1000,
    balance_after: 1000,
    exchange_rate: 1,
    transaction_date: '2026-12-01T00:00:00',
    ...overrides,
  };
}

describe('transaction-list.utils', () => {
  describe('groupTransactionsByMonth', () => {
    it('groups transactions descending by YYYY-MM with localized headers and counts', () => {
      const txs = [
        makeTx({ id: 1, transaction_date: '2026-10-05T10:00:00' }),
        makeTx({ id: 2, transaction_date: '2026-12-06T12:30:00' }),
        makeTx({ id: 3, transaction_date: '2026-12-02T09:15:00' }),
        makeTx({ id: 4, transaction_date: 'invalid-date' }),
      ];

      const groups = groupTransactionsByMonth(txs);

      expect(groups.map((g) => g.monthKey)).toEqual(['2026-12', '2026-10', 'UNKNOWN']);
      expect(groups[0]).toEqual({
        monthKey: '2026-12',
        monthLabel: '2026 年 12 月',
        count: 2,
        transactions: [txs[1], txs[2]],
      });
      expect(groups[1].monthLabel).toBe('2026 年 10 月');
      expect(groups[1].count).toBe(1);
      expect(groups[2].monthLabel).toBe('未知日期');
    });

    it('returns empty array when no transactions exist', () => {
      expect(groupTransactionsByMonth([])).toEqual([]);
    });
  });

  describe('extractTransactionTypeOptions', () => {
    it('includes ALL plus only present transaction types using asset-aware labels', () => {
      const txs = [
        makeTx({ id: 1, transaction_type: TransactionType.WITHDRAW }),
        makeTx({ id: 2, transaction_type: TransactionType.WITHDRAW }),
        makeTx({ id: 3, transaction_type: TransactionType.DEPOSIT }),
      ];

      expect(extractTransactionTypeOptions(txs, AssetType.CREDIT_CARD)).toEqual([
        { value: 'ALL', label: '全部', count: 3 },
        { value: TransactionType.DEPOSIT, label: '繳款', count: 1 },
        { value: TransactionType.WITHDRAW, label: '消費', count: 2 },
      ]);
    });
  });

  describe('filterTransactions', () => {
    const txs = [
      makeTx({
        id: 1,
        transaction_type: TransactionType.BUY,
        amount: -32500,
        quantity_change: 100,
        note: '定期定額台積電',
        source_currency: 'TWD',
        transaction_date: '2026-12-05T00:00:00',
      }),
      makeTx({
        id: 2,
        transaction_type: TransactionType.DIVIDEND,
        amount: 450,
        quantity_change: 0,
        note: '季度配息',
        source_currency: 'USD',
        transaction_date: '2026-11-20T00:00:00',
      }),
      makeTx({
        id: 3,
        transaction_type: TransactionType.SELL,
        amount: 12000,
        quantity_change: -20,
        note: '部分獲利了結',
        transaction_date: '2026-10-11T00:00:00',
      }),
    ];

    it('matches note, localized type label, date, currency, and amounts case-insensitively', () => {
      expect(filterTransactions(txs, AssetType.STOCK, 'ALL', '  台積電 ').map((t) => t.id)).toEqual([
        1,
      ]);
      expect(filterTransactions(txs, AssetType.STOCK, 'ALL', '股息').map((t) => t.id)).toEqual([2]);
      expect(filterTransactions(txs, AssetType.STOCK, 'ALL', '2026-10-11').map((t) => t.id)).toEqual(
        [3],
      );
      expect(filterTransactions(txs, AssetType.STOCK, 'ALL', 'usd').map((t) => t.id)).toEqual([2]);
      expect(filterTransactions(txs, AssetType.STOCK, 'ALL', '32500').map((t) => t.id)).toEqual([1]);
    });

    it('combines type filter and keyword search and returns empty when none match', () => {
      expect(
        filterTransactions(txs, AssetType.STOCK, TransactionType.SELL, '獲利').map((t) => t.id),
      ).toEqual([3]);
      expect(filterTransactions(txs, AssetType.STOCK, TransactionType.BUY, '配息')).toEqual([]);
    });
  });
});
