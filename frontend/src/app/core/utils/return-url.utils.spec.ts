import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import {
  buildLoginRedirectTree,
  isAuthOrConsentRoute,
  isSafeReturnUrl,
  resolveSafeReturnUrl,
} from './return-url.utils';

describe('return-url.utils', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([])],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('preserves allowlisted in-app paths including /oauth/consent query parameters', () => {
    expect(isSafeReturnUrl('/oauth/consent?request_id=req-123')).toBe(true);
    expect(resolveSafeReturnUrl('/oauth/consent?request_id=req-123')).toBe(
      '/oauth/consent?request_id=req-123',
    );
    expect(resolveSafeReturnUrl('  /admin/users  ')).toBe('/admin/users');
    expect(resolveSafeReturnUrl('/dashboard')).toBe('/dashboard');
  });

  it('rejects open redirects, non-allowlisted paths, oversized URLs, control chars, and /login loops', () => {
    expect(resolveSafeReturnUrl('')).toBe('/dashboard');
    expect(resolveSafeReturnUrl(null)).toBe('/dashboard');
    expect(resolveSafeReturnUrl('https://evil.example/phish')).toBe('/dashboard');
    expect(resolveSafeReturnUrl('//evil.example/phish')).toBe('/dashboard');
    expect(resolveSafeReturnUrl('/\\evil.example/phish')).toBe('/dashboard');
    expect(resolveSafeReturnUrl('/oauth/consent\nSet-Cookie: a=1')).toBe('/dashboard');
    expect(resolveSafeReturnUrl('javascript:alert(1)')).toBe('/dashboard');
    expect(resolveSafeReturnUrl('/login')).toBe('/dashboard');
    expect(resolveSafeReturnUrl('/login?returnUrl=/dashboard')).toBe('/dashboard');
    expect(resolveSafeReturnUrl('/unknown/path')).toBe('/dashboard');
    expect(resolveSafeReturnUrl(`/oauth/consent?request_id=${'a'.repeat(2100)}`)).toBe(
      '/dashboard',
    );
  });

  it('builds /login redirect UrlTree with returnUrl only for non-default safe targets and supports reauth flag', () => {
    const router = TestBed.inject(Router);

    expect(buildLoginRedirectTree(router, '/dashboard').toString()).toBe('/login');
    expect(buildLoginRedirectTree(router, '/').toString()).toBe('/login');
    expect(buildLoginRedirectTree(router, '//evil.example').toString()).toBe('/login');
    expect(
      buildLoginRedirectTree(router, '/oauth/consent?request_id=abc-1').toString(),
    ).toBe('/login?returnUrl=%2Foauth%2Fconsent%3Frequest_id%3Dabc-1');
    expect(
      buildLoginRedirectTree(router, '/oauth/consent?request_id=abc-1', {
        reauth: true,
      }).toString(),
    ).toBe('/login?returnUrl=%2Foauth%2Fconsent%3Frequest_id%3Dabc-1&reauth=1');
  });

  it('detects auth and OAuth consent routes', () => {
    expect(isAuthOrConsentRoute('/login')).toBe(true);
    expect(isAuthOrConsentRoute('/login?returnUrl=%2Foauth%2Fconsent')).toBe(true);
    expect(isAuthOrConsentRoute('/oauth/consent?request_id=1')).toBe(true);
    expect(isAuthOrConsentRoute('/dashboard')).toBe(false);
  });
});
