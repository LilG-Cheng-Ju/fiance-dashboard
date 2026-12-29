import { computed, effect, inject, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { tapResponse } from '@ngrx/operators';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { firstValueFrom, of, pipe } from 'rxjs';
import { switchMap } from 'rxjs/operators';
import { APP_VERSION } from '../config/app-version';
import { User, UserProfile, UserRole } from '../models/user.model';
import { AuthService } from '../services/auth.service';
import { UserService } from '../services/user.service';
import { extractErrorMessage } from '../utils/error.utils';
import { buildLoginRedirectTree, resolveSafeReturnUrl } from '../utils/return-url.utils';
import { AssetStore } from './asset.store';
import { SnapshotStore } from './snapshot.store';
import { TransactionStore } from './transaction.store';

interface AuthState {
  user: UserProfile | null;
  backendUser: User | null;
  loading: boolean;
  error: string | null;
  initialized: boolean;
}

const initialState: AuthState = {
  user: null,
  backendUser: null,
  loading: true,
  error: null,
  initialized: false,
};

export const AuthStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),

  withComputed(({ backendUser, user }) => ({
    isAuthenticated: computed(() => !!user()),
    role: computed(() => backendUser()?.role || UserRole.USER),
    isAdmin: computed(() => {
      const r = backendUser()?.role;
      return r === UserRole.ADMIN || r === UserRole.OWNER;
    }),
    isOwner: computed(() => backendUser()?.role === UserRole.OWNER),
    isBeta: computed(() => APP_VERSION.toLowerCase().includes('beta')),
    hasPremiumAccess: computed(() => {
      const r = backendUser()?.role;
      return r !== UserRole.USER && !!r;
    }),
  })),

  withMethods((store) => {
    const authService = inject(AuthService);
    const userService = inject(UserService);
    const router = inject(Router);
    const assetStore = inject(AssetStore);
    const snapshotStore = inject(SnapshotStore);
    const transactionStore = inject(TransactionStore);

    const resetSessionStores = () => {
      assetStore.reset();
      snapshotStore.reset();
      transactionStore.reset();
    };

    const resolveLoginReturnTarget = (): string => {
      const parsed = router.parseUrl(router.url);
      const raw =
        typeof parsed.queryParams['returnUrl'] === 'string'
          ? parsed.queryParams['returnUrl']
          : null;
      return resolveSafeReturnUrl(raw, '/dashboard');
    };

    const isReauthLogin = (): boolean => {
      const parsed = router.parseUrl(router.url);
      return parsed.queryParams['reauth'] === '1';
    };

    const _syncBackendUser = rxMethod<UserProfile | null>(
      pipe(
        switchMap((user) => {
          if (!user) {
            resetSessionStores();
            patchState(store, {
              user: null,
              backendUser: null,
              loading: false,
              error: null,
              initialized: true,
            });
            return of(null);
          }

          patchState(store, { user, loading: true, error: null });

          return userService.getMe().pipe(
            tapResponse({
              next: (backendUser) => {
                patchState(store, {
                  backendUser,
                  loading: false,
                  initialized: true,
                });

                if (router.url.startsWith('/login') && !isReauthLogin()) {
                  void router.navigateByUrl(resolveLoginReturnTarget());
                }
              },
              error: (err: unknown) => {
                console.error('[AuthStore] Failed to fetch backend user', err);
                patchState(store, {
                  loading: false,
                  error: 'Backend sync failed',
                  initialized: true,
                });
              },
            }),
          );
        }),
      ),
    );

    const completeExplicitLogin = async (prevUid: string | null): Promise<void> => {
      const currentUser = authService.user();
      if (!currentUser) {
        return;
      }
      if (isReauthLogin() || (prevUid !== null && prevUid === currentUser.uid)) {
        try {
          const freshToken = await authService.getIdToken(true);
          const backendUser = await firstValueFrom(
            userService.getMeLive(freshToken ?? undefined),
          );
          patchState(store, {
            user: currentUser,
            backendUser,
            loading: false,
            error: null,
            initialized: true,
          });
          if (router.url.startsWith('/login')) {
            void router.navigateByUrl(resolveLoginReturnTarget());
          }
        } catch (err: unknown) {
          patchState(store, {
            loading: false,
            error: extractErrorMessage(err, '驗證帳號狀態失敗，請重試'),
            initialized: true,
          });
        }
      }
    };

    return {
      _syncBackendUser,

      async loginWithGoogle(): Promise<void> {
        const prevUid = authService.user()?.uid ?? null;
        patchState(store, { loading: true, error: null });
        try {
          await authService.loginWithGoogle();
          await completeExplicitLogin(prevUid);
        } catch (err: unknown) {
          patchState(store, {
            loading: false,
            error: extractErrorMessage(err, 'Google login failed'),
          });
        }
      },

      async loginWithEmail(email: string, pass: string): Promise<void> {
        const prevUid = authService.user()?.uid ?? null;
        patchState(store, { loading: true, error: null });
        try {
          await authService.loginWithEmail(email, pass);
          await completeExplicitLogin(prevUid);
        } catch (err: unknown) {
          patchState(store, {
            loading: false,
            error: extractErrorMessage(err, 'Email login failed'),
          });
        }
      },

      async register(email: string, pass: string, name: string): Promise<void> {
        const prevUid = authService.user()?.uid ?? null;
        patchState(store, { loading: true, error: null });
        try {
          await authService.registerWithEmail(email, pass, name);
          await completeExplicitLogin(prevUid);
        } catch (err: unknown) {
          patchState(store, {
            loading: false,
            error: extractErrorMessage(err, 'Registration failed'),
          });
        }
      },

      updateBackendUser(user: User): void {
        patchState(store, { backendUser: user });
      },

      async redeemFriendCode(code: string): Promise<{ ok: true } | { ok: false; error: string }> {
        try {
          const updatedUser = await firstValueFrom(userService.redeemFriendCode(code));
          patchState(store, { backendUser: updatedUser });
          return { ok: true };
        } catch (err: unknown) {
          return { ok: false, error: extractErrorMessage(err, '發生未知錯誤') };
        }
      },

      async markPromptSeen(): Promise<void> {
        try {
          const updatedUser = await firstValueFrom(userService.markPromptSeen());
          patchState(store, { backendUser: updatedUser });
        } catch (err: unknown) {
          console.error('Failed to mark prompt as seen', err);
        }
      },

      async logout(returnUrl?: string): Promise<void> {
        patchState(store, { loading: true });
        try {
          resetSessionStores();
          await authService.logout();
          if (returnUrl) {
            await router.navigateByUrl(buildLoginRedirectTree(router, returnUrl));
          } else {
            await router.navigate(['/login']);
          }
        } catch (err: unknown) {
          patchState(store, {
            error: extractErrorMessage(err, 'Logout failed'),
            loading: false,
          });
        }
      },
    };
  }),

  withHooks({
    onInit(store) {
      const authService = inject(AuthService);
      effect(() => {
        if (!authService.authResolved()) {
          return;
        }
        const user = authService.user();
        untracked(() => {
          store._syncBackendUser(user);
        });
      });
    },
  }),
);
