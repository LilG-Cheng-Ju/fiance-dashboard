import { TestBed } from '@angular/core/testing';
import type { Auth, User, UserCredential } from 'firebase/auth';
import { vi } from 'vitest';
import {
  AuthService,
  FIREBASE_AUTH,
  FIREBASE_AUTH_ADAPTER,
  FirebaseAuthAdapter,
} from './auth.service';

function makeFirebaseUser(overrides: Partial<User> = {}): User {
  return {
    uid: 'uid-1',
    email: 'clement@example.com',
    displayName: 'Clement',
    photoURL: 'https://example.com/avatar.png',
    isAnonymous: false,
    getIdToken: vi.fn().mockResolvedValue('jwt-token-abc'),
    ...overrides,
  } as unknown as User;
}

describe('AuthService (Signal-based)', () => {
  let stateChangedHandler: ((user: User | null) => void) | null;
  let unsubscribeSpy: ReturnType<typeof vi.fn<() => void>>;
  let updateProfileSpy: ReturnType<
    typeof vi.fn<(user: User, profile: { displayName?: string | null }) => Promise<void>>
  >;
  let createUserSpy: ReturnType<
    typeof vi.fn<(auth: Auth, email: string, pass: string) => Promise<UserCredential>>
  >;
  let fakeAuth: {
    currentUser: User | null;
    authStateReady: ReturnType<typeof vi.fn<() => Promise<void>>>;
  };

  beforeEach(() => {
    stateChangedHandler = null;
    unsubscribeSpy = vi.fn<() => void>();
    updateProfileSpy = vi
      .fn<(user: User, profile: { displayName?: string | null }) => Promise<void>>()
      .mockResolvedValue(undefined);
    createUserSpy = vi.fn<(auth: Auth, email: string, pass: string) => Promise<UserCredential>>();

    fakeAuth = {
      currentUser: null,
      authStateReady: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    };

    const fakeAdapter: FirebaseAuthAdapter = {
      onAuthStateChanged: (_auth, cb) => {
        stateChangedHandler = cb;
        return unsubscribeSpy;
      },
      signInWithGooglePopup: vi.fn<() => Promise<unknown>>().mockResolvedValue(undefined),
      createUserWithEmailAndPassword: createUserSpy,
      updateProfile: updateProfileSpy,
      signInWithEmailAndPassword: vi.fn<() => Promise<unknown>>().mockResolvedValue(undefined),
      signOut: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    };

    TestBed.configureTestingModule({
      providers: [
        AuthService,
        { provide: FIREBASE_AUTH, useValue: fakeAuth as unknown as Auth },
        { provide: FIREBASE_AUTH_ADAPTER, useValue: fakeAdapter },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('tracks user and authResolved signals from onAuthStateChanged without ReplaySubject', () => {
    const service = TestBed.inject(AuthService);
    expect(service.authResolved()).toBe(false);
    expect(service.user()).toBeNull();

    const fbUser = makeFirebaseUser();
    stateChangedHandler?.(fbUser);

    expect(service.authResolved()).toBe(true);
    expect(service.user()).toEqual({
      uid: 'uid-1',
      email: 'clement@example.com',
      displayName: 'Clement',
      photoURL: 'https://example.com/avatar.png',
      isAnonymous: false,
    });

    stateChangedHandler?.(null);
    expect(service.user()).toBeNull();
  });

  it('waitForAuthReady resolves initial user from auth.currentUser and getIdToken returns token', async () => {
    const fbUser = makeFirebaseUser({ uid: 'uid-ready' });
    fakeAuth.currentUser = fbUser;
    const service = TestBed.inject(AuthService);

    const resolved = await service.waitForAuthReady();
    expect(service.authResolved()).toBe(true);
    expect(resolved?.uid).toBe('uid-ready');
    expect(await service.getIdToken()).toBe('jwt-token-abc');

    fakeAuth.currentUser = null;
    expect(await service.getIdToken()).toBeNull();
  });

  it('updates displayName signal immediately after email registration and unsubscribes on destroy', async () => {
    const createdUser = makeFirebaseUser({ displayName: null });
    createUserSpy.mockResolvedValue({
      user: createdUser,
    } as unknown as UserCredential);

    const service = TestBed.inject(AuthService);
    await service.registerWithEmail('new@example.com', 'secret123', 'New User');

    expect(updateProfileSpy).toHaveBeenCalledWith(createdUser, {
      displayName: 'New User',
    });
    expect(service.user()?.displayName).toBe('New User');

    TestBed.resetTestingModule();
    expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
  });
});
