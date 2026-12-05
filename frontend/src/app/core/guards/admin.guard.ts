import { EnvironmentInjector, inject, runInInjectionContext } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { CanActivateFn, Router } from '@angular/router';
import { filter, map, take } from 'rxjs';
import { AuthStore } from '../store/auth.store';

/**
 * Waits for AuthStore hydration before enforcing admin/owner access so hard reloads
 * do not redirect before backend user role sync completes.
 */
export const adminGuard: CanActivateFn = () => {
  const auth = inject(AuthStore);
  const router = inject(Router);
  const injector = inject(EnvironmentInjector);

  if (auth.initialized()) {
    return auth.isAdmin() ? true : router.parseUrl('/dashboard');
  }

  return runInInjectionContext(injector, () =>
    toObservable(auth.initialized).pipe(
      filter(Boolean),
      take(1),
      map(() => (auth.isAdmin() ? true : router.parseUrl('/dashboard'))),
    ),
  );
};
