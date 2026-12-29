import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable } from 'rxjs';
import {
  OAuthAuthorizeDecisionPayload,
  OAuthAuthorizeDecisionResponse,
  OAuthAuthorizePreview,
  OAuthGrantItem,
} from '../models/oauth.model';

export type OAuthGuardError = 'forbidden' | null;

/** API client for interactive OAuth 2.1 consent and connected-app grant management. */
@Injectable({
  providedIn: 'root',
})
export class OAuthService {
  private readonly http = inject(HttpClient);
  private readonly API_URL = '/api/oauth';
  private readonly guardErrorSignal = signal<OAuthGuardError>(null);

  readonly guardError = this.guardErrorSignal.asReadonly();

  setGuardError(error: OAuthGuardError): void {
    this.guardErrorSignal.set(error);
  }

  consumeGuardError(): OAuthGuardError {
    const current = this.guardErrorSignal();
    this.guardErrorSignal.set(null);
    return current;
  }

  getAuthorizePreview(requestId: string): Observable<OAuthAuthorizePreview> {
    const params = new HttpParams().set('request_id', requestId);
    return this.http.get<OAuthAuthorizePreview>(`${this.API_URL}/authorize/preview`, { params });
  }

  submitAuthorizeDecision(
    payload: OAuthAuthorizeDecisionPayload,
  ): Observable<OAuthAuthorizeDecisionResponse> {
    return this.http.post<OAuthAuthorizeDecisionResponse>(
      `${this.API_URL}/authorize/decision`,
      payload,
    );
  }

  listGrants(): Observable<OAuthGrantItem[]> {
    return this.http.get<OAuthGrantItem[]>(`${this.API_URL}/grants`);
  }

  revokeGrant(grantId: string): Observable<void> {
    return this.http.delete<void>(`${this.API_URL}/grants/${encodeURIComponent(grantId)}`);
  }
}
