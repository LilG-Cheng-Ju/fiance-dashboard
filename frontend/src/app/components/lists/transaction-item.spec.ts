import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AssetType, TransactionType } from '../../core/models/asset.model';
import { Transaction } from '../../core/models/transaction.model';
import { TransactionItemComponent } from './transaction-item';

function makeTransaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 1,
    asset_id: 10,
    transaction_type: TransactionType.BUY,
    amount: -10000,
    quantity_change: 5,
    balance_after: 5,
    exchange_rate: 1,
    transaction_date: '2026-04-01T10:00:00Z',
    note: '測試交易',
    ...overrides,
  };
}

describe('TransactionItemComponent', () => {
  function renderItem(params: {
    assetType: AssetType;
    symbol?: string | null;
    unit?: string | null;
  }): ComponentFixture<TransactionItemComponent> {
    TestBed.configureTestingModule({
      imports: [TransactionItemComponent],
    });
    const fixture = TestBed.createComponent(TransactionItemComponent);
    fixture.componentRef.setInput('transaction', makeTransaction());
    fixture.componentRef.setInput('currency', 'TWD');
    fixture.componentRef.setInput('assetType', params.assetType);
    if (params.symbol !== undefined) {
      fixture.componentRef.setInput('symbol', params.symbol);
    }
    if (params.unit !== undefined) {
      fixture.componentRef.setInput('unit', params.unit);
    }
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('renders 股 as the quantity unit for STOCK assets and never renders 單位', () => {
    const fixture = renderItem({ assetType: AssetType.STOCK, symbol: '2330.TW' });
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('.unit')?.textContent?.trim()).toBe('股');
    expect(host.textContent).not.toContain('單位');
  });

  it('renders 公克 by default or gram units and 盎司 for oz in GOLD assets', () => {
    const defaultFixture = renderItem({ assetType: AssetType.GOLD });
    const defaultHost = defaultFixture.nativeElement as HTMLElement;
    expect(defaultHost.querySelector('.unit')?.textContent?.trim()).toBe('公克');
    expect(defaultHost.textContent).not.toContain('單位');
    TestBed.resetTestingModule();

    const gramFixture = renderItem({ assetType: AssetType.GOLD, unit: 'grams' });
    const gramHost = gramFixture.nativeElement as HTMLElement;
    expect(gramHost.querySelector('.unit')?.textContent?.trim()).toBe('公克');
    expect(gramHost.textContent).not.toContain('單位');
    TestBed.resetTestingModule();

    const ozFixture = renderItem({ assetType: AssetType.GOLD, unit: 'oz' });
    const ozHost = ozFixture.nativeElement as HTMLElement;
    expect(ozHost.querySelector('.unit')?.textContent?.trim()).toBe('盎司');
    expect(ozHost.textContent).not.toContain('單位');
  });

  it('renders base ticker for CRYPTO assets and omits .unit when symbol is empty', () => {
    const btcFixture = renderItem({ assetType: AssetType.CRYPTO, symbol: 'BTC-USD' });
    const btcHost = btcFixture.nativeElement as HTMLElement;
    expect(btcHost.querySelector('.unit')?.textContent?.trim()).toBe('BTC');
    expect(btcHost.textContent).not.toContain('單位');
    TestBed.resetTestingModule();

    const emptyFixture = renderItem({ assetType: AssetType.CRYPTO, symbol: '' });
    const emptyHost = emptyFixture.nativeElement as HTMLElement;
    expect(emptyHost.querySelector('.unit')).toBeNull();
    expect(emptyHost.textContent).not.toContain('單位');
  });
});
