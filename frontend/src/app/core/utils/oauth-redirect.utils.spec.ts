import { isSafeOAuthRedirectUrl } from './oauth-redirect.utils';

describe('oauth-redirect.utils', () => {
  it('accepts exact protocol + host + pathname match with code or error for https, loopback http, and custom schemes', () => {
    expect(
      isSafeOAuthRedirectUrl(
        'https://claude.ai/api/mcp/auth_callback?code=fd_ocd_1&state=s1',
        'https://claude.ai/api/mcp/auth_callback',
      ),
    ).toBe(true);

    expect(
      isSafeOAuthRedirectUrl(
        'https://claude.ai/api/mcp/auth_callback?error=access_denied&state=s1',
        'https://claude.ai/api/mcp/auth_callback',
      ),
    ).toBe(true);

    expect(
      isSafeOAuthRedirectUrl(
        'http://127.0.0.1:49152/callback?code=fd_ocd_2&state=s2',
        'http://127.0.0.1:49152/callback',
      ),
    ).toBe(true);

    expect(
      isSafeOAuthRedirectUrl(
        'cursor://anysphere.cursor-mcp/oauth/callback?code=fd_ocd_3&state=s3',
        'cursor://anysphere.cursor-mcp/oauth/callback',
      ),
    ).toBe(true);

    expect(
      isSafeOAuthRedirectUrl(
        'http://localhost:8765/oauth/cb?foo=bar&code=123',
        'http://localhost:8765/oauth/cb?foo=bar',
      ),
    ).toBe(true);
  });

  it('rejects dangerous protocols, missing code/error, mismatches, non-loopback http, fragments, and userinfo', () => {
    const expected = 'https://claude.ai/api/mcp/auth_callback';

    expect(isSafeOAuthRedirectUrl('javascript:alert(1)?code=1', expected)).toBe(false);
    expect(isSafeOAuthRedirectUrl('data:text/html,<script>alert(1)</script>?code=1', expected)).toBe(
      false,
    );
    expect(isSafeOAuthRedirectUrl('vbscript:msgbox(1)?code=1', expected)).toBe(false);
    expect(isSafeOAuthRedirectUrl('file:///etc/passwd?code=1', expected)).toBe(false);
    expect(isSafeOAuthRedirectUrl('blob:https://claude.ai/123?code=1', expected)).toBe(false);
    expect(isSafeOAuthRedirectUrl('about:blank?code=1', expected)).toBe(false);

    // Missing both code and error params
    expect(isSafeOAuthRedirectUrl('https://claude.ai/api/mcp/auth_callback?state=s1', expected)).toBe(
      false,
    );

    // Host / scheme / port / pathname mismatch
    expect(
      isSafeOAuthRedirectUrl('https://evil.example/api/mcp/auth_callback?code=1', expected),
    ).toBe(false);
    expect(isSafeOAuthRedirectUrl('https://claude.ai/other?code=1', expected)).toBe(false);
    expect(
      isSafeOAuthRedirectUrl('https://claude.ai:8443/api/mcp/auth_callback?code=1', expected),
    ).toBe(false);
    expect(
      isSafeOAuthRedirectUrl('http://claude.ai/api/mcp/auth_callback?code=1', expected),
    ).toBe(false);

    // Non-loopback plain HTTP
    expect(
      isSafeOAuthRedirectUrl(
        'http://example.com/callback?code=1',
        'http://example.com/callback',
      ),
    ).toBe(false);

    // Fragment, userinfo, whitespace, control characters
    expect(
      isSafeOAuthRedirectUrl('https://claude.ai/api/mcp/auth_callback?code=1#frag', expected),
    ).toBe(false);
    expect(
      isSafeOAuthRedirectUrl('https://user@claude.ai/api/mcp/auth_callback?code=1', expected),
    ).toBe(false);
    expect(
      isSafeOAuthRedirectUrl(' https://claude.ai/api/mcp/auth_callback?code=1', expected),
    ).toBe(false);
    expect(
      isSafeOAuthRedirectUrl('https://claude.ai/api/mcp/auth_callback?code=1\r\n', expected),
    ).toBe(false);

    // Missing static query parameter registered on expected redirect_uri
    expect(
      isSafeOAuthRedirectUrl(
        'https://claude.ai/api/mcp/auth_callback?code=1',
        'https://claude.ai/api/mcp/auth_callback?tenant=abc',
      ),
    ).toBe(false);
  });
});
