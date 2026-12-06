import { DestroyRef, InjectionToken, inject, Injectable } from '@angular/core';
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
import { Observable, ReplaySubject, map } from 'rxjs';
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
  private readonly firebaseUser$ = new ReplaySubject<User | null>(1);

  readonly user$: Observable<UserProfile | null> = this.firebaseUser$.pipe(
    map((user) => this.mapFirebaseUser(user)),
  );

  constructor() {
    const unsubscribe = onAuthStateChanged(this.auth, (user) => {
      this.firebaseUser$.next(user);
    });
    this.destroyRef.onDestroy(() => {
      unsubscribe();
      this.firebaseUser$.complete();
    });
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
        this.firebaseUser$.next(credential.user);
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
