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
    apiTokenServiceMock = {
      listTokens: vi.fn(() => of([existingToken])),
      createToken: vi.fn((payload: { name: string; scopes?: string[] }) => {
        const created: ApiTokenCreated = {
          id: 'tok-2',
          name: payload.name,
          token_prefix: 'fd_pat_new123',
          scopes: payload.scopes ?? [],
          last_used_at: null,
          expires_at: null,
          revoked_at: null,
          created_at: '2026-12-06T12:00:00',
          plaintext_token: 'fd_pat_new123_secret',
        };
        return of(created);
      }),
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
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('defaults to MCP tab with Gemini/ChatGPT/Claude/CLI guides and embedded authorized AI connections', async () => {
    const fixture = TestBed.createComponent(PatManagementModalComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('Remote MCP 端點');
    expect(host.textContent).toContain('已授權 AI 連線');
    expect(host.textContent).toContain('Claude Desktop');
    expect(host.textContent).toContain('Gemini 連線工具設定');

    const platformTabs = Array.from(host.querySelectorAll<HTMLButtonElement>('.platform-tab'));
    expect(platformTabs.map((b) => b.textContent?.trim())).toEqual([
      expect.stringContaining('Gemini'),
      expect.stringContaining('ChatGPT'),
      expect.stringContaining('Claude'),
      expect.stringContaining('CLI / 桌面工具'),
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

    const revokeBtn = host.querySelector<HTMLButtonElement>('.revoke-btn');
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
});
