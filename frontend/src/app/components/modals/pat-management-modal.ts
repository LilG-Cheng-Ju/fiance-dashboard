import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormControl, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ApiTokenCreated, ApiTokenItem } from '../../core/models/api-token.model';
import { ApiTokenService } from '../../core/services/api-token.service';
import { ModalService } from '../../core/services/modal.service';
import { extractErrorMessage } from '../../core/utils/error.utils';

@Component({
  selector: 'app-pat-management-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ReactiveFormsModule],
  templateUrl: './pat-management-modal.html',
  styleUrls: ['./pat-management-modal.scss'],
})
export class PatManagementModalComponent implements OnInit {
  readonly data = input<unknown>(null);

  private readonly modalService = inject(ModalService);
  private readonly apiTokenService = inject(ApiTokenService);

  private readonly origin = typeof window !== 'undefined' ? window.location.origin : '';
  readonly mcpUrl = `${this.origin}/mcp`;
  readonly llmsTxtUrl = `${this.origin}/llms.txt`;

  readonly nameControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(100)],
  });

  readonly tokens = signal<ApiTokenItem[]>([]);
  readonly createdToken = signal<ApiTokenCreated | null>(null);
  readonly loading = signal(false);
  readonly creating = signal(false);
  readonly revokingId = signal<string | null>(null);
  readonly errorMsg = signal<string | null>(null);
  readonly nameError = signal<string | null>(null);
  readonly copiedKey = signal<string | null>(null);

  readonly activeTokens = computed(() =>
    this.tokens().filter((tok) => !tok.revoked_at),
  );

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

  async createToken(): Promise<void> {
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

    this.creating.set(true);
    try {
      const created = await firstValueFrom(
        this.apiTokenService.createToken({ name: trimmed }),
      );
      this.createdToken.set(created);
      this.tokens.update((list) => [created, ...list]);
      this.nameControl.setValue('');
    } catch (err: unknown) {
      this.errorMsg.set(extractErrorMessage(err, '建立權杖失敗'));
    } finally {
      this.creating.set(false);
    }
  }

  async revokeToken(tok: ApiTokenItem): Promise<void> {
    if (this.revokingId() !== null) {
      return;
    }
    const confirmed = confirm(
      `確定要撤銷權杖「${tok.name}」嗎？撤銷後使用此權杖的助理將立即失效。`,
    );
    if (!confirmed) {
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

  mcpConfigJson(): string {
    const token = this.createdToken()?.plaintext_token ?? '<YOUR_TOKEN>';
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
}
