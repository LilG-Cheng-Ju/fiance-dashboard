import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';
import {
  OAuthAuthorizeDecisionResponse,
  OAuthAuthorizePreview,
} from '../../core/models/oauth.model';
import { User, UserProfile, UserRole } from '../../core/models/user.model';
import { OAuthService } from '../../core/services/oauth.service';
import { AuthStore } from '../../core/store/auth.store';
import { OAUTH_EXTERNAL_REDIRECT } from '../../core/utils/oauth-redirect.utils';
import { OAuthConsentPageComponent } from './oauth-consent';

function makePreview(overrides: Partial<OAuthAuthorizePreview> = {}): OAuthAuthorizePreview {
  return {
    request_id: 'req-123',
    client_id: 'fd_cid_abc',
    client_name: 'Claude Desktop',
    redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
    redirect_host: 'claude.ai',
    is_dynamic: true,
    requested_scopes: [
      'assets:read',
      'assets:write',
      'transactions:read',
      'transactions:write',
      'snapshots:read',
    ],
    available_scopes: [
      'assets:read',
      'assets:write',
      'transactions:read',
      'transactions:write',
      'snapshots:read',
    ],
    resource: 'https://api.example.com/mcp',
    expires_at: '2026-12-29T10:00:00Z',
    ...overrides,
  };
}

describe('OAuthConsentPageComponent', () => {
  let getAuthorizePreviewMock: ReturnType<typeof vi.fn>;
  let submitAuthorizeDecisionMock: ReturnType<typeof vi.fn>;
  let consumeGuardErrorMock: ReturnType<typeof vi.fn>;
  let externalRedirectMock: ReturnType<typeof vi.fn>;
  let logoutMock: ReturnType<typeof vi.fn>;

  function configure(requestId: string | null = 'req-123') {
    getAuthorizePreviewMock = vi.fn(() => of(makePreview()));
    submitAuthorizeDecisionMock = vi.fn(() =>
      of({
        redirect_to: 'https://claude.ai/api/mcp/auth_callback?code=fd_ocd_1&state=s1',
      } satisfies OAuthAuthorizeDecisionResponse),
    );
    consumeGuardErrorMock = vi.fn(() => null);
    externalRedirectMock = vi.fn();
    logoutMock = vi.fn().mockResolvedValue(undefined);

    TestBed.configureTestingModule({
      imports: [OAuthConsentPageComponent],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: convertToParamMap(requestId ? { request_id: requestId } : {}),
            },
          },
        },
        {
          provide: OAuthService,
          useValue: {
            getAuthorizePreview: getAuthorizePreviewMock,
            submitAuthorizeDecision: submitAuthorizeDecisionMock,
            consumeGuardError: consumeGuardErrorMock,
          },
        },
        {
          provide: AuthStore,
          useValue: {
            user: signal<UserProfile | null>({
              uid: 'uid-1',
              email: 'owner@example.com',
              displayName: 'Owner',
              photoURL: '',
              isAnonymous: false,
            }),
            backendUser: signal<User | null>({
              uid: 'uid-1',
              email: 'owner@example.com',
              role: UserRole.OWNER,
              is_active: true,
              created_at: '2026-01-01T00:00:00Z',
            }),
            logout: logoutMock,
          },
        },
        {
          provide: OAUTH_EXTERNAL_REDIRECT,
          useValue: externalRedirectMock,
        },
      ],
    });
  }

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('renders anti-phishing client_name as plain text, redirect_host, dynamic warning, and scope checkboxes', async () => {
    configure('req-123');
    const xssName = '<img src=x onerror=alert(1)> Evil App';
    getAuthorizePreviewMock.mockReturnValueOnce(
      of(
        makePreview({
          client_name: xssName,
          is_dynamic: true,
          requested_scopes: ['assets:read', 'assets:write', 'unknown:scope'],
        }),
      ),
    );

    const fixture = TestBed.createComponent(OAuthConsentPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.client-name')?.textContent?.trim()).toBe(xssName);
    expect(host.querySelectorAll('img')).toHaveLength(0);
    expect(host.querySelector('.redirect-host')?.textContent?.trim()).toBe('claude.ai');
    expect(host.querySelector('.dynamic-warning')).not.toBeNull();
    expect(host.textContent).toContain('未驗證動態應用');
    expect(host.textContent).toContain('owner@example.com');

    // Only requested_scopes ∩ known 5 should render
    const checkboxes = host.querySelectorAll<HTMLInputElement>('.scope-checkbox');
    expect(checkboxes).toHaveLength(2);
    expect(checkboxes[0].checked).toBe(true);
    expect(checkboxes[1].checked).toBe(true);
  });

  it('allows unchecking write scopes for read-only grant, disables approve at 0 scopes, and locks in-flight duplicate clicks', async () => {
    configure('req-123');
    const decision$ = new Subject<OAuthAuthorizeDecisionResponse>();
    submitAuthorizeDecisionMock.mockReturnValueOnce(decision$.asObservable());

    const fixture = TestBed.createComponent(OAuthConsentPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    const host = fixture.nativeElement as HTMLElement;

    // Uncheck write scopes
    cmp.toggleScope('assets:write');
    cmp.toggleScope('transactions:write');
    fixture.detectChanges();

    expect(cmp.approvedScopes()).toEqual(['assets:read', 'transactions:read', 'snapshots:read']);

    // Uncheck remaining scopes -> approve disabled
    cmp.toggleScope('assets:read');
    cmp.toggleScope('transactions:read');
    cmp.toggleScope('snapshots:read');
    fixture.detectChanges();
    expect(host.querySelector<HTMLButtonElement>('.approve-btn')?.disabled).toBe(true);
    expect(host.textContent).toContain('請至少勾選一項權限才能允許授權');

    // Re-check read-only scopes and click approve twice while in-flight
    cmp.toggleScope('assets:read');
    cmp.toggleScope('snapshots:read');
    fixture.detectChanges();

    const approveBtn = host.querySelector<HTMLButtonElement>('.approve-btn')!;
    approveBtn.click();
    approveBtn.click();
    fixture.detectChanges();

    expect(submitAuthorizeDecisionMock).toHaveBeenCalledTimes(1);
    expect(submitAuthorizeDecisionMock).toHaveBeenCalledWith({
      request_id: 'req-123',
      decision: 'approve',
      approved_scopes: ['assets:read', 'snapshots:read'],
    });
    expect(approveBtn.disabled).toBe(true);
    expect(host.querySelector<HTMLButtonElement>('.deny-btn')?.disabled).toBe(true);

    decision$.next({
      redirect_to: 'https://claude.ai/api/mcp/auth_callback?code=fd_ocd_ok&state=xyz',
    });
    decision$.complete();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(externalRedirectMock).toHaveBeenCalledWith(
      'https://claude.ai/api/mcp/auth_callback?code=fd_ocd_ok&state=xyz',
    );
    expect(cmp.decisionCompleted()).toBe(true);
    expect(approveBtn.disabled).toBe(true);
  });

  it('sends empty approved_scopes on deny and rejects unsafe redirect_to URLs without navigating', async () => {
    configure('req-123');
    submitAuthorizeDecisionMock.mockReturnValueOnce(
      of({ redirect_to: 'javascript:alert(1)?code=bad' }),
    );

    const fixture = TestBed.createComponent(OAuthConsentPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLButtonElement>('.deny-btn')?.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(submitAuthorizeDecisionMock).toHaveBeenCalledWith({
      request_id: 'req-123',
      decision: 'deny',
      approved_scopes: [],
    });
    expect(externalRedirectMock).not.toHaveBeenCalled();
    expect(host.querySelector('.error-banner')?.textContent).toContain('回呼網址驗證失敗');
  });

  it('handles missing request_id without API call and renders 401, 403, 404, 410 error states with recovery actions', async () => {
    // Missing request_id -> 404 without calling API
    configure(null);
    let fixture = TestBed.createComponent(OAuthConsentPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(getAuthorizePreviewMock).not.toHaveBeenCalled();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('找不到授權請求');
    TestBed.resetTestingModule();

    // Guard-flagged 403 -> forbidden state without calling preview + switchAccount preserves returnUrl
    configure('req-forbid');
    consumeGuardErrorMock.mockReturnValueOnce('forbidden');
    fixture = TestBed.createComponent(OAuthConsentPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(getAuthorizePreviewMock).not.toHaveBeenCalled();
    const host403 = fixture.nativeElement as HTMLElement;
    expect(host403.textContent).toContain('帳號無法進行此授權');
    host403.querySelector<HTMLButtonElement>('button.btn-primary')?.click();
    expect(logoutMock).toHaveBeenCalledWith('/oauth/consent?request_id=req-forbid');
    TestBed.resetTestingModule();

    // 401 -> unauthorized with 重新登入
    configure('req-401');
    getAuthorizePreviewMock.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 401 })),
    );
    fixture = TestBed.createComponent(OAuthConsentPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('重新登入');
    TestBed.resetTestingModule();

    // 410 -> expired
    configure('req-410');
    getAuthorizePreviewMock.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 410 })),
    );
    fixture = TestBed.createComponent(OAuthConsentPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('授權請求已過期或已使用');
  });
});
