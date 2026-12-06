import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { APP_VERSION } from '../../core/config/app-version';
import { AuthStore } from '../../core/store/auth.store';
import { LoginShowcaseComponent } from './login-showcase';

type AuthMode = 'signin' | 'signup';

@Component({
  selector: 'app-login',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, LoginShowcaseComponent],
  templateUrl: './login.html',
  styleUrls: ['./login.scss'],
})
export class LoginComponent {
  readonly authStore = inject(AuthStore);
  private readonly fb = inject(FormBuilder);

  private readonly displayNameInput = viewChild<ElementRef<HTMLInputElement>>('displayNameInput');
  private readonly emailInput = viewChild<ElementRef<HTMLInputElement>>('emailInput');
  private readonly passwordInput = viewChild<ElementRef<HTMLInputElement>>('passwordInput');

  readonly appVersion = APP_VERSION;
  readonly authMode = signal<AuthMode>('signin');
  readonly submitted = signal(false);
  readonly showServerError = signal(false);
  private readonly formRevision = signal(0);

  readonly nameBlurred = signal(false);
  readonly emailBlurred = signal(false);
  readonly passwordBlurred = signal(false);

  readonly isLoginMode = computed(() => this.authMode() === 'signin');

  readonly authForm = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(6)]],
    displayName: [''],
  });

  get f() {
    return this.authForm.controls;
  }

  readonly nameError = computed(() => {
    this.formRevision();
    if (this.isLoginMode()) {
      return null;
    }
    const val = this.f.displayName.value.trim();
    const shouldShow = this.submitted() || (this.nameBlurred() && val.length > 0);
    if (!shouldShow) {
      return null;
    }
    return val.length === 0 ? '請輸入顯示暱稱' : null;
  });

  readonly emailError = computed(() => {
    this.formRevision();
    const val = this.f.email.value.trim();
    const shouldShow = this.submitted() || (this.emailBlurred() && val.length > 0);
    if (!shouldShow || this.f.email.valid) {
      return null;
    }
    if (val.length === 0) {
      return '請輸入電子郵件';
    }
    return '請輸入有效的電子郵件格式';
  });

  readonly passwordError = computed(() => {
    this.formRevision();
    const val = this.f.password.value;
    const shouldShow = this.submitted() || (this.passwordBlurred() && val.length > 0);
    if (!shouldShow || this.f.password.valid) {
      return null;
    }
    if (val.length === 0) {
      return '請輸入密碼';
    }
    return '密碼至少需要 6 個字元';
  });

  switchMode(mode: AuthMode): void {
    if (this.authMode() === mode) {
      return;
    }
    this.authMode.set(mode);
    this.resetValidationState();
  }

  toggleMode(): void {
    this.switchMode(this.isLoginMode() ? 'signup' : 'signin');
  }

  onEmailBlur(): void {
    const trimmed = this.f.email.value.trim();
    if (trimmed !== this.f.email.value) {
      this.f.email.setValue(trimmed, { emitEvent: false });
    }
    if (trimmed.length > 0) {
      this.emailBlurred.set(true);
    }
    this.bumpRevision();
  }

  onPasswordBlur(): void {
    if (this.f.password.value.length > 0) {
      this.passwordBlurred.set(true);
    }
    this.bumpRevision();
  }

  onNameBlur(): void {
    const trimmed = this.f.displayName.value.trim();
    if (trimmed !== this.f.displayName.value) {
      this.f.displayName.setValue(trimmed, { emitEvent: false });
    }
    if (trimmed.length > 0) {
      this.nameBlurred.set(true);
    }
    this.bumpRevision();
  }

  onFieldInput(): void {
    this.showServerError.set(false);
    this.bumpRevision();
  }

  async onSubmit(): Promise<void> {
    if (this.authStore.loading()) {
      return;
    }

    const email = this.f.email.value.trim();
    const password = this.f.password.value;
    const displayName = this.f.displayName.value.trim();

    this.f.email.setValue(email, { emitEvent: false });
    this.f.displayName.setValue(displayName, { emitEvent: false });
    this.submitted.set(true);
    this.authForm.markAllAsTouched();
    this.bumpRevision();

    if (!this.isLoginMode() && displayName.length === 0) {
      this.displayNameInput()?.nativeElement.focus();
      return;
    }

    if (this.f.email.invalid) {
      this.emailInput()?.nativeElement.focus();
      return;
    }

    if (this.f.password.invalid) {
      this.passwordInput()?.nativeElement.focus();
      return;
    }

    this.showServerError.set(true);

    if (this.isLoginMode()) {
      await this.authStore.loginWithEmail(email, password);
    } else {
      await this.authStore.register(email, password, displayName);
    }
  }

  onGoogleLogin(): void {
    if (this.authStore.loading()) {
      return;
    }
    this.showServerError.set(true);
    void this.authStore.loginWithGoogle();
  }

  private bumpRevision(): void {
    this.formRevision.update((v) => v + 1);
  }

  private resetValidationState(): void {
    this.submitted.set(false);
    this.showServerError.set(false);
    this.nameBlurred.set(false);
    this.emailBlurred.set(false);
    this.passwordBlurred.set(false);
    this.authForm.reset();
    this.bumpRevision();
  }
}
