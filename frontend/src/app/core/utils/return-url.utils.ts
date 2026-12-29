import { Router, UrlTree } from '@angular/router';

const MAX_RETURN_URL_LENGTH = 2048;
const ALLOWED_RETURN_PATHS = new Set(['/oauth/consent', '/dashboard', '/admin/users']);

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Strictly validate a relative in-app `returnUrl` against open redirects,
 * scheme tricks, path traversal, and login loops.
 */
export function isSafeReturnUrl(raw: string | null | undefined): boolean {
  const trimmed = raw?.trim() ?? '';
  if (
    !trimmed ||
    trimmed.length > MAX_RETURN_URL_LENGTH ||
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    trimmed.includes('\\') ||
    hasControlChar(trimmed)
  ) {
    return false;
  }

  const baseOrigin =
    typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null'
      ? window.location.origin
      : 'https://growpilot.local';

  let parsed: URL;
  try {
    parsed = new URL(trimmed, baseOrigin);
  } catch {
    return false;
  }

  if (parsed.origin !== baseOrigin) {
    return false;
  }

  return ALLOWED_RETURN_PATHS.has(parsed.pathname);
}

/**
 * Resolve a validated in-app `returnUrl` or return the fallback (`/dashboard`).
 */
export function resolveSafeReturnUrl(
  raw: string | null | undefined,
  fallback = '/dashboard',
): string {
  const trimmed = raw?.trim() ?? '';
  return isSafeReturnUrl(trimmed) ? trimmed : fallback;
}

/** Return true for auth or OAuth consent routes that should stay free of unrelated app notices. */
export function isAuthOrConsentRoute(url: string): boolean {
  return (
    url === '/login' ||
    url.startsWith('/login?') ||
    url.startsWith('/login/') ||
    url === '/oauth' ||
    url.startsWith('/oauth/') ||
    url.startsWith('/oauth?')
  );
}

/** Build a `/login` UrlTree preserving a strictly validated non-default `?returnUrl=` target. */
export function buildLoginRedirectTree(
  router: Router,
  rawUrl: string | undefined,
  options: { reauth?: boolean } = {},
): UrlTree {
  const safeReturnUrl = resolveSafeReturnUrl(rawUrl, '');
  const queryParams: Record<string, string> = {};
  if (safeReturnUrl && safeReturnUrl !== '/dashboard') {
    queryParams['returnUrl'] = safeReturnUrl;
  }
  if (options.reauth) {
    queryParams['reauth'] = '1';
  }
  return Object.keys(queryParams).length > 0
    ? router.createUrlTree(['/login'], { queryParams })
    : router.createUrlTree(['/login']);
}
