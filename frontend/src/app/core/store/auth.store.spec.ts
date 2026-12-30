import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { User, UserProfile, UserRole } from '../models/user.model';
import { AuthService } from '../services/auth.service';
import { UserService } from '../services/user.service';
import { AssetStore } from './asset.store';
import { AuthStore } from './auth.store';
import { SnapshotStore } from './snapshot.store';
import { TransactionStore } from './transaction.store';

describe('AuthStore returnUrl navigation', () => {
  const userProfile: UserProfile = {
    uid: 'uid-1',
    email: 'investor@example.com',
    displayName: 'Investor',
    photoURL: '',
    isAnonymous: false,
  };
  const backendUser: User = {
    uid: 'uid-1',
    email: 'investor@example.com',
    role: UserRole.FRIEND,
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
    has_seen_friend_code_prompt: true,
  };

  let userSignal: ReturnType<typeof signal<UserProfile | null>>;
  let authResolvedSignal: ReturnType<typeof signal<boolean>>;
  let authServiceMock: {
    user: ReturnType<ReturnType<typeof signal<UserProfile | null>>['asReadonly']>;
    authResolved: ReturnType<ReturnType<typeof signal<boolean>>['asReadonly']>;
    loginWithGoogle: ReturnType<typeof vi.fn>;
    loginWithEmail: ReturnType<typeof vi.fn>;
    registerWithEmail: ReturnType<typeof vi.fn>;
    logout: ReturnType<typeof vi.fn>;
    getIdToken: ReturnType<typeof vi.fn>;
  };
  let userServiceMock: {
    getMe: ReturnType<typeof vi.fn>;
    getMeLive: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    userSignal = signal<UserProfile | null>(null);
    authResolvedSignal = signal(true);
    authServiceMock = {
      user: userSignal.asReadonly(),
      authResolved: authResolvedSignal.asReadonly(),
      loginWithGoogle: vi.fn().mockResolvedValue(undefined),
      loginWithEmail: vi.fn().mockResolvedValue(undefined),
      registerWithEmail: vi.fn().mockResolvedValue(undefined),
      logout: vi.fn().mockResolvedValue(undefined),
      getIdToken: vi.fn().mockResolvedValue('fresh-jwt'),
    };
    userServiceMock = {
      getMe: vi.fn(() => of(backendUser)),
      getMeLive: vi.fn(() => of(backendUser)),
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: authServiceMock },
        { provide: UserService, useValue: userServiceMock },
        { provide: AssetStore, useValue: { reset: vi.fn() } },
        { provide: SnapshotStore, useValue: { reset: vi.fn() } },
        { provide: TransactionStore, useValue: { reset: vi.fn() } },
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('navigates to safe returnUrl after login instead of forcing /dashboard, and blocks open redirects', () => {
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const urlSpy = vi.spyOn(router, 'url', 'get');

    TestBed.inject(AuthStore);
    TestBed.flushEffects();

    urlSpy.mockReturnValue('/login?returnUrl=%2Foauth%2Fconsent%3Frequest_id%3Dreq-88');
    userSignal.set(userProfile);
    TestBed.flushEffects();
    expect(navSpy).toHaveBeenCalledWith('/oauth/consent?request_id=req-88');

    navSpy.mockClear();
    userSignal.set(null);
    TestBed.flushEffects();

    urlSpy.mockReturnValue('/login?returnUrl=%2F%2Fevil.example%2Fphish');
    userSignal.set(userProfile);
    TestBed.flushEffects();
    expect(navSpy).toHaveBeenCalledWith('/dashboard');
  });

  it('preserves safe returnUrl when logging out to switch accounts and completes reauth login', async () => {
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const urlSpy = vi.spyOn(router, 'url', 'get');
    const store = TestBed.inject(AuthStore);

    await store.logout('/oauth/consent?request_id=req-99');

    expect(authServiceMock.logout).toHaveBeenCalledTimes(1);
    expect(navSpy).toHaveBeenCalledTimes(1);
    expect(String(navSpy.mock.calls[0][0])).toBe(
      '/login?returnUrl=%2Foauth%2Fconsent%3Frequest_id%3Dreq-99',
    );

    // Explicit re-authentication on /login?returnUrl=...&reauth=1 performs live check and returns to consent
    navSpy.mockClear();
    userSignal.set(userProfile);
    urlSpy.mockReturnValue('/login?returnUrl=%2Foauth%2Fconsent%3Frequest_id%3Dreq-99&reauth=1');
    await store.loginWithEmail('investor@example.com', 'password123');
    expect(authServiceMock.getIdToken).toHaveBeenCalledWith(true);
    expect(userServiceMock.getMeLive).toHaveBeenCalledWith('fresh-jwt');
    expect(navSpy).toHaveBeenCalledWith('/oauth/consent?request_id=req-99');
  });
});
