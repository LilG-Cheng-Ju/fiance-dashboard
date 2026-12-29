import { HttpInterceptorFn } from '@angular/common/http';
import { InjectionToken, inject } from '@angular/core';
import { from } from 'rxjs';
import { switchMap } from 'rxjs/operators';
import { AuthService } from '../services/auth.service';

export const TRUSTED_API_ORIGINS = new InjectionToken<readonly string[]>('TRUSTED_API_ORIGINS', {
  providedIn: 'root',
  factory: () =>
    typeof window !== 'undefined' && window.location?.origin ? [window.location.origin] : [],
});

const PUBLIC_API_PREFIXES: readonly string[] = ['/api/market/stock/', '/api/market/rate'];

/**
 * Determine whether an outbound HTTP request targets a trusted first-party `/api`
 * endpoint that requires a Bearer token (excluding public market quote/FX routes).
 */
export function shouldAttachBearerToken(
  reqUrl: string,
  baseOrigin: string,
  trustedOrigins: readonly string[],
): boolean {
  if (!baseOrigin || trustedOrigins.length === 0) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(reqUrl, baseOrigin);
  } catch {
    return false;
  }

  if (!trustedOrigins.includes(parsed.origin)) {
    return false;
  }

  const pathname = parsed.pathname;
  if (pathname !== '/api' && !pathname.startsWith('/api/')) {
    return false;
  }

  if (
    PUBLIC_API_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(prefix),
    )
  ) {
    return false;
  }

  return true;
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const trustedOrigins = inject(TRUSTED_API_ORIGINS);
  const baseOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : trustedOrigins[0] ?? '';

  if (req.headers.has('Authorization')) {
    return next(req);
  }

  if (!shouldAttachBearerToken(req.url, baseOrigin, trustedOrigins)) {
    return next(req);
  }

  const authService = inject(AuthService);

  return from(authService.getIdToken()).pipe(
    switchMap((token) => {
      if (token) {
        const authReq = req.clone({
          headers: req.headers.set('Authorization', `Bearer ${token}`),
        });
        return next(authReq);
      }

      return next(req);
    }),
  );
};
