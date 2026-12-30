import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { Asset, AssetCreate, AssetStatus, AssetType, TransactionType } from '../models/asset.model';
import { Transaction } from '../models/transaction.model';
import { User, UserRole } from '../models/user.model';
import { AssetService } from '../services/asset.service';
import { TransactionService } from '../services/transaction.service';
import { UserService } from '../services/user.service';
import { AssetStore } from './asset.store';
import { TransactionStore } from './transaction.store';
import { UserManagementStore } from './user-management.store';

function makeAsset(id: number, name = `Asset ${id}`): Asset {
  return {
    id,
    name,
    asset_type: AssetType.CASH,
    status: AssetStatus.ACTIVE,
    currency: 'TWD',
    quantity: 1000,
    average_cost: 1,
    book_value: 1000,
    include_in_net_worth: true,
  };
}

function makeUser(index: number): User {
  return {
    uid: `uid-${index}`,
    email: `user${index}@example.com`,
    role: UserRole.USER,
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
  };
}

function makeTx(id: number, assetId = 1): Transaction {
  return {
    id,
    asset_id: assetId,
    transaction_type: TransactionType.DEPOSIT,
    amount: 500,
    quantity_change: 0,
    balance_after: 1500,
    exchange_rate: 1,
    transaction_date: '2026-02-01T00:00:00Z',
  };
}

describe('Store concurrency and pagination', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('UserManagementStore.loadUsers batches requests in pages of 200 within backend limit', () => {
    const calls: Array<{ skip: number; limit: number }> = [];
    const firstPage = Array.from({ length: 200 }, (_, i) => makeUser(i));
    const secondPage = Array.from({ length: 15 }, (_, i) => makeUser(200 + i));

    const fakeUserService = {
      getUsers: (skip: number, limit: number) => {
        calls.push({ skip, limit });
        return of(skip === 0 ? firstPage : secondPage);
      },
    };

    TestBed.configureTestingModule({
      providers: [
        UserManagementStore,
        { provide: UserService, useValue: fakeUserService },
      ],
    });

    const store = TestBed.inject(UserManagementStore);
    store.loadUsers();

    expect(calls).toEqual([
      { skip: 0, limit: 200 },
      { skip: 200, limit: 200 },
    ]);
    expect(store.totalCount()).toBe(215);
    expect(store.loading()).toBe(false);
  });

  it('AssetStore.addAsset keeps newly persisted asset when another mutation overlaps', async () => {
    const addSubject = new Subject<Asset>();
    const updateSubject = new Subject<Asset>();
    const existing = makeAsset(1, 'Initial');
    const created = makeAsset(2, 'Created');
    const renamed = makeAsset(1, 'Renamed');

    const fakeAssetService = {
      getAssets: () => of([existing]),
      addAsset: (_payload: AssetCreate) => addSubject.asObservable(),
      updateAsset: () => updateSubject.asObservable(),
      deleteAsset: () => of(undefined),
    };

    TestBed.configureTestingModule({
      providers: [{ provide: AssetService, useValue: fakeAssetService }],
    });

    const store = TestBed.inject(AssetStore);
    await store.loadAssets();

    const addPromise = store.addAsset({
      name: 'Created',
      asset_type: AssetType.CASH,
      currency: 'TWD',
      initial_total_cost: 1000,
      initial_quantity: 1000,
      include_in_net_worth: true,
    });
    const updatePromise = store.updateAsset({ id: 1, data: { name: 'Renamed' } });

    updateSubject.next(renamed);
    updateSubject.complete();
    await updatePromise;

    addSubject.next(created);
    addSubject.complete();
    await addPromise;

    expect(store.assets().map((a) => a.name)).toEqual(['Renamed', 'Created']);
    expect(store.isLoading()).toBe(false);
  });

  it('TransactionStore.clearState prevents stale in-flight mutation responses or errors from mutating cleared state', async () => {
    const createSubject = new Subject<Transaction>();
    const deleteSubject = new Subject<void>();
    let assetLoads = 0;

    const fakeTxService = {
      getTransactionsByAsset: () => of([makeTx(10, 1)]),
      createTransaction: () => createSubject.asObservable(),
      deleteTransaction: () => deleteSubject.asObservable(),
    };
    const fakeAssetService = {
      getAssets: () => {
        assetLoads += 1;
        return of([makeAsset(1)]);
      },
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: TransactionService, useValue: fakeTxService },
        { provide: AssetService, useValue: fakeAssetService },
      ],
    });

    const txStore = TestBed.inject(TransactionStore);
    txStore.loadTransactionsByAsset({ assetId: 1 });
    expect(txStore.transactions()).toHaveLength(1);

    const pendingAdd = txStore.addTransaction({
      asset_id: 1,
      transaction_type: TransactionType.DEPOSIT,
      amount: 500,
    });
    txStore.clearState();

    createSubject.next(makeTx(99, 1));
    createSubject.complete();
    await pendingAdd;

    expect(txStore.transactions()).toEqual([]);
    expect(txStore.currentAssetId()).toBeNull();
    expect(txStore.isLoading()).toBe(false);
    expect(assetLoads).toBe(1);

    const pendingDelete = txStore.deleteTransaction(10);
    txStore.reset();
    deleteSubject.error(new Error('late network failure'));
    const deleted = await pendingDelete;

    expect(deleted).toBe(false);
    expect(txStore.error()).toBeNull();
    expect(txStore.isLoading()).toBe(false);
    expect(assetLoads).toBe(1);
  });

  it('TransactionStore surfaces errors on active requests when not cleared', async () => {
    const fakeTxService = {
      getTransactionsByAsset: () => of([]),
      createTransaction: () => throwError(() => ({ error: { detail: 'Validation failed' } })),
      deleteTransaction: () => of(undefined),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: TransactionService, useValue: fakeTxService },
        { provide: AssetService, useValue: { getAssets: () => of([]) } },
      ],
    });

    const txStore = TestBed.inject(TransactionStore);
    const created = await txStore.addTransaction({
      asset_id: 1,
      transaction_type: TransactionType.DEPOSIT,
      amount: 100,
    });

    expect(created).toBeNull();
    expect(txStore.error()).toBe('Validation failed');
    expect(txStore.isLoading()).toBe(false);
  });
});
