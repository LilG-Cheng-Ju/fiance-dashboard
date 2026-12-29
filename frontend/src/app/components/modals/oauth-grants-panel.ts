import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { OAuthGrantItem } from '../../core/models/oauth.model';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { OAuthService } from '../../core/services/oauth.service';
import { extractErrorMessage } from '../../core/utils/error.utils';
import {
  GrantBrandKind,
  OAuthScopeSummaryEntry,
  resolveGrantBrandKind,
  summarizeOAuthScopes,
} from '../../core/utils/oauth-scopes.utils';

/** Embedded panel displaying active OAuth 2.1 AI connections with CDK confirm revocation. */
@Component({
  selector: 'app-oauth-grants-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [],
  templateUrl: './oauth-grants-panel.html',
  styleUrls: ['./oauth-grants-panel.scss'],
})
export class OAuthGrantsPanelComponent implements OnInit {
  private readonly oauthService = inject(OAuthService);
  private readonly confirmDialog = inject(ConfirmDialogService);

  readonly grants = signal<OAuthGrantItem[]>([]);
  readonly loading = signal(false);
  readonly revokingId = signal<string | null>(null);
  readonly errorMsg = signal<string | null>(null);

  readonly activeGrants = computed(() =>
    this.grants().filter((grant) => grant.revoked_at === null),
  );

  private loadSeq = 0;

  ngOnInit(): void {
    void this.loadGrants();
  }

  async loadGrants(): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.errorMsg.set(null);
    try {
      const items = await firstValueFrom(this.oauthService.listGrants());
      if (seq !== this.loadSeq) {
        return;
      }
      this.grants.set(items);
    } catch (err: unknown) {
      if (seq !== this.loadSeq) {
        return;
      }
      this.errorMsg.set(extractErrorMessage(err, '無法載入已授權的 AI 連線'));
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  resolveBrand(clientName: string): GrantBrandKind {
    return resolveGrantBrandKind(clientName);
  }

  brandIcon(kind: GrantBrandKind): string {
    switch (kind) {
      case 'gemini':
        return 'auto_awesome';
      case 'chatgpt':
        return 'forum';
      case 'claude':
        return 'hub';
      default:
        return 'smart_toy';
    }
  }

  summarizeScopes(scopes: readonly string[]): readonly OAuthScopeSummaryEntry[] {
    return summarizeOAuthScopes(scopes);
  }

  formatDate(iso: string): string {
    return iso.slice(0, 10);
  }

  async requestRevoke(grant: OAuthGrantItem): Promise<void> {
    if (this.revokingId() !== null) {
      return;
    }

    const accepted = await this.confirmDialog.openConfirm({
      title: '撤銷 AI 連線授權',
      message: `確定要撤銷「${grant.client_name}」的存取權限嗎？撤銷後該應用程式將立即無法存取您的資產資料。`,
      confirmText: '確認撤銷',
      cancelText: '取消',
      tone: 'danger',
    });

    if (!accepted) {
      return;
    }

    this.errorMsg.set(null);
    this.revokingId.set(grant.id);
    try {
      await firstValueFrom(this.oauthService.revokeGrant(grant.id));
      this.grants.update((items) => items.filter((item) => item.id !== grant.id));
      await this.loadGrants();
    } catch (err: unknown) {
      this.errorMsg.set(extractErrorMessage(err, '撤銷 AI 連線授權失敗'));
    } finally {
      this.revokingId.set(null);
    }
  }
}
