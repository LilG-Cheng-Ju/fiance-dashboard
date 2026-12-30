import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Asset, AssetStatus, AssetType, AssetView, TransactionType } from '../../core/models/asset.model';
import { Transaction, TransactionCreate } from '../../core/models/transaction.model';
import { ModalService } from '../../core/services/modal.service';
import { ToastService } from '../../core/services/toast.service';
import { AssetStore } from '../../core/store/asset.store';
import { RateStore } from '../../core/store/exchange-rate.store';
import { TransactionStore } from '../../core/store/transaction.store';
import { SettleModalComponent, SettleModalData } from './settle-modal';

function makeCashAsset(overrides: Partial<Asset> = {}): Asset {
  return {
    id: 10,
    name: 'TWD Wallet',
    asset_type: AssetType.CASH,
    status: AssetStatus.ACTIVE,
    currency: 'TWD',
    quantity: 50000,
    average_cost: 1,
    book_value: 50000,
    include_in_net_worth: true,
    ...overrides,
  };
}

function makePendingAsset(overrides: Partial<AssetView> = {}): AssetView {
  return {
    id: 99,
    name: '代墊款項',
    asset_type: AssetType.PENDING,
    status: AssetStatus.ACTIVE,
    currency: 'TWD',
    quantity: 1000,
    average_cost: 1,
    book_value: 1000,
    include_in_net_worth: true,
    marketPrice: 0,
    nativeMarketValue: 1000,
    baseMarketValue: 1000,
    displayCurrency: 'TWD',
    displayAmount: 1000,
    unrealizedPnl: 0,
    returnRate: 0,
    exchangeRate: 1,
    ...overrides,
  };
}

function makePendingTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 501,
    asset_id: 99,
    transaction_type: TransactionType.DEPOSIT,
    amount: 1000,
    quantity_change: 1000,
    balance_after: 1000,
    exchange_rate: 1,
    note: 'Dinner split',
    transaction_date: '2026-12-20T00:00:00Z',
    ...overrides,
  };
}

describe('SettleModalComponent', () => {
  let cashAssetsSignal: ReturnType<typeof signal<Asset[]>>;
  let rateMapSignal: ReturnType<typeof signal<Record<string, number>>>;
  let rateLoadingSignal: ReturnType<typeof signal<boolean>>;
  let modalServiceMock: { close: ReturnType<typeof vi.fn> };
  let toastServiceMock: { error: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };
  let transactionStoreMock: {
    addTransaction: ReturnType<typeof vi.fn>;
    deleteTransaction: ReturnType<typeof vi.fn>;
  };
  let rateStoreMock: {
    rateMap: typeof rateMapSignal;
    isLoading: typeof rateLoadingSignal;
    loadRate: ReturnType<typeof vi.fn>;
  };

  function setup(data: SettleModalData) {
    TestBed.configureTestingModule({
      imports: [SettleModalComponent],
      providers: [
        { provide: ModalService, useValue: modalServiceMock },
        { provide: ToastService, useValue: toastServiceMock },
        {
          provide: AssetStore,
          useValue: {
            cashAssets: cashAssetsSignal,
          },
        },
        { provide: TransactionStore, useValue: transactionStoreMock },
        { provide: RateStore, useValue: rateStoreMock },
      ],
    });

    const fixture = TestBed.createComponent(SettleModalComponent);
    fixture.componentRef.setInput('data', data);
    fixture.detectChanges();
    return fixture;
  }

  function selectTarget(fixture: ReturnType<typeof setup>, targetId: string): void {
    const selectEl = fixture.nativeElement.querySelector(
      '#settle-target-select',
    ) as HTMLSelectElement;
    selectEl.value = targetId;
    selectEl.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  beforeEach(() => {
    cashAssetsSignal = signal<Asset[]>([
      makeCashAsset({ id: 10, name: 'TWD Bank', currency: 'TWD' }),
      makeCashAsset({ id: 20, name: 'USD Bank', currency: 'USD', average_cost: 31 }),
    ]);
    rateMapSignal = signal<Record<string, number>>({});
    rateLoadingSignal = signal(false);

    modalServiceMock = { close: vi.fn() };
    toastServiceMock = { error: vi.fn(), info: vi.fn() };
    transactionStoreMock = {
      addTransaction: vi.fn().mockResolvedValue(makePendingTx({ id: 700 })),
      deleteTransaction: vi.fn().mockResolvedValue(true),
    };
    rateStoreMock = {
      rateMap: rateMapSignal,
      isLoading: rateLoadingSignal,
      loadRate: vi.fn(),
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('settles a TWD receivable into a TWD cash account with exchange_rate 1.0 and deletes pending tx', async () => {
    const fixture = setup({
      asset: makePendingAsset({ currency: 'TWD' }),
      transaction: makePendingTx({ id: 501, amount: 1500, note: 'Lunch' }),
    });

    expect(fixture.componentInstance.availableTargets().map((a) => a.id)).toEqual([10]);
    expect(rateStoreMock.loadRate).not.toHaveBeenCalled();

    selectTarget(fixture, '10');
    await fixture.componentInstance.submitSettlement();

    expect(transactionStoreMock.addTransaction).toHaveBeenCalledTimes(1);
    const payload = transactionStoreMock.addTransaction.mock.calls[0][0] as TransactionCreate;
    expect(payload).toMatchObject({
      asset_id: 10,
      transaction_type: TransactionType.DEPOSIT,
      amount: 1500,
      exchange_rate: 1.0,
      note: '結清: 代墊款項 - Lunch',
    });
    expect(payload.source_amount).toBeUndefined();
    expect(transactionStoreMock.deleteTransaction).toHaveBeenCalledWith(501);
    expect(modalServiceMock.close).toHaveBeenCalledTimes(1);
  });

  it('settles a foreign USD receivable with canonical USD->TWD rate, source_amount, and source_currency', async () => {
    rateMapSignal.set({ 'USD-TWD': 32.5 });
    const fixture = setup({
      asset: makePendingAsset({
        currency: 'USD',
        displayCurrency: 'USD',
        name: '美金代墊',
      }),
      transaction: makePendingTx({ id: 601, amount: 100, note: 'Hotel' }),
    });

    expect(rateStoreMock.loadRate).toHaveBeenCalledWith({ fromCurr: 'USD', toCurr: 'TWD' });
    expect(fixture.componentInstance.availableTargets().map((a) => a.id)).toEqual([20]);

    selectTarget(fixture, '20');
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.fx-info-box')?.textContent).toContain('32.50');
    expect(host.querySelector('.fx-info-box')?.textContent).toContain('3,250');

    await fixture.componentInstance.submitSettlement();

    expect(transactionStoreMock.addTransaction).toHaveBeenCalledTimes(1);
    const payload = transactionStoreMock.addTransaction.mock.calls[0][0] as TransactionCreate;
    expect(payload).toMatchObject({
      asset_id: 20,
      transaction_type: TransactionType.DEPOSIT,
      amount: 100,
      exchange_rate: 32.5,
      source_amount: 3250,
      source_currency: 'TWD',
      note: '結清: 美金代墊 - Hotel',
    });
    expect(transactionStoreMock.deleteTransaction).toHaveBeenCalledWith(601);
    expect(modalServiceMock.close).toHaveBeenCalledTimes(1);
  });

  it('settles a foreign USD payable (OUTFLOW) via WITHDRAW without polluting average_cost', async () => {
    rateMapSignal.set({});
    const fixture = setup({
      asset: makePendingAsset({ currency: 'USD', name: '美金應付' }),
      transaction: makePendingTx({ id: 602, amount: -80, note: 'Ticket' }),
    });

    selectTarget(fixture, '20');
    await fixture.componentInstance.submitSettlement();

    expect(transactionStoreMock.addTransaction).toHaveBeenCalledTimes(1);
    const payload = transactionStoreMock.addTransaction.mock.calls[0][0] as TransactionCreate;
    expect(payload).toMatchObject({
      asset_id: 20,
      transaction_type: TransactionType.WITHDRAW,
      amount: -80,
    });
    expect(payload.source_amount).toBeUndefined();
    expect(transactionStoreMock.deleteTransaction).toHaveBeenCalledWith(602);
    expect(modalServiceMock.close).toHaveBeenCalledTimes(1);
  });

  it('deletes pending transaction standalone without creating cash transaction even when foreign FX is missing', async () => {
    rateMapSignal.set({});
    const fixture = setup({
      asset: makePendingAsset({ currency: 'USD', name: '美金代墊' }),
      transaction: makePendingTx({ id: 603, amount: 250 }),
    });

    // Default selection is '' (standalone delete).
    await fixture.componentInstance.submitSettlement();

    expect(transactionStoreMock.addTransaction).not.toHaveBeenCalled();
    expect(transactionStoreMock.deleteTransaction).toHaveBeenCalledWith(603);
    expect(modalServiceMock.close).toHaveBeenCalledTimes(1);
  });

  it('retries Step 2 failure without duplicating Step 1 via linkedTxCreatedForId', async () => {
    rateMapSignal.set({ 'USD-TWD': 31.25 });
    transactionStoreMock.deleteTransaction
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    const fixture = setup({
      asset: makePendingAsset({ currency: 'USD', name: '美金代墊' }),
      transaction: makePendingTx({ id: 604, amount: 200 }),
    });

    selectTarget(fixture, '20');
    await fixture.componentInstance.submitSettlement();
    fixture.detectChanges();

    expect(transactionStoreMock.addTransaction).toHaveBeenCalledTimes(1);
    expect(transactionStoreMock.deleteTransaction).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.hasCreatedLinkedTx()).toBe(true);
    expect(fixture.componentInstance.errorMsg()).toContain('無法更新待結清項目');
    expect(modalServiceMock.close).not.toHaveBeenCalled();

    const selectEl = fixture.nativeElement.querySelector(
      '#settle-target-select',
    ) as HTMLSelectElement;
    expect(selectEl.disabled).toBe(true);

    // Retry should skip Step 1 even if FX disappears before retry, and complete Step 2.
    rateMapSignal.set({});
    await fixture.componentInstance.submitSettlement();
    fixture.detectChanges();

    expect(transactionStoreMock.addTransaction).toHaveBeenCalledTimes(1);
    expect(transactionStoreMock.deleteTransaction).toHaveBeenCalledTimes(2);
    expect(modalServiceMock.close).toHaveBeenCalledTimes(1);
  });

  it('fails closed when USD->TWD FX rate is missing or invalid for foreign INFLOW settlement', async () => {
    const badRateMaps: Record<string, number>[] = [
      {},
      { 'USD-TWD': 0 },
      { 'USD-TWD': -32 },
      { 'USD-TWD': Number.NaN },
    ];
    for (const badRates of badRateMaps) {
      rateMapSignal.set(badRates);
      const fixture = setup({
        asset: makePendingAsset({ currency: 'USD', name: '美金代墊' }),
        transaction: makePendingTx({ id: 605, amount: 120 }),
      });

      selectTarget(fixture, '20');
      const host = fixture.nativeElement as HTMLElement;
      expect(host.querySelector('.fx-warning-box')?.textContent).toContain('無法取得 USD/TWD 匯率');

      await fixture.componentInstance.submitSettlement();
      fixture.detectChanges();

      expect(transactionStoreMock.addTransaction).not.toHaveBeenCalled();
      expect(transactionStoreMock.deleteTransaction).not.toHaveBeenCalled();
      expect(modalServiceMock.close).not.toHaveBeenCalled();
      expect(fixture.componentInstance.isFxError()).toBe(true);
      expect(host.querySelector('.error-banner[role="alert"]')?.textContent).toContain(
        '無法取得 USD/TWD 匯率',
      );

      // Clicking reload triggers forced USD->TWD reload; once valid rate arrives, error clears and submit succeeds.
      fixture.componentInstance.reloadCanonicalRate();
      expect(rateStoreMock.loadRate).toHaveBeenLastCalledWith({
        fromCurr: 'USD',
        toCurr: 'TWD',
        force: true,
      });

      rateMapSignal.set({ 'USD-TWD': 32 });
      TestBed.flushEffects();
      fixture.detectChanges();
      expect(fixture.componentInstance.isFxError()).toBe(false);
      expect(fixture.componentInstance.errorMsg()).toBeNull();

      await fixture.componentInstance.submitSettlement();
      expect(transactionStoreMock.addTransaction).toHaveBeenCalledWith(
        expect.objectContaining({
          asset_id: 20,
          transaction_type: TransactionType.DEPOSIT,
          amount: 120,
          exchange_rate: 32,
          source_amount: 3840,
          source_currency: 'TWD',
        }),
      );
      expect(transactionStoreMock.deleteTransaction).toHaveBeenCalledWith(605);

      transactionStoreMock.addTransaction.mockClear();
      transactionStoreMock.deleteTransaction.mockClear();
      modalServiceMock.close.mockClear();
      TestBed.resetTestingModule();
    }
  });
});
