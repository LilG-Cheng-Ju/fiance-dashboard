import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { OAuthGrantItem } from '../../core/models/oauth.model';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { OAuthService } from '../../core/services/oauth.service';
import { OAuthGrantsPanelComponent } from './oauth-grants-panel';

describe('OAuthGrantsPanelComponent', () => {
  const activeGrant: OAuthGrantItem = {
    id: 'grant-1',
    client_id: 'fd_cid_1',
    client_name: 'Claude Desktop',
    is_dynamic: true,
    scopes: ['assets:read', 'transactions:read', 'transactions:write', 'snapshots:read'],
    last_used_at: '2026-12-28T09:15:00Z',
    revoked_at: null,
    created_at: '2026-12-20T08:00:00Z',
  };

  const revokedGrant: OAuthGrantItem = {
    id: 'grant-2',
    client_id: 'fd_cid_2',
    client_name: 'Old Revoked Client',
    is_dynamic: false,
    scopes: ['assets:read'],
    last_used_at: null,
    revoked_at: '2026-12-25T00:00:00Z',
    created_at: '2026-12-10T08:00:00Z',
  };

  let oauthServiceMock: {
    listGrants: ReturnType<typeof vi.fn>;
    revokeGrant: ReturnType<typeof vi.fn>;
  };
  let confirmDialogMock: {
    openConfirm: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    oauthServiceMock = {
      listGrants: vi.fn(() => of([activeGrant, revokedGrant])),
      revokeGrant: vi.fn(() => of(void 0)),
    };
    confirmDialogMock = {
      openConfirm: vi.fn().mockResolvedValue(true),
    };

    TestBed.configureTestingModule({
      imports: [OAuthGrantsPanelComponent],
      providers: [
        { provide: OAuthService, useValue: oauthServiceMock },
        { provide: ConfirmDialogService, useValue: confirmDialogMock },
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('filters out revoked grants and displays zh-TW scope summaries and tabular-nums timestamps', async () => {
    const fixture = TestBed.createComponent(OAuthGrantsPanelComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('Claude Desktop');
    expect(host.textContent).not.toContain('Old Revoked Client');
    expect(host.textContent).not.toContain('未驗證動態應用');
    expect(host.textContent).toContain('資產（唯讀）');
    expect(host.textContent).toContain('交易帳本（可編輯）');
    expect(host.textContent).toContain('淨值快照（唯讀）');
    expect(host.textContent).not.toContain('assets:read');

    const metaEl = host.querySelector('.grant-meta');
    expect(metaEl?.classList.contains('tabular-nums')).toBe(true);
    expect(metaEl?.textContent).toContain('2026-12-20');
    expect(metaEl?.textContent).toContain('2026-12-28');
  });

  it('requires ConfirmDialogService confirmation before revoking and refreshes grants list', async () => {
    const fixture = TestBed.createComponent(OAuthGrantsPanelComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const revokeBtn = host.querySelector<HTMLButtonElement>('.revoke-btn')!;

    // Cancel confirmation -> no DELETE call
    confirmDialogMock.openConfirm.mockResolvedValueOnce(false);
    revokeBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(confirmDialogMock.openConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: 'danger',
        message: expect.stringContaining('Claude Desktop'),
      }),
    );
    expect(oauthServiceMock.revokeGrant).not.toHaveBeenCalled();

    // Confirm -> DELETE + refresh
    confirmDialogMock.openConfirm.mockResolvedValueOnce(true);
    oauthServiceMock.listGrants.mockReturnValueOnce(of([]));
    revokeBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(oauthServiceMock.revokeGrant).toHaveBeenCalledWith('grant-1');
    expect(fixture.componentInstance.activeGrants()).toEqual([]);
    expect(host.textContent).toContain('目前尚未連線任何 AI 應用程式');
  });
});
