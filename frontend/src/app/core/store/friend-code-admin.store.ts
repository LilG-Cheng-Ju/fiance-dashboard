import { computed, inject } from '@angular/core';
import { tapResponse } from '@ngrx/operators';
import { patchState, signalStore, withComputed, withMethods, withState } from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { pipe } from 'rxjs';
import { switchMap, tap } from 'rxjs/operators';
import { FriendCode } from '../models/friend-code.model';
import { AdminService } from '../services/admin.service';
import { extractErrorMessage } from '../utils/error.utils';

interface FriendCodeAdminState {
  codes: FriendCode[];
  isLoading: boolean;
  error: string | null;
  sortBy: 'status' | 'created_at';
  sortOrder: 'asc' | 'desc';
}

const initialState: FriendCodeAdminState = {
  codes: [],
  isLoading: false,
  error: null,
  sortBy: 'status',
  // Ascending places unused (false) before used (true).
  sortOrder: 'asc',
};

export const FriendCodeAdminStore = signalStore(
  withState(initialState),

  withComputed((store) => ({
    sortedCodes: computed(() => {
      const codes = [...store.codes()];
      const sortBy = store.sortBy();
      const direction = store.sortOrder() === 'asc' ? 1 : -1;

      return codes.sort((a, b) => {
        if (sortBy === 'status') {
          return (Number(a.is_used) - Number(b.is_used)) * direction;
        }
        const dateA = new Date(a.created_at).getTime();
        const dateB = new Date(b.created_at).getTime();
        return (dateA - dateB) * direction;
      });
    }),
    unusedCodes: computed(() => store.codes().filter((c) => !c.is_used)),
    usedCodes: computed(() => store.codes().filter((c) => c.is_used)),
  })),

  withMethods((store, adminService = inject(AdminService)) => ({
    loadCodes: rxMethod<void>(
      pipe(
        tap(() => patchState(store, { isLoading: true, error: null })),
        switchMap(() =>
          adminService.getFriendCodes().pipe(
            tapResponse({
              next: (codes) => patchState(store, { codes, isLoading: false }),
              error: (err: unknown) =>
                patchState(store, {
                  isLoading: false,
                  error: extractErrorMessage(err, 'Failed to load codes'),
                }),
            }),
          ),
        ),
      ),
    ),

    addCodes: rxMethod<number>(
      pipe(
        tap(() => patchState(store, { isLoading: true, error: null })),
        switchMap((count: number) =>
          adminService.createFriendCodes(count).pipe(
            tapResponse({
              next: (newCodes) => {
                patchState(store, (state) => ({
                  codes: [...newCodes, ...state.codes],
                  isLoading: false,
                }));
              },
              error: (err: unknown) =>
                patchState(store, {
                  isLoading: false,
                  error: extractErrorMessage(err, 'Failed to create codes'),
                }),
            }),
          ),
        ),
      ),
    ),

    setSort(newSortBy: 'status' | 'created_at'): void {
      if (newSortBy === store.sortBy()) {
        const newOrder = store.sortOrder() === 'asc' ? 'desc' : 'asc';
        patchState(store, { sortOrder: newOrder });
      } else {
        patchState(store, { sortBy: newSortBy, sortOrder: 'asc' });
      }
    },
  })),
);