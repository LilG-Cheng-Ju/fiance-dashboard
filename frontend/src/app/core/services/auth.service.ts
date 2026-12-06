import { DestroyRef, InjectionToken, inject, Injectable, signal } from '@angular/core';
import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  GoogleAuthProvider,
  User,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { environment } from '../../../environments/environment';
import { UserProfile } from '../models/user.model';

export const FIREBASE_AUTH = new InjectionToken<Auth>('FIREBASE_AUTH', {
  providedIn: 'root',
  factory: () => {
    const app = getApps().length > 0 ? getApp() : initializeApp(environment.firebaseConfig);
    return getAuth(app);
  },
});

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly auth = inject(FIREBASE_AUTH);
  private readonly destroyRef = inject(DestroyRef);

  private readonly userSignal = signal<UserProfile | null>(null);
  private readonly authResolvedSignal = signal(false);

  readonly user = this.userSignal.asReadonly();
  readonly authResolved = this.authResolvedSignal.asReadonly();

  constructor() {
    const unsubscribe = onAuthStateChanged(this.auth, (user) => {
      this.userSignal.set(this.mapFirebaseUser(user));
      this.authResolvedSignal.set(true);
    });
    this.destroyRef.onDestroy(() => {
      unsubscribe();
    });
  }

  /** Wait until Firebase Auth resolves the initial session state and return the profile. */
  async waitForAuthReady(): Promise<UserProfile | null> {
    await this.auth.authStateReady();
    if (!this.authResolvedSignal()) {
      this.userSignal.set(this.mapFirebaseUser(this.auth.currentUser));
      this.authResolvedSignal.set(true);
    }
    return this.userSignal();
  }

  async loginWithGoogle(): Promise<void> {
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(this.auth, provider);
    } catch (error: unknown) {
      console.error('Google login failed', error);
      throw error;
    }
  }

  async registerWithEmail(email: string, pass: string, name: string): Promise<void> {
    try {
      const credential = await createUserWithEmailAndPassword(this.auth, email, pass);
      // Firebase email signup does not populate displayName automatically.
      if (credential.user) {
        await updateProfile(credential.user, { displayName: name });
        const mapped = this.mapFirebaseUser(credential.user);
        if (mapped) {
          this.userSignal.set({
            ...mapped,
            displayName: name || mapped.displayName,
          });
          this.authResolvedSignal.set(true);
        }
      }
    } catch (error: unknown) {
      console.error('Email registration failed', error);
      throw error;
    }
  }

  async loginWithEmail(email: string, pass: string): Promise<void> {
    try {
      await signInWithEmailAndPassword(this.auth, email, pass);
    } catch (error: unknown) {
      console.error('Email login failed', error);
      throw error;
    }
  }

  async logout(): Promise<void> {
    await signOut(this.auth);
  }

  async getIdToken(): Promise<string | null> {
    await this.auth.authStateReady();
    const user = this.auth.currentUser;
    if (!user) {
      return null;
    }
    try {
      return await user.getIdToken();
    } catch (error: unknown) {
      console.error('Failed to retrieve Firebase ID token', error);
      return null;
    }
  }

  private mapFirebaseUser(user: User | null): UserProfile | null {
    if (!user) return null;
    return {
      uid: user.uid,
      email: user.email || '',
      displayName: user.displayName || 'User',
      photoURL: user.photoURL || '',
      isAnonymous: user.isAnonymous,
    };
  }
}
