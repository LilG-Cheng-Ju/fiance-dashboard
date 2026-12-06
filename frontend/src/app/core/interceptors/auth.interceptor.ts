import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Auth, idToken } from '@angular/fire/auth';
import { switchMap, take } from 'rxjs/operators';

const PUBLIC_ENDPOINTS = ['/market/stock', '/market/rate'];

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (PUBLIC_ENDPOINTS.some((url) => req.url.includes(url))) {
    return next(req);
  }

  const auth = inject(Auth);

  // Take a single emission so HTTP requests complete instead of staying subscribed to token rotations.
  return idToken(auth).pipe(
    take(1),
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