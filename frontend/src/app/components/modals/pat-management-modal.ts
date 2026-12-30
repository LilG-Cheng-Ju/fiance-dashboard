import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnInit,
  computed,
  inject,
  input,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import {
  AI_MCP_PLATFORMS,
  AiMcpPlatformGuide,
  AiMcpPlatformId,
} from '../../core/config/ai-mcp-platforms.config';
import {
  ApiTokenCreatePayload,
  ApiTokenCreated,
  ApiTokenItem,
} from '../../core/models/api-token.model';
import { ApiTokenService } from '../../core/services/api-token.service';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { ModalService } from '../../core/services/modal.service';
import { extractErrorMessage } from '../../core/utils/error.utils';
import { isImeComposing } from '../../core/utils/ime.utils';
import { OAuthGrantsPanelComponent } from './oauth-grants-panel';

export type AiSurfaceTab = 'mcp' | 'pat';
export type TokenScopePreset = 'readonly' | 'full';
export type TokenExpiryOption = 'never' | '30' | '90' | '365';

const READ_ONLY_SCOPES: readonly string[] = [
  'assets:read',
  'transactions:read',
  'snapshots:read',
];

const FULL_ACCESS_SCOPES: readonly string[] = [
  'assets:read',
  'assets:write',
  'transactions:read',
  'transactions:write',
  'snapshots:read',
];

@Component({
  selector: 'app-pat-management-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, OAuthGrantsPanelComponent],
  templateUrl: './pat-management-modal.html',
  styleUrls: ['./pat-management-modal.scss'],
})
export class PatManagementModalComponent implements OnInit {
  readonly data = input<unknown>(null);

  private readonly modalService = inject(ModalService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly apiTokenService = inject(ApiTokenService);

  private readonly mcpTabBtn = viewChild<ElementRef<HTMLButtonElement>>('mcpTabBtn');
  private readonly patTabBtn = viewChild<ElementRef<HTMLButtonElement>>('patTabBtn');
  private readonly platformTabBtns = viewChildren<ElementRef<HTMLButtonElement>>('platformTabBtn');

  private readonly origin = typeof window !== 'undefined' ? window.location.origin : '';
  readonly mcpUrl = `${this.origin}/mcp`;
  readonly llmsTxtUrl = `${this.origin}/llms.txt`;
  readonly gptOpenApiUrl = `${this.origin}/gpt-openapi.json`;
  readonly platforms = AI_MCP_PLATFORMS;

  readonly nameControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(100)],
  });

  readonly aiSurfaceTab = signal<AiSurfaceTab>('mcp');
  readonly activePlatformId = signal<AiMcpPlatformId>('gemini');
  readonly scopePreset = signal<TokenScopePreset>('readonly');
  readonly expiryOption = signal<TokenExpiryOption>('never');

  readonly tokens = signal<ApiTokenItem[]>([]);
  readonly createdToken = signal<ApiTokenCreated | null>(null);
  readonly loading = signal(false);
  readonly creating = signal(false);
  readonly revokingId = signal<string | null>(null);
  readonly errorMsg = signal<string | null>(null);
  readonly nameError = signal<string | null>(null);
  readonly copiedKey = signal<string | null>(null);

  readonly activeTokens = computed(() => this.tokens().filter((tok) => !tok.revoked_at));

  readonly activePlatform = computed<AiMcpPlatformGuide>(
    () => this.platforms.find((p) => p.id === this.activePlatformId()) ?? this.platforms[0],
  );

  readonly aiTabIndex = computed(() => (this.aiSurfaceTab() === 'pat' ? 1 : 0));
  readonly scopeIndex = computed(() => (this.scopePreset() === 'full' ? 1 : 0));

  ngOnInit(): void {
    void this.loadTokens();
  }

  async loadTokens(): Promise<void> {
    this.loading.set(true);
    this.errorMsg.set(null);
    try {
      const items = await firstValueFrom(this.apiTokenService.listTokens());
      this.tokens.set(items);
    } catch (err: unknown) {
      this.errorMsg.set(extractErrorMessage(err, '無法載入權杖清單'));
    } finally {
      this.loading.set(false);
    }
  }

  onTabKeydown(event: KeyboardEvent, current: AiSurfaceTab): void {
    let next: AiSurfaceTab | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      next = current === 'mcp' ? 'pat' : 'mcp';
    } else if (event.key === 'Home') {
      next = 'mcp';
    } else if (event.key === 'End') {
      next = 'pat';
    }

    if (!next) {
      return;
    }

    event.preventDefault();
    this.aiSurfaceTab.set(next);
    const targetBtn = next === 'mcp' ? this.mcpTabBtn() : this.patTabBtn();
    targetBtn?.nativeElement.focus();
  }

  onPlatformTabKeydown(event: KeyboardEvent, index: number): void {
    const total = this.platforms.length;
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % total;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + total) % total;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = total - 1;
    }

    if (nextIndex === null) {
      return;
    }

    event.preventDefault();
    this.activePlatformId.set(this.platforms[nextIndex].id);
    this.platformTabBtns()[nextIndex]?.nativeElement.focus();
  }

  onExpiryChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (value === 'never' || value === '30' || value === '90' || value === '365') {
      this.expiryOption.set(value);
    }
  }

  onNameEnter(event: Event): void {
    if (isImeComposing(event as KeyboardEvent)) {
      event.preventDefault();
    }
  }

  async createToken(event?: Event): Promise<void> {
    event?.preventDefault();
    this.errorMsg.set(null);
    this.nameError.set(null);

    const trimmed = this.nameControl.value.trim();
    if (!trimmed) {
      this.nameError.set('請輸入權杖名稱');
      return;
    }
    if (trimmed.length > 100) {
      this.nameError.set('權杖名稱不可超過 100 字元');
      return;
    }
    if (this.creating()) {
      return;
    }

    const scopes =
      this.scopePreset() === 'readonly' ? [...READ_ONLY_SCOPES] : [...FULL_ACCESS_SCOPES];
    const expiresAt = this.resolveExpiryIso(this.expiryOption());
    const payload: ApiTokenCreatePayload = {
      name: trimmed,
      scopes,
      ...(expiresAt !== null ? { expires_at: expiresAt } : {}),
    };

    this.creating.set(true);
    try {
      const created = await firstValueFrom(this.apiTokenService.createToken(payload));
      this.createdToken.set(created);
      this.tokens.update((list) => [created, ...list]);
      this.nameControl.setValue('');
    } catch (err: unknown) {
      this.errorMsg.set(extractErrorMessage(err, '建立權杖失敗'));
    } finally {
      this.creating.set(false);
    }
  }

  async requestRevoke(tok: ApiTokenItem): Promise<void> {
    if (this.revokingId() !== null) {
      return;
    }

    const accepted = await this.confirmDialog.openConfirm({
      title: '撤銷個人存取權杖',
      message: `確定要撤銷「${tok.name}」嗎？撤銷後使用此權杖的整合服務將立即失效且無法復原。`,
      confirmText: '確認撤銷',
      cancelText: '取消',
      tone: 'danger',
    });
    if (!accepted) {
      return;
    }

    this.errorMsg.set(null);
    this.revokingId.set(tok.id);
    try {
      await firstValueFrom(this.apiTokenService.revokeToken(tok.id));
      this.tokens.update((list) => list.filter((item) => item.id !== tok.id));
      if (this.createdToken()?.id === tok.id) {
        this.createdToken.set(null);
      }
    } catch (err: unknown) {
      this.errorMsg.set(extractErrorMessage(err, '撤銷權杖失敗'));
    } finally {
      this.revokingId.set(null);
    }
  }

  mcpOAuthConfigJson(): string {
    return JSON.stringify(
      {
        mcpServers: {
          growpilot: {
            url: this.mcpUrl,
          },
        },
      },
      null,
      2,
    );
  }

  mcpConfigJson(): string {
    const token = this.createdToken()?.plaintext_token ?? '<YOUR_FINANCE_TOKEN>';
    return JSON.stringify(
      {
        mcpServers: {
          'finance-dashboard': {
            url: this.mcpUrl,
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        },
      },
      null,
      2,
    );
  }

  quickStartPrompt(): string {
    return (
      `Please read the Growpilot API & MCP guide at ${this.llmsTxtUrl} ` +
      `(Remote MCP endpoint: ${this.mcpUrl}). ` +
      `Connect via OAuth 2.1 or my Personal API Token (fd_pat_...) so you can help me inspect ` +
      `and manage my multi-currency assets, ledger transactions, and net-worth snapshots.`
    );
  }

  customGptInstructions(): string {
    return [
      "You are the user's Growpilot personal asset and ledger assistant.",
      '1. Inspect current holdings and asset IDs via GET /api/assets/ before recording transactions or updates.',
      '2. Market BUY uses negative amount (total cost) and positive quantity_change; Market SELL uses positive amount (proceeds) and negative quantity_change.',
      '3. Store LIABILITY and CREDIT_CARD balances as negative numbers; new charges are negative (WITHDRAW) and repayments are positive (DEPOSIT).',
      '4. For foreign-currency CASH deposits or funded stock purchases, pass source_asset_id and source_amount so balances and FX cost basis stay reconciled.',
    ].join('\n');
  }

  isReadOnlyToken(tok: ApiTokenItem): boolean {
    return !tok.scopes.some((scope) => scope.endsWith(':write'));
  }

  scopeSummaryLabel(tok: ApiTokenItem): string {
    return this.isReadOnlyToken(tok) ? '唯讀' : '完整讀寫';
  }

  isTokenExpired(tok: ApiTokenItem): boolean {
    if (!tok.expires_at) {
      return false;
    }
    const raw = tok.expires_at.trim();
    if (!raw) {
      return false;
    }
    // Backend persists UTC timestamps; normalize naive ISO strings as UTC before comparing.
    const hasTimezone = /(?:Z|[+-]\d{2}:\d{2}|[+-]\d{4})$/i.test(raw);
    const parsedMs = Date.parse(hasTimezone ? raw : `${raw}Z`);
    if (!Number.isFinite(parsedMs)) {
      return false;
    }
    return parsedMs <= Date.now();
  }

  async copyText(key: string, text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.copiedKey.set(key);
      setTimeout(() => {
        if (this.copiedKey() === key) {
          this.copiedKey.set(null);
        }
      }, 2000);
    } catch {
      this.errorMsg.set('無法存取剪貼簿，請手動選取複製');
    }
  }

  close(): void {
    this.modalService.close();
  }

  private resolveExpiryIso(option: TokenExpiryOption): string | null {
    if (option === 'never') {
      return null;
    }
    const days = Number(option);
    const expires = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    return expires.toISOString();
  }
}
