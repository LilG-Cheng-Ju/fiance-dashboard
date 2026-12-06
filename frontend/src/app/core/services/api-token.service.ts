import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  ApiTokenCreatePayload,
  ApiTokenCreated,
  ApiTokenItem,
} from '../models/api-token.model';

@Injectable({
  providedIn: 'root',
})
export class ApiTokenService {
  private readonly http = inject(HttpClient);
  private readonly API_URL = '/api/tokens';

  listTokens(): Observable<ApiTokenItem[]> {
    return this.http.get<ApiTokenItem[]>(this.API_URL);
  }

  createToken(payload: ApiTokenCreatePayload): Observable<ApiTokenCreated> {
    return this.http.post<ApiTokenCreated>(this.API_URL, payload);
  }

  revokeToken(tokenId: string): Observable<void> {
    return this.http.delete<void>(`${this.API_URL}/${tokenId}`);
  }
}
