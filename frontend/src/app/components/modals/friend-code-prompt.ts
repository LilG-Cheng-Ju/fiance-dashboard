import { Component, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { ModalService } from '../../core/services/modal.service';
import { AuthStore } from '../../core/store/auth.store';

@Component({
  selector: 'app-friend-code-prompt',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './friend-code-prompt.html',
  styleUrls: ['./friend-code-prompt.scss'],
})
export class FriendCodePromptComponent {
  private modalService = inject(ModalService);
  private authStore = inject(AuthStore);

  data = input<unknown>(null);

  codeControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.minLength(8)],
  });

  isLoading = signal(false);
  errorMsg = signal<string | null>(null);
  isSuccess = signal(false);

  async redeem(): Promise<void> {
    if (this.codeControl.invalid || this.isLoading()) return;

    this.isLoading.set(true);
    this.errorMsg.set(null);

    const result = await this.authStore.redeemFriendCode(this.codeControl.value);
    this.isLoading.set(false);

    if (result.ok) {
      this.isSuccess.set(true);
      setTimeout(() => this.close(), 2000);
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
