import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AssetStatus, AssetType, AssetView, TransactionType } from '../../core/models/asset.model';
import { Transaction } from '../../core/models/transaction.model';
import { TransactionCollectionComponent } from './transaction-collection';

function makeAsset(overrides: Partial<AssetView> = {}): AssetView {
  return {
    id: 1,
    name: 'TSMC',
    asset_type: AssetType.STOCK,
    status: AssetStatus.ACTIVE,
    currency: 'TWD',
    quantity: 10,
    book_value: 5000,
    average_cost: 500,
    include_in_net_worth: true,
    marketPrice: 600,
    nativeMarketValue: 6000,
    baseMarketValue: 6000,
    displayCurrency: 'TWD',
    displayAmount: 6000,
    exchangeRate: 1,
    unrealizedPnl: 1000,
    returnRate: 20,
    ...overrides,
  };
}

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 1,
    asset_id: 1,
    transaction_type: TransactionType.BUY,
    amount: -1000,
    quantity_change: 2,
    balance_after: 5000,
    exchange_rate: 1,
    transaction_date: '2026-11-20T08:00:00Z',
    note: '定期定額',
    ...overrides,
  };
}

describe('TransactionCollectionComponent', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('renders skeleton loading, empty state CTA, and month-grouped ledger rows', () => {
    TestBed.configureTestingModule({ imports: [TransactionCollectionComponent] });
    const fixture = TestBed.createComponent(TransactionCollectionComponent);

    fixture.componentRef.setInput('asset', makeAsset());
    fixture.componentRef.setInput('transactions', []);
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.skeleton-list[aria-busy="true"]')).toBeTruthy();

    fixture.componentRef.setInput('loading', false);
    fixture.detectChanges();
    expect(host.querySelector('.empty-title')?.textContent?.trim()).toBe('尚無交易紀錄');

    const emitted: string[] = [];
    fixture.componentInstance.actionSelected.subscribe((action) => emitted.push(action));
    host.querySelector<HTMLButtonElement>('.ledger-empty .btn-primary')?.click();
    expect(emitted).toEqual(['BUY']);

    fixture.componentRef.setInput('transactions', [
      makeTx({ id: 1, transaction_type: TransactionType.BUY, transaction_date: '2026-11-20T08:00:00Z', note: '加碼' }),
      makeTx({ id: 2, transaction_type: TransactionType.SELL, amount: 800, quantity_change: -1, transaction_date: '2026-10-15T08:00:00Z', note: '獲利了結' }),
    ]);
    fixture.detectChanges();

    expect(host.querySelectorAll('.month-group').length).toBe(2);
    expect(host.querySelectorAll('app-transaction-item').length).toBe(2);
  });

  it('filters by type chip and defers search filtering while IME is composing', () => {
    TestBed.configureTestingModule({ imports: [TransactionCollectionComponent] });
    const fixture = TestBed.createComponent(TransactionCollectionComponent);

    fixture.componentRef.setInput('asset', makeAsset());
    fixture.componentRef.setInput('transactions', [
      makeTx({ id: 1, transaction_type: TransactionType.BUY, note: '台積電加碼' }),
      makeTx({ id: 2, transaction_type: TransactionType.SELL, amount: 1200, quantity_change: -2, note: '部分獲利' }),
    ]);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const sellChip = Array.from(host.querySelectorAll<HTMLButtonElement>('.filter-chip')).find((btn) =>
      btn.textContent?.includes('賣出'),
    );
    expect(sellChip).toBeDefined();
    sellChip?.click();
    fixture.detectChanges();
    expect(host.querySelectorAll('app-transaction-item').length).toBe(1);

    // Reset back to ALL and test IME composition guard.
    const allChip = host.querySelector<HTMLButtonElement>('.filter-chip');
    allChip?.click();
    fixture.detectChanges();

    const searchInput = host.querySelector<HTMLInputElement>('#tx-search-input')!;
    searchInput.dispatchEvent(new CompositionEvent('compositionstart'));
    searchInput.value = '獲利';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(host.querySelectorAll('app-transaction-item').length).toBe(2);

    searchInput.dispatchEvent(new CompositionEvent('compositionend', { data: '獲利' }));
    fixture.detectChanges();
    expect(host.querySelectorAll('app-transaction-item').length).toBe(1);
  });
});
