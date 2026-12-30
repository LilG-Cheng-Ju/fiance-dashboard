import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { User, UserRole } from '../models/user.model';

@Injectable({
  providedIn: 'root',
})
export class UserService {
  private http = inject(HttpClient);
  private readonly API_URL = '/api/users';
  private readonly FRIEND_CODE_API_URL = '/api/friend-codes';

  getMe(): Observable<User> {
    return this.http.get<User>(`${this.API_URL}/me`);
  }

  /** Fetch `/api/users/me` bypassing HTTP caches with an optional freshly minted Bearer token. */
  getMeLive(bearerToken?: string): Observable<User> {
    let headers = new HttpHeaders({
      'Cache-Control': 'no-cache, no-store',
      Pragma: 'no-cache',
    });
    if (bearerToken) {
      headers = headers.set('Authorization', `Bearer ${bearerToken}`);
    }
    const params = new HttpParams().set('_live', String(Date.now()));
    return this.http.get<User>(`${this.API_URL}/me`, { headers, params });
  }

  getUsers(
    skip: number = 0,
    limit: number = 20,
    query?: string,
    role?: UserRole,
    sortBy: string = 'created_at',
    order: 'asc' | 'desc' = 'desc'
  ): Observable<User[]> {
    let params = new HttpParams()
      .set('skip', skip)
      .set('limit', limit)
      .set('sort_by', sortBy)
      .set('order', order);

    if (query) {
      params = params.set('q', query);
    }
    if (role) {
      params = params.set('role', role);
    }

    return this.http.get<User[]>(this.API_URL, { params });
  }

  updateUserRole(uid: string, role: UserRole): Observable<User> {
    return this.http.patch<User>(`${this.API_URL}/${uid}/role`, { role });
  }

  updateUserStatus(uid: string, isActive: boolean): Observable<User> {
    return this.http.patch<User>(`${this.API_URL}/${uid}/status`, { is_active: isActive });
  }

  deleteUser(uid: string): Observable<void> {
    return this.http.delete<void>(`${this.API_URL}/${uid}`);
  }

  redeemFriendCode(code: string): Observable<User> {
    return this.http.post<User>(`${this.FRIEND_CODE_API_URL}/redeem`, { code });
  }

  markPromptSeen(): Observable<User> {
    return this.http.post<User>(`${this.API_URL}/me/mark-prompt-seen`, {});
  }
}