import { inject, Injectable } from '@angular/core';
import {
  Auth,
  GoogleAuthProvider,
  User,
  authState,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from '@angular/fire/auth';
import { map, Observable } from 'rxjs';
import { UserProfile } from '../models/user.model';

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private auth = inject(Auth);

  readonly user$: Observable<UserProfile | null> = authState(this.auth).pipe(
    map((user) => this.mapFirebaseUser(user)),
  );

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
    const user = this.auth.currentUser;
    return user ? user.getIdToken() : null;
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
