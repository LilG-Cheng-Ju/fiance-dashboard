import { Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthStore } from '../../core/store/auth.store';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule],
  templateUrl: './login.html',
  styleUrls: ['./login.scss'],
})
export class LoginComponent {
  readonly authStore = inject(AuthStore);
  private fb = inject(FormBuilder);

  isLoginMode = true;

  authForm = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(6)]],
    displayName: [''],
  });

  get f() {
    return this.authForm.controls;
  }

  async onSubmit(): Promise<void> {
    if (this.authForm.invalid) return;

    const { email, password, displayName } = this.authForm.value;

    if (this.isLoginMode) {
      await this.authStore.loginWithEmail(email!, password!);
    } else {
      if (!displayName) return;
      await this.authStore.register(email!, password!, displayName);
    }
  }

  onGoogleLogin(): void {
    void this.authStore.loginWithGoogle();
  }

  toggleMode(): void {
    this.isLoginMode = !this.isLoginMode;
    this.authForm.reset();
  }
}
