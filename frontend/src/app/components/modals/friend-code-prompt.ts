import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { ModalService } from '../../core/services/modal.service';
import { AuthStore } from '../../core/store/auth.store';
import { isImeComposing } from '../../core/utils/ime.utils';

export interface FriendCodePromptData {
  reason?: string;
}

@Component({
  selector: 'app-friend-code-prompt',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  templateUrl: './friend-code-prompt.html',
  styleUrls: ['./friend-code-prompt.scss'],
})
export class FriendCodePromptComponent {
  private readonly modalService = inject(ModalService);
  private readonly authStore = inject(AuthStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly codeInput = viewChild<ElementRef<HTMLInputElement>>('codeInput');
  private autoCloseTimer: ReturnType<typeof setTimeout> | null = null;

  readonly data = input<FriendCodePromptData | null>(null);

  readonly codeControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.minLength(8)],
  });

  readonly isLoading = signal(false);
  readonly errorMsg = signal<string | null>(null);
  readonly isSuccess = signal(false);

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.autoCloseTimer !== null) {
        clearTimeout(this.autoCloseTimer);
        this.autoCloseTimer = null;
      }
    });
  }

  onCodeInput(): void {
    const trimmed = this.codeControl.value.trim();
    if (this.errorMsg() && trimmed.length >= 8) {
      this.errorMsg.set(null);
    }
  }

  onCodeBlur(): void {
    const trimmed = this.codeControl.value.trim();
    if (trimmed !== this.codeControl.value) {
      this.codeControl.setValue(trimmed, { emitEvent: false });
    }
    if (trimmed.length > 0 && this.codeControl.invalid) {
      this.errorMsg.set('請輸入至少 8 碼的小G之友序號');
    }
  }

  onEnterKey(event: Event): void {
    if (event instanceof KeyboardEvent && isImeComposing(event)) {
      return;
    }
    event.preventDefault();
    void this.redeem();
  }

  async redeem(): Promise<void> {
    if (this.isLoading() || this.isSuccess()) {
      return;
    }

    const normalized = this.codeControl.value.trim();
    if (normalized !== this.codeControl.value) {
      this.codeControl.setValue(normalized, { emitEvent: false });
    }
    this.codeControl.markAsTouched();

    if (this.codeControl.invalid) {
      this.errorMsg.set(
        normalized.length === 0 ? '請輸入小G之友序號' : '請輸入至少 8 碼的小G之友序號',
      );
      this.codeInput()?.nativeElement.focus();
      return;
    }

    this.isLoading.set(true);
    this.errorMsg.set(null);

    const result = await this.authStore.redeemFriendCode(normalized);
    this.isLoading.set(false);

    if (result.ok) {
      this.isSuccess.set(true);
      if (this.autoCloseTimer !== null) {
        clearTimeout(this.autoCloseTimer);
      }
      this.autoCloseTimer = setTimeout(() => {
        this.autoCloseTimer = null;
        this.close();
      }, 2000);
    } else {
      this.errorMsg.set(result.error);
    }
  }

  async skip(): Promise<void> {
    await this.authStore.markPromptSeen();
    this.close();
  }

  private close(): void {
    this.modalService.close();
  }
}
