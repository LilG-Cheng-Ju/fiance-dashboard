import { computed, inject } from '@angular/core';
import { tapResponse } from '@ngrx/operators';
import { patchState, signalStore, withComputed, withMethods, withState } from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { EMPTY, pipe } from 'rxjs';
import { expand, mergeMap, reduce, switchMap, tap } from 'rxjs/operators';
import { User, UserRole } from '../models/user.model';
import { ToastService } from '../services/toast.service';
import { UserService } from '../services/user.service';
import { extractErrorMessage } from '../utils/error.utils';

export type UserSortColumn = 'email' | 'role' | 'created_at' | 'last_login_at';

const PAGE_BATCH_SIZE = 200;

interface UserManagementState {
  rawUsers: User[];
  loading: boolean;
  updatingStatusUid: string | null;
  searchQuery: string;
  filterRole: UserRole | null;
  page: number;
  pageSize: number;
  sortBy: UserSortColumn;
  sortOrder: 'asc' | 'desc';
}

const initialState: UserManagementState = {
  rawUsers: [],
  loading: false,
  updatingStatusUid: null,
  searchQuery: '',
  filterRole: null,
  page: 0,
  pageSize: 20,
  sortBy: 'role',
  sortOrder: 'asc',
};

const ROLE_WEIGHT: Record<UserRole, number> = {
  [UserRole.OWNER]: 1,
  [UserRole.ADMIN]: 2,
  [UserRole.FRIEND]: 3,
  [UserRole.PAID]: 4,
  [UserRole.USER]: 5,
};

export const UserManagementStore = signalStore(
  withState(initialState),

  withComputed(({ rawUsers, searchQuery, filterRole, sortBy, sortOrder, page, pageSize }) => {
    const filteredUsers = computed(() => {
      let users = rawUsers();
      const query = searchQuery().toLowerCase();
      const role = filterRole();

      if (role) {
        users = users.filter((u) => u.role === role);
      }
      if (query) {
        users = users.filter((u) => u.email.toLowerCase().includes(query));
      }
      return users;
    });

    const sortedUsers = computed(() => {
      const users = [...filteredUsers()];
      const key = sortBy();
      const order = sortOrder() === 'asc' ? 1 : -1;

      return users.sort((a, b) => {
        if (key === 'role') {
          return ((ROLE_WEIGHT[a.role] ?? 99) - (ROLE_WEIGHT[b.role] ?? 99)) * order;
        }

        const valA = String(a[key] ?? '');
        const valB = String(b[key] ?? '');
        return valA.localeCompare(valB) * order;
      });
    });

    const paginatedUsers = computed(() => {
      const start = page() * pageSize();
      return sortedUsers().slice(start, start + pageSize());
    });

    return {
      users: paginatedUsers,
      totalCount: computed(() => filteredUsers().length),
      hasMore: computed(() => (page() + 1) * pageSize() < filteredUsers().length),
    };
  }),

  withMethods((store, userService = inject(UserService), toastService = inject(ToastService)) => ({
    loadUsers: rxMethod<void>(
      pipe(
        tap(() => patchState(store, { loading: true })),
        switchMap(() => {
          let skip = 0;
          // Backend caps /api/users limit at 200; accumulate pages sequentially for client filtering/sorting.
          return userService.getUsers(skip, PAGE_BATCH_SIZE).pipe(
            expand((batch) => {
              if (batch.length < PAGE_BATCH_SIZE) {
                return EMPTY;
              }
              skip += PAGE_BATCH_SIZE;
              return userService.getUsers(skip, PAGE_BATCH_SIZE);
            }),
            reduce((acc, batch) => [...acc, ...batch], [] as User[]),
            tapResponse({
              next: (users) => patchState(store, { rawUsers: users, loading: false }),
              error: (err: unknown) => {
                console.error(err);
                patchState(store, { loading: false });
                toastService.error(extractErrorMessage(err, '載入使用者列表失敗'));
              },
            }),
          );
        }),
      ),
    ),

    refresh(): void {
      this.loadUsers();
    },

    setSearchQuery(query: string): void {
      patchState(store, { searchQuery: query, page: 0 });
    },

    setFilterRole(role: UserRole | null): void {
      patchState(store, { filterRole: role, page: 0 });
    },

    setSort(column: UserSortColumn): void {
      if (store.sortBy() === column) {
        const newOrder = store.sortOrder() === 'asc' ? 'desc' : 'asc';
        patchState(store, { sortOrder: newOrder, page: 0 });
      } else {
        patchState(store, { sortBy: column, sortOrder: 'desc', page: 0 });
      }
    },

    nextPage(): void {
      patchState(store, { page: store.page() + 1 });
    },

    prevPage(): void {
      if (store.page() > 0) {
        patchState(store, { page: store.page() - 1 });
      }
    },

    updateUserRole: rxMethod<{ uid: string; role: UserRole }>(
      pipe(
        mergeMap(({ uid, role }) =>
          userService.updateUserRole(uid, role).pipe(
            tapResponse({
              next: (updatedUser) => {
                patchState(store, (state) => ({
                  rawUsers: state.rawUsers.map((u) => (u.uid === uid ? updatedUser : u)),
                }));
                toastService.success('已更新使用者角色');
              },
              error: (err: unknown) => {
                console.error('Failed to update role', err);
                toastService.error(extractErrorMessage(err, '更新使用者角色失敗'));
              },
            }),
          ),
        ),
      ),
    ),

    updateUserStatus: rxMethod<{ uid: string; isActive: boolean }>(
      pipe(
        tap(({ uid }) => patchState(store, { updatingStatusUid: uid })),
        mergeMap(({ uid, isActive }) =>
          userService.updateUserStatus(uid, isActive).pipe(
            tapResponse({
              next: (updatedUser) => {
                patchState(store, (state) => ({
                  rawUsers: state.rawUsers.map((u) => (u.uid === uid ? updatedUser : u)),
                  updatingStatusUid:
                    state.updatingStatusUid === uid ? null : state.updatingStatusUid,
                }));
                toastService.success(isActive ? '已重新啟用使用者帳號' : '已停用使用者帳號');
              },
              error: (err: unknown) => {
                console.error('Failed to update user status', err);
                patchState(store, (state) => ({
                  updatingStatusUid:
                    state.updatingStatusUid === uid ? null : state.updatingStatusUid,
                }));
                toastService.error(
                  extractErrorMessage(
                    err,
                    isActive ? '啟用使用者帳號失敗' : '停用使用者帳號失敗',
                  ),
                );
              },
            }),
          ),
        ),
      ),
    ),

    deleteUser: rxMethod<string>(
      pipe(
        mergeMap((uid) =>
          userService.deleteUser(uid).pipe(
            tapResponse({
              next: () => {
                patchState(store, (state) => ({
                  rawUsers: state.rawUsers.filter((u) => u.uid !== uid),
                }));
                toastService.success('已刪除使用者');
              },
              error: (err: unknown) => {
                console.error('Failed to delete user', err);
                toastService.error(extractErrorMessage(err, '刪除使用者失敗'));
              },
            }),
          ),
        ),
      ),
    ),
  })),
);
