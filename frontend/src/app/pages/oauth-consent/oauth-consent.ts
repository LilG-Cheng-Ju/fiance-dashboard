import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { OAuthAuthorizePreview, OAuthDecisionChoice } from '../../core/models/oauth.model';
import { OAuthService } from '../../core/services/oauth.service';
import { AuthStore } from '../../core/store/auth.store';
import { extractErrorMessage } from '../../core/utils/error.utils';
import {
  OAUTH_EXTERNAL_REDIRECT,
  isSafeOAuthRedirectUrl,
} from '../../core/utils/oauth-redirect.utils';
import {
  OAuthScopeDescriptor,
  describeOAuthScope,
  isKnownOAuthScope,
} from '../../core/utils/oauth-scopes.utils';

export type ConsentErrorKind = 'not_found' | 'expired' | 'unauthorized' | 'forbidden' | 'generic';

/** Focused OAuth 2.1 authorization consent page for connecting AI assistants to Growpilot MCP. */
@Component({
  selector: 'app-oauth-consent-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  templateUrl: './oauth-consent.html',
  styleUrls: ['./oauth-consent.scss'],
})
export class OAuthConsentPageComponent implements OnInit {
  private readonly oauthService = inject(OAuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly authStore = inject(AuthStore);
  private readonly externalRedirect = inject(OAUTH_EXTERNAL_REDIRECT);

  readonly loading = signal(true);
  readonly preview = signal<OAuthAuthorizePreview | null>(null);
  readonly errorKind = signal<ConsentErrorKind | null>(null);
  readonly selectedScopes = signal<ReadonlySet<string>>(new Set());
  readonly submitting = signal(false);
  readonly switchingAccount = signal(false);
  readonly decisionCompleted = signal(false);
  readonly activeDecision = signal<OAuthDecisionChoice | null>(null);
  readonly submitError = signal<string | null>(null);

  private requestId = '';
  private loadSeq = 0;

  readonly signedInIdentity = computed<string | null>(() => {
    const backend = this.authStore.backendUser();
    const firebase = this.authStore.user();
    return backend?.email || firebase?.email || firebase?.displayName || null;
  });

  /** Show checkboxes strictly for requested_scopes ∩ known 5 financial scopes. */
  readonly scopeItems = computed<readonly OAuthScopeDescriptor[]>(() => {
    const req = this.preview();
    if (!req) {
      return [];
    }
    const uniqueKnown = Array.from(new Set(req.requested_scopes)).filter((scope) =>
      isKnownOAuthScope(scope),
    );
    return uniqueKnown.map((scope) => describeOAuthScope(scope));
  });

  readonly approvedScopes = computed<string[]>(() => {
    const selected = this.selectedScopes();
    return this.scopeItems()
      .map((item) => item.scope)
      .filter((scope) => selected.has(scope));
  });

  readonly canApprove = computed(
    () =>
      !this.submitting() &&
      !this.switchingAccount() &&
      !this.decisionCompleted() &&
      this.preview() !== null &&
      this.approvedScopes().length > 0,
  );

  readonly canDeny = computed(
    () =>
      !this.submitting() &&
      !this.switchingAccount() &&
      !this.decisionCompleted() &&
      this.preview() !== null,
  );

  async ngOnInit(): Promise<void> {
    this.requestId = this.route.snapshot.queryParamMap.get('request_id')?.trim() ?? '';

    const guardError = this.oauthService.consumeGuardError();
    if (guardError === 'forbidden') {
      this.loading.set(false);
      this.preview.set(null);
      this.errorKind.set('forbidden');
      return;
    }

    await this.loadPreview();
  }

  consentReturnUrl(): string {
    if (!this.requestId) {
      return '/oauth/consent';
    }
    return `/oauth/consent?request_id=${encodeURIComponent(this.requestId)}`;
  }

  reloginQueryParams(): Record<string, string> {
    return {
      returnUrl: this.consentReturnUrl(),
      reauth: '1',
    };
  }

  async loadPreview(): Promise<void> {
    const seq = ++this.loadSeq;
    this.submitError.set(null);

    if (!this.requestId) {
      this.loading.set(false);
      this.preview.set(null);
      this.errorKind.set('not_found');
      return;
    }

    this.loading.set(true);
    this.errorKind.set(null);

    try {
      const data = await firstValueFrom(this.oauthService.getAuthorizePreview(this.requestId));
      if (seq !== this.loadSeq) {
        return;
      }
      this.preview.set(data);
      const prechecked = Array.from(new Set(data.requested_scopes)).filter((scope) =>
        isKnownOAuthScope(scope),
      );
      this.selectedScopes.set(new Set(prechecked));
    } catch (err: unknown) {
      if (seq !== this.loadSeq) {
        return;
      }
      this.preview.set(null);
      this.errorKind.set(this.mapHttpErrorKind(err));
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  isScopeSelected(scope: string): boolean {
    return this.selectedScopes().has(scope);
  }

  toggleScope(scope: string): void {
    if (this.submitting() || this.decisionCompleted()) {
      return;
    }
    this.submitError.set(null);
    this.selectedScopes.update((prev) => {
      const next = new Set(prev);
      if (next.has(scope)) {
        next.delete(scope);
      } else {
        next.add(scope);
      }
      return next;
    });
  }

  async submitDecision(decision: OAuthDecisionChoice): Promise<void> {
    const req = this.preview();
    if (!req || this.submitting() || this.decisionCompleted() || this.switchingAccount()) {
      return;
    }

    const approved = decision === 'approve' ? this.approvedScopes() : [];
    if (decision === 'approve' && approved.length === 0) {
      return;
    }

    this.submitting.set(true);
    this.activeDecision.set(decision);
    this.submitError.set(null);

    try {
      const response = await firstValueFrom(
        this.oauthService.submitAuthorizeDecision({
          request_id: req.request_id,
          decision,
          approved_scopes: approved,
        }),
      );

      if (!isSafeOAuthRedirectUrl(response?.redirect_to, req.redirect_uri)) {
        this.submitError.set('回呼網址驗證失敗，已基於安全考量中止重新導向。');
        this.submitting.set(false);
        this.activeDecision.set(null);
        return;
      }

      // Keep actions permanently locked after a single-use decision succeeds.
      this.decisionCompleted.set(true);
      this.externalRedirect(response.redirect_to);
    } catch (err: unknown) {
      const terminalKind = this.mapTerminalSubmitError(err);
      if (terminalKind) {
        this.preview.set(null);
        this.errorKind.set(terminalKind);
      } else if (err instanceof HttpErrorResponse && err.status === 400) {
        this.submitError.set('權限選擇無效，請重新確認勾選項目後再試。');
      } else {
        this.submitError.set(extractErrorMessage(err, '送出授權決定失敗，請稍後再試。'));
      }
      this.submitting.set(false);
      this.activeDecision.set(null);
    }
  }

  async switchAccount(): Promise<void> {
    if (this.switchingAccount() || this.submitting() || this.decisionCompleted()) {
      return;
    }
    this.switchingAccount.set(true);
    try {
      await this.authStore.logout(this.consentReturnUrl());
    } finally {
      this.switchingAccount.set(false);
    }
  }

  errorIcon(kind: ConsentErrorKind): string {
    switch (kind) {
      case 'expired':
        return 'schedule';
      case 'unauthorized':
        return 'lock';
      case 'forbidden':
        return 'block';
      default:
        return 'error_outline';
    }
  }

  errorTitle(kind: ConsentErrorKind): string {
    switch (kind) {
      case 'not_found':
        return '找不到授權請求';
      case 'expired':
        return '授權請求已過期或已使用';
      case 'unauthorized':
        return '登入工作階段已失效';
      case 'forbidden':
        return '帳號無法進行此授權';
      default:
        return '無法載入授權請求';
    }
  }

  errorDescription(kind: ConsentErrorKind): string {
    switch (kind) {
      case 'not_found':
        return '此授權請求不存在或連結不完整，請返回原本的 AI 應用程式重新發起連線。';
      case 'expired':
        return '授權請求已過期、已使用或應用程式已停用，請回到 AI 應用重新連線。';
      case 'unauthorized':
        return '您的登入憑證已過期或無效，請重新登入後再繼續完成授權。';
      case 'forbidden':
        return '帳號已停用或使用了不允許的驗證方式，請切換至有效帳號後再試。';
      default:
        return '連線至伺服器時發生暫時性錯誤，請確認網路狀態後重試。';
    }
  }

  private mapHttpErrorKind(err: unknown): ConsentErrorKind {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 401) {
        return 'unauthorized';
      }
      if (err.status === 403) {
        return 'forbidden';
      }
      if (err.status === 404) {
        return 'not_found';
      }
      if (err.status === 410) {
        return 'expired';
      }
    }
    return 'generic';
  }

  private mapTerminalSubmitError(err: unknown): ConsentErrorKind | null {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 401) {
        return 'unauthorized';
      }
      if (err.status === 403) {
        return 'forbidden';
      }
      if (err.status === 404) {
        return 'not_found';
      }
      if (err.status === 410) {
        return 'expired';
      }
    }
    return null;
  }
}
