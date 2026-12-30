import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  convertToParamMap,
  provideRouter,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { User, UserProfile, UserRole } from '../models/user.model';
import { AuthService } from '../services/auth.service';
import { OAuthService } from '../services/oauth.service';
import { UserService } from '../services/user.service';
import { AuthStore } from '../store/auth.store';
import { authGuard, loginGuard, oauthConsentGuard } from './auth.guard';

function makeUserProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: 'uid-1',
    email: 'investor@example.com',
    displayName: 'Investor',
    photoURL: '',
    isAnonymous: false,
    ...overrides,
  };
}

function makeBackendUser(overrides: Partial<User> = {}): User {
  return {
    uid: 'uid-1',
    email: 'investor@example.com',
    role: UserRole.USER,
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
    has_seen_friend_code_prompt: false,
    ...overrides,
  };
}

function setNavigatorOnline(online: boolean): void {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    value: online,
  });
}

async function runGuard(
  guard: CanActivateFn,
  url: string,
  queryParams: Record<string, string> = {},
): Promise<boolean | UrlTree> {
  const result = await TestBed.runInInjectionContext(() =>
    guard(
      { queryParamMap: convertToParamMap(queryParams) } as unknown as ActivatedRouteSnapshot,
      { url } as RouterStateSnapshot,
    ),
  );
  return result as boolean | UrlTree;
}

describe('authGuard, loginGuard, and live oauthConsentGuard', () => {
  let originalOnLineDescriptor: PropertyDescriptor | undefined;
  let waitForAuthReadyMock: ReturnType<typeof vi.fn>;
  let getIdTokenMock: ReturnType<typeof vi.fn>;
  let getMeLiveMock: ReturnType<typeof vi.fn>;
  let updateBackendUserMock: ReturnType<typeof vi.fn>;
  let setGuardErrorMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    originalOnLineDescriptor = Object.getOwnPropertyDescriptor(window.navigator, 'onLine');
    setNavigatorOnline(true);

    waitForAuthReadyMock = vi.fn().mockResolvedValue(makeUserProfile());
    getIdTokenMock = vi.fn().mockResolvedValue('fresh-firebase-jwt');
    getMeLiveMock = vi.fn().mockReturnValue(of(makeBackendUser()));
    updateBackendUserMock = vi.fn();
    setGuardErrorMock = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            waitForAuthReady: waitForAuthReadyMock,
            getIdToken: getIdTokenMock,
          },
        },
        {
          provide: UserService,
          useValue: {
            getMeLive: getMeLiveMock,
          },
        },
        {
          provide: AuthStore,
          useValue: {
            updateBackendUser: updateBackendUserMock,
          },
        },
        {
          provide: OAuthService,
          useValue: {
            setGuardError: setGuardErrorMock,
          },
        },
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    if (originalOnLineDescriptor) {
      Object.defineProperty(window.navigator, 'onLine', originalOnLineDescriptor);
    } else {
      setNavigatorOnline(true);
    }
  });

  it('oauthConsentGuard redirects unauthenticated users to /login preserving safe returnUrl', async () => {
    waitForAuthReadyMock.mockResolvedValueOnce(null);

    const res = await runGuard(oauthConsentGuard, '/oauth/consent?request_id=req-42');
    expect(res instanceof UrlTree).toBe(true);
    expect((res as UrlTree).toString()).toBe(
      '/login?returnUrl=%2Foauth%2Fconsent%3Frequest_id%3Dreq-42',
    );
    expect(getIdTokenMock).not.toHaveBeenCalled();
    expect(getMeLiveMock).not.toHaveBeenCalled();
  });

  it('oauthConsentGuard fails closed when offline or when force-refreshed token is missing', async () => {
    setNavigatorOnline(false);
    const offlineRes = await runGuard(oauthConsentGuard, '/oauth/consent?request_id=req-1');
    expect((offlineRes as UrlTree).toString()).toBe(
      '/login?returnUrl=%2Foauth%2Fconsent%3Frequest_id%3Dreq-1&reauth=1',
    );
    expect(getMeLiveMock).not.toHaveBeenCalled();

    setNavigatorOnline(true);
    getIdTokenMock.mockResolvedValueOnce(null);
    const noTokenRes = await runGuard(oauthConsentGuard, '/oauth/consent?request_id=req-1');
    expect((noTokenRes as UrlTree).toString()).toBe(
      '/login?returnUrl=%2Foauth%2Fconsent%3Frequest_id%3Dreq-1&reauth=1',
    );
    expect(getIdTokenMock).toHaveBeenCalledWith(true);
  });

  it('oauthConsentGuard verifies live /api/users/me with force-refreshed token, redirects 401, and flags 403', async () => {
    const liveUser = makeBackendUser({ role: UserRole.FRIEND });
    getMeLiveMock.mockReturnValueOnce(of(liveUser));

    const ok = await runGuard(oauthConsentGuard, '/oauth/consent?request_id=req-live');
    expect(ok).toBe(true);
    expect(getIdTokenMock).toHaveBeenCalledWith(true);
    expect(getMeLiveMock).toHaveBeenCalledWith('fresh-firebase-jwt');
    expect(updateBackendUserMock).toHaveBeenCalledWith(liveUser);

    // 401 -> redirect to login with reauth=1 and preserved returnUrl
    getMeLiveMock.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 401, statusText: 'Unauthorized' })),
    );
    const res401 = await runGuard(oauthConsentGuard, '/oauth/consent?request_id=req-401');
    expect((res401 as UrlTree).toString()).toBe(
      '/login?returnUrl=%2Foauth%2Fconsent%3Frequest_id%3Dreq-401&reauth=1',
    );

    // 403 -> allow route to render inactive-account error state without login redirect loop
    getMeLiveMock.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 403, statusText: 'Forbidden' })),
    );
    const res403 = await runGuard(oauthConsentGuard, '/oauth/consent?request_id=req-403');
    expect(res403).toBe(true);
    expect(setGuardErrorMock).toHaveBeenCalledWith('forbidden');
  });

  it('loginGuard honors safe returnUrl, blocks open redirects, and respects reauth=1', async () => {
    const safeRedirect = await runGuard(loginGuard, '/login', {
      returnUrl: '/oauth/consent?request_id=req-9',
    });
    expect((safeRedirect as UrlTree).toString()).toBe('/oauth/consent?request_id=req-9');

    const unsafeRedirect = await runGuard(loginGuard, '/login', {
      returnUrl: 'https://evil.example/steal',
    });
    expect((unsafeRedirect as UrlTree).toString()).toBe('/dashboard');

    const reauthAllowed = await runGuard(loginGuard, '/login', {
      returnUrl: '/oauth/consent?request_id=req-9',
      reauth: '1',
    });
    expect(reauthAllowed).toBe(true);
  });

  it('authGuard preserves non-default safe returnUrl when unauthenticated', async () => {
    waitForAuthReadyMock.mockResolvedValueOnce(null);
    const adminRedirect = await runGuard(authGuard, '/admin/users');
    expect((adminRedirect as UrlTree).toString()).toBe('/login?returnUrl=%2Fadmin%2Fusers');

    waitForAuthReadyMock.mockResolvedValueOnce(null);
    const dashRedirect = await runGuard(authGuard, '/dashboard');
    expect((dashRedirect as UrlTree).toString()).toBe('/login');
  });
});
