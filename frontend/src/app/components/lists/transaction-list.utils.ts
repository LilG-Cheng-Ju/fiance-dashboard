import { AssetType, TransactionType } from '../../core/models/asset.model';
import { Transaction } from '../../core/models/transaction.model';
import { getTransactionTypeLabel } from '../forms/transaction-form.utils';

export type TransactionTypeFilter = TransactionType | 'ALL';

export interface TransactionTypeOption {
  readonly value: TransactionTypeFilter;
  readonly label: string;
  readonly count: number;
}

export interface TransactionMonthGroup {
  readonly monthKey: string;
  readonly monthLabel: string;
  readonly count: number;
  readonly transactions: readonly Transaction[];
}

const ORDERED_TRANSACTION_TYPES: readonly TransactionType[] = [
  TransactionType.BUY,
  TransactionType.SELL,
  TransactionType.DIVIDEND,
  TransactionType.DEPOSIT,
  TransactionType.WITHDRAW,
  TransactionType.TRANSFER_IN,
  TransactionType.TRANSFER_OUT,
  TransactionType.INTEREST,
  TransactionType.ADJUSTMENT,
  TransactionType.INITIAL,
];

const YEAR_MONTH_RE = /^(\d{4})-(\d{2})/;

/** Builds type filter chip options ordered consistently and limited to present types. */
export function extractTransactionTypeOptions(
  transactions: readonly Transaction[],
  assetType: AssetType,
): TransactionTypeOption[] {
  const counts = new Map<TransactionType, number>();
  for (const tx of transactions) {
    counts.set(tx.transaction_type, (counts.get(tx.transaction_type) ?? 0) + 1);
  }

  const options: TransactionTypeOption[] = [
    {
      value: 'ALL',
      label: '全部',
      count: transactions.length,
    },
  ];

  const seen = new Set<TransactionType>();
  for (const type of ORDERED_TRANSACTION_TYPES) {
    const count = counts.get(type);
    if (count) {
      seen.add(type);
      options.push({
        value: type,
        label: getTransactionTypeLabel(type, assetType),
        count,
      });
    }
  }

  // Include any unexpected backend transaction types deterministically at the end.
  for (const [type, count] of counts.entries()) {
    if (!seen.has(type)) {
      options.push({
        value: type,
        label: getTransactionTypeLabel(type, assetType),
        count,
      });
    }
  }

  return options;
}

/** Filters transactions by selected type and case-insensitive keyword across ledger fields. */
export function filterTransactions(
  transactions: readonly Transaction[],
  assetType: AssetType,
  selectedType: TransactionTypeFilter,
  rawQuery: string,
): Transaction[] {
  const query = rawQuery.trim().toLowerCase();

  return transactions.filter((tx) => {
    if (selectedType !== 'ALL' && tx.transaction_type !== selectedType) {
      return false;
    }

    if (!query) {
      return true;
    }

    const typeLabel = getTransactionTypeLabel(tx.transaction_type, assetType).toLowerCase();
    const note = (tx.note ?? '').toLowerCase();
    const date = (tx.transaction_date ?? '').slice(0, 10).toLowerCase();
    const sourceCurrency = (tx.source_currency ?? '').toLowerCase();
    const amountText = String(Math.abs(tx.amount));
    const quantityText = String(Math.abs(tx.quantity_change));

    return (
      note.includes(query) ||
      typeLabel.includes(query) ||
      date.includes(query) ||
      sourceCurrency.includes(query) ||
      amountText.includes(query) ||
      quantityText.includes(query)
    );
  });
}

/** Groups transactions by YYYY-MM month key sorted descending, keeping malformed dates last. */
export function groupTransactionsByMonth(
  transactions: readonly Transaction[],
): TransactionMonthGroup[] {
  const grouped = new Map<string, { label: string; items: Transaction[] }>();

  for (const tx of transactions) {
    const match = YEAR_MONTH_RE.exec(tx.transaction_date ?? '');
    const monthKey = match ? `${match[1]}-${match[2]}` : 'UNKNOWN';
    const monthLabel = match ? `${match[1]} 年 ${Number(match[2])} 月` : '未知日期';

    const existing = grouped.get(monthKey);
    if (existing) {
      existing.items.push(tx);
    } else {
      grouped.set(monthKey, { label: monthLabel, items: [tx] });
    }
  }

  return Array.from(grouped.entries())
    .sort(([keyA], [keyB]) => {
      if (keyA === keyB) return 0;
      if (keyA === 'UNKNOWN') return 1;
      if (keyB === 'UNKNOWN') return -1;
      return keyB.localeCompare(keyA);
    })
    .map(([monthKey, entry]) => ({
      monthKey,
      monthLabel: entry.label,
      count: entry.items.length,
      transactions: entry.items,
    }));
}
