import { computed, inject } from '@angular/core';
import { tapResponse } from '@ngrx/operators';
import {
  patchState,
  signalStore,
  withComputed,
  withMethods,
  withProps,
  withState,
} from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { firstValueFrom, pipe } from 'rxjs';
import { switchMap, tap } from 'rxjs/operators';
import { Transaction, TransactionCreate } from '../models/transaction.model';
import { TransactionService } from '../services/transaction.service';
import { extractErrorMessage } from '../utils/error.utils';
import { AssetStore } from './asset.store';

interface TransactionState {
  transactions: Transaction[];
  currentAssetId: number | null;
  isLoading: boolean;
  error: string | null;
}

const initialState: TransactionState = {
  transactions: [],
  currentAssetId: null,
  isLoading: false,
  error: null,
};

export const TransactionStore = signalStore(
  { providedIn: 'root' },

  withState(initialState),
  withProps(() => ({
    _runtime: { loadSeq: 0, sessionSeq: 0 },
  })),

  withComputed(({ transactions }) => ({
    count: computed(() => transactions().length),
    hasTransactions: computed(() => transactions().length > 0),
  })),

  withMethods(
    (store, txService = inject(TransactionService), assetStore = inject(AssetStore)) => ({
      loadTransactionsByAsset: rxMethod<{ assetId: number; limit?: number }>(
        pipe(
          tap(({ assetId }) => {
            store._runtime.loadSeq += 1;
            patchState(store, {
              isLoading: true,
              error: null,
              currentAssetId: assetId,
              transactions: [],
            });
          }),
          switchMap(({ assetId, limit }) => {
            const seq = store._runtime.loadSeq;
            return txService.getTransactionsByAsset(assetId, limit || 50).pipe(
              tapResponse({
                next: (transactions) => {
                  if (seq !== store._runtime.loadSeq) {
                    return;
                  }
                  patchState(store, { transactions, isLoading: false });
                },
                error: (err: unknown) => {
                  if (seq !== store._runtime.loadSeq) {
                    return;
                  }
                  patchState(store, {
                    isLoading: false,
                    error: extractErrorMessage(err, 'Failed to load transactions'),
                  });
                },
              }),
            );
          }),
        ),
      ),

      async addTransaction(txData: TransactionCreate): Promise<Transaction | null> {
        const seq = store._runtime.loadSeq;
        const sessionSeq = store._runtime.sessionSeq;
        patchState(store, { isLoading: true, error: null });

        try {
          const newTx = await firstValueFrom(txService.createTransaction(txData));
          if (seq === store._runtime.loadSeq) {
            if (store.currentAssetId() === newTx.asset_id) {
              patchState(store, (state) => ({
                transactions: [newTx, ...state.transactions],
                isLoading: false,
              }));
            } else {
              patchState(store, { isLoading: false });
            }
          }

          if (sessionSeq === store._runtime.sessionSeq) {
            await assetStore.loadAssets();
          }
          return newTx;
        } catch (err: unknown) {
          if (seq !== store._runtime.loadSeq) {
            return null;
          }
          patchState(store, {
            isLoading: false,
            error: extractErrorMessage(err, 'Failed to create transaction'),
          });
          return null;
        }
      },

      async deleteTransaction(id: number): Promise<boolean> {
        const seq = store._runtime.loadSeq;
        const sessionSeq = store._runtime.sessionSeq;
        patchState(store, { isLoading: true, error: null });

        try {
          await firstValueFrom(txService.deleteTransaction(id));
          if (seq === store._runtime.loadSeq) {
            patchState(store, (state) => ({
              transactions: state.transactions.filter((t) => t.id !== id),
              isLoading: false,
            }));
          }

          if (sessionSeq === store._runtime.sessionSeq) {
            await assetStore.loadAssets();
          }
          return true;
        } catch (err: unknown) {
          if (seq !== store._runtime.loadSeq) {
            return false;
          }
          patchState(store, {
            isLoading: false,
            error: extractErrorMessage(err, 'Failed to delete transaction'),
          });
          return false;
        }
      },

      reset(): void {
        store._runtime.loadSeq += 1;
        store._runtime.sessionSeq += 1;
        patchState(store, initialState);
      },

      clearState(): void {
        store._runtime.loadSeq += 1;
        patchState(store, initialState);
      },
    }),
  ),
);
