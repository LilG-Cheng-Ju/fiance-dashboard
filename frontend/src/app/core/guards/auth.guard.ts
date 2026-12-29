import { HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { OAuthService } from '../services/oauth.service';
import { UserService } from '../services/user.service';
import { AuthStore } from '../store/auth.store';
import { buildLoginRedirectTree, resolveSafeReturnUrl } from '../utils/return-url.utils';

/** Redirects unauthenticated users to the login page while preserving a safe returnUrl. */
export const authGuard: CanActivateFn = async (_route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);

  const user = await authService.waitForAuthReady();
  return user ? true : buildLoginRedirectTree(router, state?.url);
};

/**
 * Protects `/oauth/consent` with strict live authentication and backend status verification.
 * Never trusts offline state or cached `AuthStore.backendUser`.
 */
export const oauthConsentGuard: CanActivateFn = async (_route, state) => {
  const authService = inject(AuthService);
  const userService = inject(UserService);
  const authStore = inject(AuthStore);
  const oauthService = inject(OAuthService);
  const router = inject(Router);

  oauthService.setGuardError(null);

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return buildLoginRedirectTree(router, state?.url, { reauth: true });
  }

  const user = await authService.waitForAuthReady();
  if (!user) {
    return buildLoginRedirectTree(router, state?.url);
  }

  const freshToken = await authService.getIdToken(true);
  if (!freshToken) {
    return buildLoginRedirectTree(router, state?.url, { reauth: true });
  }

  try {
    const liveUser = await firstValueFrom(userService.getMeLive(freshToken));
    authStore.updateBackendUser(liveUser);
    return true;
  } catch (err: unknown) {
    if (err instanceof HttpErrorResponse && err.status === 403) {
      oauthService.setGuardError('forbidden');
      return true;
    }
    return buildLoginRedirectTree(router, state?.url, { reauth: true });
  }
};

/** Redirects authenticated users away from login, honoring a strictly validated returnUrl. */
export const loginGuard: CanActivateFn = async (route) => {
  const authService = inject(AuthService);
  const router = inject(Router);

  if (route.queryParamMap.get('reauth') === '1') {
    return true;
  }

  const user = await authService.waitForAuthReady();
  if (!user) {
    return true;
  }

  const target = resolveSafeReturnUrl(route.queryParamMap.get('returnUrl'), '/dashboard');
  return router.parseUrl(target);
};
