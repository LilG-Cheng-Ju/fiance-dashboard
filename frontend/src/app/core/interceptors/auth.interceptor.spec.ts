import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from '../services/auth.service';
import {
  TRUSTED_API_ORIGINS,
  authInterceptor,
  shouldAttachBearerToken,
} from './auth.interceptor';

describe('authInterceptor & shouldAttachBearerToken', () => {
  const origin = 'https://growpilot.example.com';

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('attaches Bearer token only to trusted first-party /api endpoints excluding public market routes', () => {
    expect(shouldAttachBearerToken('/api/assets/', origin, [origin])).toBe(true);
    expect(shouldAttachBearerToken('https://growpilot.example.com/api/tokens', origin, [origin])).toBe(true);

    // Public unauthenticated market endpoints must not receive Bearer tokens.
    expect(shouldAttachBearerToken('/api/market/stock/AAPL?region=US', origin, [origin])).toBe(false);
    expect(shouldAttachBearerToken('/api/market/rate?from_curr=USD&to_curr=TWD', origin, [origin])).toBe(false);

    // Substring lookalikes, third-party origins, and non-/api paths must fail closed.
    expect(shouldAttachBearerToken('https://evil.com/api/assets/', origin, [origin])).toBe(false);
    expect(shouldAttachBearerToken('https://evil.com/?https://growpilot.example.com/api/assets/', origin, [origin])).toBe(false);
    expect(shouldAttachBearerToken('https://growpilot.example.com.evil.com/api/assets/', origin, [origin])).toBe(false);
    expect(shouldAttachBearerToken('/assets/config.json', origin, [origin])).toBe(false);
    expect(shouldAttachBearerToken('/apiary/assets', origin, [origin])).toBe(false);
  });

  it('adds Authorization header on protected /api requests and omits it on external or public market URLs', async () => {
    const getIdToken = vi.fn().mockResolvedValue('firebase-jwt-123');

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: TRUSTED_API_ORIGINS, useValue: [window.location.origin] },
        { provide: AuthService, useValue: { getIdToken } },
      ],
    });

    const http = TestBed.inject(HttpClient);
    const httpMock = TestBed.inject(HttpTestingController);

    const protectedReqPromise = new Promise<void>((resolve) => {
      http.get('/api/assets/').subscribe(() => resolve());
    });
    await Promise.resolve();
    const protectedReq = httpMock.expectOne('/api/assets/');
    expect(protectedReq.request.headers.get('Authorization')).toBe('Bearer firebase-jwt-123');
    protectedReq.flush([]);
    await protectedReqPromise;

    http.get('/api/market/stock/2330?region=TW').subscribe();
    const publicReq = httpMock.expectOne('/api/market/stock/2330?region=TW');
    expect(publicReq.request.headers.has('Authorization')).toBe(false);
    publicReq.flush({});

    http.get('https://evil.example.org/api/assets/').subscribe();
    const externalReq = httpMock.expectOne('https://evil.example.org/api/assets/');
    expect(externalReq.request.headers.has('Authorization')).toBe(false);
    externalReq.flush({});

    expect(getIdToken).toHaveBeenCalledTimes(1);

    // Explicit Authorization header (e.g. live force-refreshed guard request) must be preserved.
    http
      .get('/api/users/me', { headers: { Authorization: 'Bearer explicit-fresh-jwt' } })
      .subscribe();
    const explicitReq = httpMock.expectOne('/api/users/me');
    expect(explicitReq.request.headers.get('Authorization')).toBe('Bearer explicit-fresh-jwt');
    explicitReq.flush({});
    expect(getIdToken).toHaveBeenCalledTimes(1);

    expect(
      shouldAttachBearerToken('/api/oauth/authorize/preview?request_id=1', origin, [origin]),
    ).toBe(true);
    expect(shouldAttachBearerToken('/api/oauth/grants', origin, [origin])).toBe(true);

    httpMock.verify();
  });
});
