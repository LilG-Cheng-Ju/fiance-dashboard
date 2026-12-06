import { TestBed } from '@angular/core/testing';
import type { Auth, User, UserCredential } from 'firebase/auth';
import { vi } from 'vitest';

const authMockState = vi.hoisted(() => ({
  stateChangedHandler: null as ((user: User | null) => void) | null,
  unsubscribe: vi.fn(),
  signInWithPopup: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  updateProfile: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('firebase/auth', () => {
  class MockGoogleAuthProvider {}
  return {
    GoogleAuthProvider: MockGoogleAuthProvider,
    getAuth: vi.fn(),
    onAuthStateChanged: vi.fn((_auth: Auth, cb: (user: User | null) => void) => {
      authMockState.stateChangedHandler = cb;
      return authMockState.unsubscribe;
    }),
    signInWithPopup: authMockState.signInWithPopup,
    signInWithEmailAndPassword: authMockState.signInWithEmailAndPassword,
    createUserWithEmailAndPassword: authMockState.createUserWithEmailAndPassword,
    updateProfile: authMockState.updateProfile,
    signOut: authMockState.signOut,
  };
});

import { AuthService, FIREBASE_AUTH } from './auth.service';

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
  let fakeAuth: {
    currentUser: User | null;
    authStateReady: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    authMockState.stateChangedHandler = null;
    authMockState.unsubscribe.mockReset();
    authMockState.signInWithPopup.mockReset().mockResolvedValue(undefined);
    authMockState.signInWithEmailAndPassword.mockReset().mockResolvedValue(undefined);
    authMockState.createUserWithEmailAndPassword.mockReset();
    authMockState.updateProfile.mockReset().mockResolvedValue(undefined);
    authMockState.signOut.mockReset().mockResolvedValue(undefined);

    fakeAuth = {
      currentUser: null,
      authStateReady: vi.fn().mockResolvedValue(undefined),
    };

    TestBed.configureTestingModule({
      providers: [
        AuthService,
        { provide: FIREBASE_AUTH, useValue: fakeAuth as unknown as Auth },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('tracks user and authResolved signals from onAuthStateChanged without ReplaySubject', async () => {
    const service = TestBed.inject(AuthService);
    expect(service.authResolved()).toBe(false);
    expect(service.user()).toBeNull();

    const fbUser = makeFirebaseUser();
    authMockState.stateChangedHandler?.(fbUser);

    expect(service.authResolved()).toBe(true);
    expect(service.user()).toEqual({
      uid: 'uid-1',
      email: 'clement@example.com',
      displayName: 'Clement',
      photoURL: 'https://example.com/avatar.png',
      isAnonymous: false,
    });

    authMockState.stateChangedHandler?.(null);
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
    authMockState.createUserWithEmailAndPassword.mockResolvedValue({
      user: createdUser,
    } as unknown as UserCredential);

    const service = TestBed.inject(AuthService);
    await service.registerWithEmail('new@example.com', 'secret123', 'New User');

    expect(authMockState.updateProfile).toHaveBeenCalledWith(createdUser, {
      displayName: 'New User',
    });
    expect(service.user()?.displayName).toBe('New User');

    TestBed.resetTestingModule();
    expect(authMockState.unsubscribe).toHaveBeenCalledTimes(1);
  });
});
