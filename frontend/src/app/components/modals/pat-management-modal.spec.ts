import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ApiTokenCreated, ApiTokenItem } from '../../core/models/api-token.model';
import { OAuthGrantItem } from '../../core/models/oauth.model';
import { ApiTokenService } from '../../core/services/api-token.service';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { ModalService } from '../../core/services/modal.service';
import { OAuthService } from '../../core/services/oauth.service';
import { PatManagementModalComponent } from './pat-management-modal';

describe('PatManagementModalComponent', () => {
  const existingToken: ApiTokenItem = {
    id: 'tok-1',
    name: 'Desktop Reader',
    token_prefix: 'fd_pat_abcdef',
    scopes: ['assets:read', 'transactions:read', 'snapshots:read'],
    last_used_at: '2026-12-05T10:00:00',
    expires_at: null,
    revoked_at: null,
    created_at: '2026-12-01T08:00:00',
  };

  const existingGrant: OAuthGrantItem = {
    id: 'grant-1',
    client_id: 'fd_cid_claude',
    client_name: 'Claude Desktop',
    is_dynamic: true,
    scopes: ['assets:read', 'snapshots:read'],
    last_used_at: '2026-12-28T09:00:00Z',
    revoked_at: null,
    created_at: '2026-12-20T08:00:00Z',
  };

  let apiTokenServiceMock: {
    listTokens: ReturnType<typeof vi.fn>;
    createToken: ReturnType<typeof vi.fn>;
    revokeToken: ReturnType<typeof vi.fn>;
  };
  let oauthServiceMock: {
    listGrants: ReturnType<typeof vi.fn>;
    revokeGrant: ReturnType<typeof vi.fn>;
  };
  let modalServiceMock: {
    close: ReturnType<typeof vi.fn>;
  };
  let confirmDialogMock: {
    openConfirm: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    let nextTokenSeq = 1;
    apiTokenServiceMock = {
      listTokens: vi.fn(() => of([existingToken])),
      createToken: vi.fn(
        (payload: { name: string; scopes?: string[]; expires_at?: string | null }) => {
          nextTokenSeq += 1;
          const created: ApiTokenCreated = {
            id: `tok-${nextTokenSeq}`,
            name: payload.name,
            token_prefix: 'fd_pat_new123',
            scopes: payload.scopes ?? [],
            last_used_at: null,
            expires_at: payload.expires_at ?? null,
            revoked_at: null,
            created_at: '2026-12-06T12:00:00',
            plaintext_token: 'fd_pat_new123_secret',
          };
          return of(created);
        },
      ),
      revokeToken: vi.fn(() => of(void 0)),
    };
    oauthServiceMock = {
      listGrants: vi.fn(() => of([existingGrant])),
      revokeGrant: vi.fn(() => of(void 0)),
    };
    modalServiceMock = {
      close: vi.fn(),
    };
    confirmDialogMock = {
      openConfirm: vi.fn().mockResolvedValue(true),
    };

    TestBed.configureTestingModule({
      imports: [PatManagementModalComponent],
      providers: [
        { provide: ApiTokenService, useValue: apiTokenServiceMock },
        { provide: OAuthService, useValue: oauthServiceMock },
        { provide: ModalService, useValue: modalServiceMock },
        { provide: ConfirmDialogService, useValue: confirmDialogMock },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('defaults to MCP tab with Gemini/ChatGPT/Claude/CLI guides and embedded authorized AI connections', async () => {
    const fixture = TestBed.createComponent(PatManagementModalComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('MCP 網址');
    expect(host.textContent).toContain('目前已連線');
    expect(host.textContent).toContain('Claude Desktop');
    expect(host.textContent).toContain('Gemini 自訂連結器');

    const platformTabs = Array.from(host.querySelectorAll<HTMLButtonElement>('.platform-tab'));
    expect(platformTabs.map((b) => b.textContent?.trim())).toEqual([
      expect.stringContaining('Gemini'),
      expect.stringContaining('ChatGPT'),
      expect.stringContaining('Claude'),
      expect.stringContaining('CLI / 桌面'),
    ]);

    platformTabs[3].click();
    fixture.detectChanges();
    expect(host.textContent).toContain('複製 MCP OAuth 設定 JSON');
    expect(fixture.componentInstance.quickStartPrompt()).toContain('/llms.txt');
    expect(fixture.componentInstance.quickStartPrompt()).toContain('/mcp');
  });

  it('switches cleanly to PAT tab, defaults to Read-Only scopes, and exposes OpenAPI fallback', async () => {
    const fixture = TestBed.createComponent(PatManagementModalComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLButtonElement>('#ai-tab-pat')?.click();
    fixture.detectChanges();

    expect(host.textContent).toContain('/gpt-openapi.json');
    expect(fixture.componentInstance.customGptInstructions()).toContain('Market BUY');

    const cmp = fixture.componentInstance;
    cmp.nameControl.setValue('Read Only Client');
    await cmp.createToken();

    expect(apiTokenServiceMock.createToken).toHaveBeenCalledWith({
      name: 'Read Only Client',
      scopes: ['assets:read', 'transactions:read', 'snapshots:read'],
    });

    cmp.scopePreset.set('full');
    cmp.nameControl.setValue('Full Client');
    await cmp.createToken();

    expect(apiTokenServiceMock.createToken).toHaveBeenLastCalledWith({
      name: 'Full Client',
      scopes: [
        'assets:read',
        'assets:write',
        'transactions:read',
        'transactions:write',
        'snapshots:read',
      ],
    });
  });

  it('uses named ConfirmDialogService for PAT revocation without window.confirm', async () => {
    const fixture = TestBed.createComponent(PatManagementModalComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLButtonElement>('#ai-tab-pat')?.click();
    fixture.detectChanges();

    const revokeBtn = host.querySelector<HTMLButtonElement>('#ai-panel-pat .revoke-btn');
    expect(revokeBtn).not.toBeNull();

    confirmDialogMock.openConfirm.mockResolvedValueOnce(false);
    revokeBtn?.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(confirmDialogMock.openConfirm).toHaveBeenCalledTimes(1);
    expect(confirmDialogMock.openConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: 'danger',
        message: expect.stringContaining('Desktop Reader'),
      }),
    );
    expect(apiTokenServiceMock.revokeToken).not.toHaveBeenCalled();

    confirmDialogMock.openConfirm.mockResolvedValueOnce(true);
    revokeBtn?.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(apiTokenServiceMock.revokeToken).toHaveBeenCalledWith('tok-1');
    expect(fixture.componentInstance.activeTokens()).toEqual([]);
  });

  it('prevents native form GET reload on DOM submit for both empty and valid token names', async () => {
    const fixture = TestBed.createComponent(PatManagementModalComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLButtonElement>('#ai-tab-pat')?.click();
    fixture.detectChanges();

    const form = host.querySelector<HTMLFormElement>('form.create-form');
    expect(form).not.toBeNull();
    const nameInput = form!.querySelector<HTMLInputElement>('#pat-token-name');
    const scopeGroup = form!.querySelector<HTMLElement>('.scope-group');
    const expirySelect = form!.querySelector<HTMLSelectElement>('#pat-expiry-select');
    const submitBtn = form!.querySelector<HTMLButtonElement>('.create-submit-btn');
    expect(nameInput).not.toBeNull();
    expect(scopeGroup).not.toBeNull();
    expect(expirySelect).not.toBeNull();
    expect(submitBtn).not.toBeNull();
    expect(
      Boolean(nameInput!.compareDocumentPosition(scopeGroup!) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(
      Boolean(expirySelect!.compareDocumentPosition(submitBtn!) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    const emptySubmit = new Event('submit', { bubbles: true, cancelable: true });
    form!.dispatchEvent(emptySubmit);
    fixture.detectChanges();

    expect(emptySubmit.defaultPrevented).toBe(true);
    expect(apiTokenServiceMock.createToken).not.toHaveBeenCalled();
    expect(host.textContent).toContain('請輸入權杖名稱');

    fixture.componentInstance.nameControl.setValue('DOM Submit Token');
    const validSubmit = new Event('submit', { bubbles: true, cancelable: true });
    form!.dispatchEvent(validSubmit);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(validSubmit.defaultPrevented).toBe(true);
    expect(apiTokenServiceMock.createToken).toHaveBeenCalledWith({
      name: 'DOM Submit Token',
      scopes: ['assets:read', 'transactions:read', 'snapshots:read'],
    });
    expect(host.textContent).toContain('fd_pat_new123_secret');
  });

  it('renders 已過期 badge only for expired PATs (handling UTC and naive ISO timestamps) and keeps revoke working', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-30T08:00:00Z'));

    const expiredUtcToken: ApiTokenItem = {
      ...existingToken,
      id: 'tok-expired-utc',
      name: 'Expired UTC Token',
      expires_at: '2026-12-29T23:59:59Z',
    };
    const expiredNaiveToken: ApiTokenItem = {
      ...existingToken,
      id: 'tok-expired-naive',
      name: 'Expired Naive Token',
      expires_at: '2026-12-30T07:59:59',
    };
    const activeFutureToken: ApiTokenItem = {
      ...existingToken,
      id: 'tok-future',
      name: 'Future Active Token',
      expires_at: '2027-01-15T00:00:00Z',
    };
    const neverExpiresToken: ApiTokenItem = {
      ...existingToken,
      id: 'tok-never',
      name: 'Never Expires Token',
      expires_at: null,
    };

    apiTokenServiceMock.listTokens.mockReturnValue(
      of([expiredUtcToken, expiredNaiveToken, activeFutureToken, neverExpiresToken]),
    );

    const fixture = TestBed.createComponent(PatManagementModalComponent);
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLButtonElement>('#ai-tab-pat')?.click();
    fixture.detectChanges();

    const rows = Array.from(host.querySelectorAll<HTMLElement>('#ai-panel-pat .token-row'));
    expect(rows).toHaveLength(4);

    // Row 0: Expired UTC token
    expect(rows[0].classList.contains('is-expired')).toBe(true);
    expect(rows[0].querySelector('.token-expired-badge')?.textContent?.trim()).toBe('已過期');
    expect(rows[0].textContent).toContain('已於 2026-12-29 到期');
    const expiredRevokeBtn = rows[0].querySelector<HTMLButtonElement>('.revoke-btn');
    expect(expiredRevokeBtn).not.toBeNull();
    expect(expiredRevokeBtn?.disabled).toBe(false);

    // Row 1: Expired naive UTC token
    expect(rows[1].classList.contains('is-expired')).toBe(true);
    expect(rows[1].querySelector('.token-expired-badge')?.textContent?.trim()).toBe('已過期');

    // Row 2: Active future token
    expect(rows[2].classList.contains('is-expired')).toBe(false);
    expect(rows[2].querySelector('.token-expired-badge')).toBeNull();
    expect(rows[2].textContent).toContain('到期 2027-01-15');

    // Row 3: Never-expires token
    expect(rows[3].classList.contains('is-expired')).toBe(false);
    expect(rows[3].querySelector('.token-expired-badge')).toBeNull();
    expect(rows[3].textContent).not.toContain('到期');

    // Revoking an expired token removes it cleanly after confirmation
    confirmDialogMock.openConfirm.mockResolvedValueOnce(true);
    await fixture.componentInstance.requestRevoke(expiredUtcToken);
    fixture.detectChanges();

    expect(confirmDialogMock.openConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: 'danger',
        message: expect.stringContaining('Expired UTC Token'),
      }),
    );
    expect(apiTokenServiceMock.revokeToken).toHaveBeenCalledWith('tok-expired-utc');
    expect(fixture.componentInstance.activeTokens().map((t) => t.id)).toEqual([
      'tok-expired-naive',
      'tok-future',
      'tok-never',
    ]);
  });

  it('sends accurate future UTC expires_at ISO timestamps when selecting 30, 90, or 365 day expiry', async () => {
    vi.useFakeTimers();
    const baseTimeMs = Date.UTC(2026, 11, 30, 8, 0, 0);
    vi.setSystemTime(new Date(baseTimeMs));

    const fixture = TestBed.createComponent(PatManagementModalComponent);
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLButtonElement>('#ai-tab-pat')?.click();
    fixture.detectChanges();

    const selectEl = host.querySelector<HTMLSelectElement>('#pat-expiry-select')!;
    const cmp = fixture.componentInstance;

    for (const days of ['30', '90', '365'] as const) {
      selectEl.value = days;
      selectEl.dispatchEvent(new Event('change'));
      fixture.detectChanges();

      expect(cmp.expiryOption()).toBe(days);

      cmp.nameControl.setValue(`Token ${days}d`);
      await cmp.createToken();

      const expectedIso = new Date(baseTimeMs + Number(days) * 24 * 60 * 60 * 1000).toISOString();
      expect(apiTokenServiceMock.createToken).toHaveBeenLastCalledWith({
        name: `Token ${days}d`,
        scopes: ['assets:read', 'transactions:read', 'snapshots:read'],
        expires_at: expectedIso,
      });
    }

    // Switching back to 'never' omits expires_at
    selectEl.value = 'never';
    selectEl.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    cmp.nameControl.setValue('Token Never');
    await cmp.createToken();

    const lastPayload = apiTokenServiceMock.createToken.mock.calls.at(-1)?.[0] as Record<
      string,
      unknown
    >;
    expect(lastPayload['name']).toBe('Token Never');
    expect('expires_at' in lastPayload).toBe(false);
  });

  it('supports keyboard roving tabindex across platform guide tabs', async () => {
    const fixture = TestBed.createComponent(PatManagementModalComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>('.platform-tab'));
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');

    const focusSpy1 = vi.spyOn(tabs[1], 'focus');
    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
    fixture.detectChanges();
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(focusSpy1).toHaveBeenCalledTimes(1);

    const focusSpyLast = vi.spyOn(tabs[tabs.length - 1], 'focus');
    tabs[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', cancelable: true }));
    fixture.detectChanges();
    expect(tabs[tabs.length - 1].getAttribute('aria-selected')).toBe('true');
    expect(focusSpyLast).toHaveBeenCalledTimes(1);

    const focusSpy0 = vi.spyOn(tabs[0], 'focus');
    tabs[tabs.length - 1].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', cancelable: true }),
    );
    fixture.detectChanges();
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(focusSpy0).toHaveBeenCalledTimes(1);
  });
});
