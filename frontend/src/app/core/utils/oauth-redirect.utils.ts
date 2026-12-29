import { InjectionToken } from '@angular/core';

export type ExternalRedirectFn = (url: string) => void;

/** Injectable external browser redirect wrapper so OAuth consent redirects stay testable in Vitest. */
export const OAUTH_EXTERNAL_REDIRECT = new InjectionToken<ExternalRedirectFn>(
  'OAUTH_EXTERNAL_REDIRECT',
  {
    providedIn: 'root',
    factory: () => (url: string) => {
      window.location.assign(url);
    },
  },
);

const BLOCKED_PROTOCOLS = new Set([
  'javascript:',
  'data:',
  'file:',
  'vbscript:',
  'blob:',
  'about:',
]);

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function isLoopbackHttp(parsed: URL): boolean {
  return parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
}

/**
 * Validate an OAuth `redirect_to` callback URL returned by `POST /api/oauth/authorize/decision`.
 *
 * Defense-in-depth invariants:
 * - Rejects empty values, leading/trailing whitespace, control characters, fragments, and userinfo.
 * - Unconditionally blocks dangerous protocols (`javascript:`, `data:`, `file:`, `vbscript:`, `blob:`, `about:`).
 * - Rejects non-loopback `http://` URLs.
 * - Requires `code` or `error` in the query string.
 * - Compares `protocol`, `host` (hostname + port), and `pathname` against `expectedRedirectUri`
 *   (never `.origin`, so custom schemes such as `cursor://` whose `.origin` is `"null"` stay supported
 *   when explicitly present in the server-verified preview).
 */
export function isSafeOAuthRedirectUrl(
  rawUrl: string | null | undefined,
  expectedRedirectUri?: string | null,
): boolean {
  if (!rawUrl || rawUrl !== rawUrl.trim() || hasControlChar(rawUrl) || rawUrl.includes('#')) {
    return false;
  }

  let target: URL;
  try {
    target = new URL(rawUrl);
  } catch {
    return false;
  }

  if (BLOCKED_PROTOCOLS.has(target.protocol) || target.hash || target.username || target.password) {
    return false;
  }

  if (target.protocol === 'http:' && !isLoopbackHttp(target)) {
    return false;
  }

  if (target.protocol === 'https:' && !target.hostname) {
    return false;
  }

  if (!target.searchParams.has('code') && !target.searchParams.has('error')) {
    return false;
  }

  if (expectedRedirectUri !== undefined && expectedRedirectUri !== null) {
    if (
      !expectedRedirectUri ||
      expectedRedirectUri !== expectedRedirectUri.trim() ||
      hasControlChar(expectedRedirectUri) ||
      expectedRedirectUri.includes('#')
    ) {
      return false;
    }

    let expected: URL;
    try {
      expected = new URL(expectedRedirectUri);
    } catch {
      return false;
    }

    if (
      BLOCKED_PROTOCOLS.has(expected.protocol) ||
      expected.hash ||
      expected.username ||
      expected.password
    ) {
      return false;
    }

    if (expected.protocol === 'http:' && !isLoopbackHttp(expected)) {
      return false;
    }

    if (
      target.protocol !== expected.protocol ||
      target.host.toLowerCase() !== expected.host.toLowerCase() ||
      target.pathname !== expected.pathname
    ) {
      return false;
    }

    for (const [key, value] of expected.searchParams.entries()) {
      if (!target.searchParams.getAll(key).includes(value)) {
        return false;
      }
    }

    return true;
  }

  return target.protocol === 'https:' || isLoopbackHttp(target);
}
