import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  provideRouter,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { firstValueFrom, isObservable, Observable } from 'rxjs';
import { AuthStore } from '../store/auth.store';
import { adminGuard } from './admin.guard';

describe('adminGuard', () => {
  let initializedSignal: ReturnType<typeof signal<boolean>>;
  let isAdminSignal: ReturnType<typeof signal<boolean>>;

  function setup(initialized: boolean, isAdmin: boolean): void {
    initializedSignal = signal(initialized);
    isAdminSignal = signal(isAdmin);

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthStore,
          useValue: {
            initialized: initializedSignal,
            isAdmin: isAdminSignal,
          },
        },
      ],
    });
  }

  function invokeGuard() {
    return TestBed.runInInjectionContext(() =>
      adminGuard({} as ActivatedRouteSnapshot, { url: '/admin/users' } as RouterStateSnapshot),
    );
  }

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('allows ADMIN/OWNER immediately when AuthStore is already initialized', () => {
    setup(true, true);

    const result = invokeGuard();
    expect(result).toBe(true);
  });

  it('redirects regular USER or unauthenticated callers to /dashboard immediately when initialized', () => {
    setup(true, false);

    const result = invokeGuard();
    expect(result instanceof UrlTree).toBe(true);
    expect((result as UrlTree).toString()).toBe('/dashboard');
  });

  it('waits for AuthStore.initialized() on hard reload before allowing ADMIN/OWNER', async () => {
    setup(false, false);

    const result = invokeGuard();
    expect(isObservable(result)).toBe(true);

    let resolved = false;
    const promise = firstValueFrom(result as Observable<boolean | UrlTree>).then((value) => {
      resolved = true;
      return value;
    });

    await Promise.resolve();
    expect(resolved).toBe(false);

    isAdminSignal.set(true);
    initializedSignal.set(true);
    TestBed.flushEffects();

    const finalValue = await promise;
    expect(finalValue).toBe(true);
  });

  it('waits for AuthStore.initialized() on hard reload and redirects non-admin / unauthenticated users to /dashboard', async () => {
    setup(false, false);

    const result = invokeGuard();
    expect(isObservable(result)).toBe(true);

    const promise = firstValueFrom(result as Observable<boolean | UrlTree>);

    initializedSignal.set(true);
    TestBed.flushEffects();

    const finalValue = await promise;
    expect(finalValue instanceof UrlTree).toBe(true);
    expect((finalValue as UrlTree).toString()).toBe('/dashboard');
  });
});
